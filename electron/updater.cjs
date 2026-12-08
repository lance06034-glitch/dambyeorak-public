// 새 버전 자동 설치: 공개 저장소 Releases의 zip을 받아(크기·SHA-256 확인) 임시 폴더에 풀어 두고,
// 담벼락이 꺼진 뒤 작은 PowerShell 도우미가 담벼락 폴더의 파일을 새것으로 바꾸고 다시 켠다.
// 기록(문서\담벼락기록)과 설정(%APPDATA%\담벼락)은 담벼락 폴더 밖이라 건드리지 않는다.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { spawn, execFile } = require('node:child_process');

const EXE = '담벼락.exe';
const TOP = '담벼락'; // zip 안 맨 위 폴더
const ASSET_RE = /^dambyeorak-windows-x64-v(\d+\.\d+\.\d+)\.zip$/; // 전체(Electron 포함, 약 140MB)
const APP_ASSET_RE = /^dambyeorak-app-update-v(\d+\.\d+\.\d+)\.zip$/; // 앱 부분만(resources\app, 몇 MB)
const DOWNLOAD_PREFIX = 'https://github.com/lance06034-glitch/dambyeorak-public/releases/download/';
// 최신 릴리스의 버전 정보 파일. GitHub API(같은 인터넷 주소에서 한 시간에 60번)가 아니라 횟수 제한이 없다.
const LATEST_URL = 'https://github.com/lance06034-glitch/dambyeorak-public/releases/latest/download/latest.json';
const FINAL_HOST = /^(github\.com|([a-z0-9-]+\.)*githubusercontent\.com)$/;
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+\//; // 시험용 가짜 서버(WALL_UPDATE_API를 127.0.0.1로 준 때만)
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const MB = 1024 * 1024;

// latest.json(scripts/pack.mjs가 만듦)을 읽는다. 맞지 않는 곳이 있으면 null(그때는 GitHub API로 본다).
// { version, electron, full: { name, size, sha256 }, app: { name, size, sha256 } }
function parseLatest(data, { base = DOWNLOAD_PREFIX } = {}) {
  const version = String(data?.version ?? '');
  if (!VERSION_RE.test(version)) return null;
  const file = (f, re, min) => {
    const m = re.exec(String(f?.name ?? ''));
    if (!m || m[1] !== version) return null;
    const size = Number(f.size);
    if (!Number.isSafeInteger(size) || size < min || size > 1024 * MB) return null;
    const sha256 = String(f.sha256 ?? '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
    return { name: f.name, url: `${base}v${version}/${f.name}`, size, sha256 };
  };
  const asset = file(data.full, ASSET_RE, MB);
  if (!asset) return null;
  const app = file(data.app, APP_ASSET_RE, 64 * 1024);
  const electron = String(data.electron ?? '');
  return { version, asset, app: app && VERSION_RE.test(electron) ? { ...app, electron } : null };
}

// 받을 순서: Electron이 같으면 앱 부분만 먼저, 안 되면 전체. [{ name, url, size, sha256, appOnly }]
function packagesFor(info, electronVersion) {
  const out = [];
  if (info?.app && info.app.electron === electronVersion) out.push({ ...info.app, appOnly: true });
  if (info?.asset) out.push({ ...info.asset, appOnly: false });
  return out;
}

// GitHub API의 releases/latest 응답에서 그 버전의 zip을 고른다.
function pickAsset(release, version, { allowLocal = false } = {}) {
  for (const a of Array.isArray(release?.assets) ? release.assets : []) {
    const m = ASSET_RE.exec(String(a?.name ?? ''));
    if (!m || m[1] !== version) continue;
    const url = String(a.browser_download_url ?? '');
    if (!url.startsWith(DOWNLOAD_PREFIX) && !(allowLocal && LOCAL.test(url))) continue;
    const size = Number(a.size);
    if (!Number.isSafeInteger(size) || size < 1024 * 1024 || size > 1024 * 1024 * 1024) continue;
    const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest ?? ''));
    return { name: a.name, url, size, sha256: digest ? digest[1].toLowerCase() : null };
  }
  return null;
}

function okFinalUrl(url, allowLocal = false) {
  try {
    const u = new URL(url);
    if (allowLocal && LOCAL.test(url)) return true;
    return u.protocol === 'https:' && FINAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

// zip을 받아 file에 쓴다. 60초 동안 아무것도 오지 않으면 멈춘다. 크기와 SHA-256(있으면)을 확인한다.
async function download({ url, size, sha256, file, onProgress = () => {}, allowLocal = false, fetchImpl = fetch, idleMs = 60000 }) {
  const ctl = new AbortController();
  let idle = setTimeout(() => ctl.abort(), idleMs);
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => ctl.abort(), idleMs); };
  let out = null;
  try {
    const res = await fetchImpl(url, { redirect: 'follow', headers: { 'user-agent': 'dambyeorak' }, signal: ctl.signal });
    if (!res.ok) throw new Error(`새 버전 파일을 받지 못했습니다(${res.status}).`);
    if (!okFinalUrl(res.url || url, allowLocal)) throw new Error('새 버전 파일 주소가 깃허브가 아니라서 받지 않았습니다.');
    out = fs.createWriteStream(file);
    const hash = crypto.createHash('sha256');
    let got = 0;
    for await (const chunk of res.body) {
      poke();
      got += chunk.length;
      if (got > size) throw new Error('새 버전 파일이 알려진 크기보다 큽니다.');
      hash.update(chunk);
      if (!out.write(chunk)) await once(out, 'drain');
      onProgress(got / size);
    }
    out.end();
    await once(out, 'close');
    out = null;
    if (got !== size) throw new Error('새 버전 파일을 끝까지 받지 못했습니다. 다시 해 보세요.');
    if (sha256 && hash.digest('hex') !== sha256) throw new Error('받은 파일이 깨졌습니다(확인 값이 다름). 다시 해 보세요.');
  } catch (err) {
    if (out) { out.destroy(); }
    await fsp.rm(file, { force: true }).catch(() => {});
    if (err?.name === 'AbortError') throw new Error('인터넷이 너무 느리거나 끊겨 새 버전을 받지 못했습니다.');
    throw err;
  } finally {
    clearTimeout(idle);
  }
}

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const encode = (script) => Buffer.from(script, 'utf16le').toString('base64');
const PS = ['-NoProfile', '-NonInteractive', '-EncodedCommand'];

function runPowerShell(script, { timeout = 300000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', [...PS, encode(script)], { windowsHide: true, timeout, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim().split('\n')[0] || 'PowerShell 오류'));
      else resolve(String(stdout));
    });
  });
}

// 받은 zip을 dir에 푼다(윈도우 기본 압축 풀기와 같은 방식, 한글 이름 그대로).
async function extract(zip, dir, run = runPowerShell) {
  await fsp.rm(dir, { recursive: true, force: true });
  await run([
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    `Expand-Archive -LiteralPath ${psQuote(zip)} -DestinationPath ${psQuote(dir)} -Force`,
  ].join('\n'));
}

// 푼 것이 담벼락 그 버전인지 본다. 맞으면 새 담벼락 폴더 경로를 돌려준다.
// appOnly: 앱 부분만 받은 것(담벼락.exe 없이 resources\app만)
function checkExtracted(dir, version, { appOnly = false } = {}) {
  const top = path.join(dir, TOP);
  if (!appOnly && !fs.existsSync(path.join(top, EXE))) throw new Error('받은 파일 안에 담벼락.exe가 없습니다.');
  if (appOnly) {
    if (!fs.existsSync(path.join(top, 'resources', 'app', 'electron', 'main.cjs'))) throw new Error('받은 파일 안에 담벼락 앱이 없습니다.');
    // 앱 부분만 바꿀 때는 resources와 읽어보기만 바꾼다(돌고 있는 담벼락.exe 등 Electron 파일은 건드리지 않는다).
    const extra = fs.readdirSync(top).filter((n) => n !== 'resources' && !/\.txt$/i.test(n));
    if (extra.length) throw new Error('받은 파일이 앱 부분만이 아닙니다.');
    if (fs.readdirSync(path.join(top, 'resources')).some((n) => n !== 'app')) throw new Error('받은 파일이 앱 부분만이 아닙니다.');
  }
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(top, 'resources', 'app', 'package.json'), 'utf8')); } catch { /* 아래에서 */ }
  if (pkg?.version !== version) throw new Error(`받은 파일의 버전(${pkg?.version ?? '알 수 없음'})이 ${version}이 아닙니다.`);
  return top;
}

// 담벼락 폴더에 쓸 수 있는지(Program Files 등은 안 됨)
function writable(dir) {
  const probe = path.join(dir, `.쓰기확인-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(probe, '');
    fs.rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

// 담벼락이 꺼진 뒤 돌릴 도우미. 지금 폴더를 keep에 남겨 두고, 새 파일을 덮어쓰고(resources는 그대로 맞춤),
// 실패하면 남겨 둔 것으로 되돌린다. 결과는 result 파일에 적고, relaunch면 다시 켠다.
// appOnly: 앱 부분만 바꾸는 것(Electron 파일은 그대로라 resources만 남겨 두고 되돌린다)
function helperScript({ pid, src, dst, keep, result, version, from, relaunch, args = [], marker = null, appOnly = false }) {
  const argList = args.filter((a) => typeof a === 'string' && a.startsWith('--') && !a.includes('"')).map((a) => psQuote(`"${a}"`));
  const backup = appOnly ? "(Join-Path $dst 'resources') (Join-Path $keep 'resources')" : '$dst $keep';
  const restore = appOnly ? "(Join-Path $keep 'resources') (Join-Path $dst 'resources')" : '$keep $dst';
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    marker ? `Set-Content -LiteralPath ${psQuote(marker)} -Value 'ran'` : '', // 도우미가 PowerShell을 돌렸다는 표시
    `$appPid = ${Number(pid) | 0}`,
    `$src = ${psQuote(src)}`,
    `$dst = ${psQuote(dst)}`,
    `$keep = ${psQuote(keep)}`,
    `$result = ${psQuote(result)}`,
    `$exe = Join-Path $dst ${psQuote(EXE)}`,
    `$argList = @(${argList.join(', ')})`,
    "function Save-Result($ok, $msg) {",
    `  $json = '{"ok":' + $(if ($ok) { 'true' } else { 'false' }) + ',"version":${JSON.stringify(version)},"from":${JSON.stringify(from)},"message":' + (ConvertTo-Json ([string]$msg) -Compress) + '}'`,
    "  Set-Content -LiteralPath $result -Value $json -Encoding UTF8",
    "}",
    "function Copy-Tree($from, $to, $more) {",
    "  $opts = @('/R:5', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP') + $more",
    "  & robocopy $from $to @opts | Out-Null",
    "  return $LASTEXITCODE",
    "}",
    "Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue", // 다시 켜는 담벼락은 앱으로 켜져야 한다
    // 이 도우미를 돌리는 담벼락.exe(Node로 돈다). 앱 부분만 바꿀 때는 담벼락 폴더의 것이라 '아직 켜져 있음'에서 뺀다.
    "$helperPid = 0; [void][int]::TryParse([string]$env:DAMBYEORAK_HELPER_PID, [ref]$helperPid)",
    "$backedUp = $false",
    "try {",
    "  for ($i = 0; $i -lt 180; $i++) { if (-not (Get-Process -Id $appPid -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 500 }",
    "  $prefix = ($dst.TrimEnd('\\') + '\\').ToLower()",
    "  $busy = @()",
    "  for ($i = 0; $i -lt 60; $i++) {",
    "    $busy = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne $helperPid -and $_.Path -and $_.Path.ToLower().StartsWith($prefix) })",
    "    if ($busy.Count -eq 0) { break }",
    "    Start-Sleep -Milliseconds 500",
    "  }",
    "  if ($busy.Count -gt 0) { throw '담벼락이 아직 꺼지지 않아 바꾸지 못했습니다.' }",
    `  if ((Copy-Tree ${backup} @('/MIR')) -ge 8) { throw '지금 담벼락을 따로 남겨 두지 못해 바꾸지 않았습니다.' }`,
    "  $backedUp = $true",
    "  $code = Copy-Tree $src $dst @('/E', '/XD', (Join-Path $src 'resources'))",
    "  if ($code -lt 8) { $code = Copy-Tree (Join-Path $src 'resources') (Join-Path $dst 'resources') @('/MIR') }",
    "  if ($code -ge 8) { throw \"새 파일로 바꾸지 못했습니다(robocopy $code). 원래대로 되돌렸습니다.\" }",
    "  Save-Result $true ''",
    "} catch {",
    "  $msg = $_.Exception.Message",
    `  if ($backedUp) { Copy-Tree ${restore} @('/MIR') | Out-Null }`,
    "  Save-Result $false $msg",
    "}",
    relaunch ? "if (Test-Path -LiteralPath $exe) { if ($argList.Count) { Start-Process -FilePath $exe -ArgumentList $argList -WorkingDirectory $dst } else { Start-Process -FilePath $exe -WorkingDirectory $dst } }" : '',
  ].filter(Boolean).join('\n');
}

// 도우미를 담벼락과 따로 띄운다(담벼락이 꺼져도 계속 돈다).
// PowerShell을 바로 따로 띄우면 콘솔이 없어 시작하자마자 끝나 버리므로, 새 버전의 담벼락.exe(임시 폴더에 푼 것)를
// Node로 돌려(ELECTRON_RUN_AS_NODE) 그 안에서 PowerShell을 기다리며 돌린다. 담벼락 폴더 밖에서 돌아 파일을 잠그지 않는다.
// 앱 부분만 바꿀 때는 받은 것에 exe가 없으므로 지금 담벼락.exe를 Node로 돌린다(exe는 바꾸지 않으니 잠겨도 괜찮다).
const APPLY_JS = `// 담벼락 새 버전으로 바꾸는 도우미. 새 버전의 담벼락.exe가 Node로 돌린다(updater.cjs가 만듦).
const fs = require('fs');
const { execFileSync, spawn } = require('child_process');
const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const env = { ...process.env, DAMBYEORAK_HELPER_PID: String(process.pid) };
delete env.ELECTRON_RUN_AS_NODE; // 다시 켜는 담벼락은 앱으로 켜져야 한다
const note = (text) => { try { fs.appendFileSync(job.log, new Date().toISOString() + ' ' + text + '\\n'); } catch {} };
note('start ' + job.from + ' -> ' + job.version);
try {
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(job.script, 'utf16le').toString('base64')], { windowsHide: true, stdio: 'ignore', env, timeout: 15 * 60 * 1000 });
  note('powershell done');
} catch (err) {
  note('powershell failed: ' + err.message);
}
// PowerShell을 아예 못 돌렸으면(표시 파일이 없으면) 아무것도 바꾸지 않은 것이므로, 그렇게 적고 원래 담벼락을 다시 켠다.
// (결과 파일로 보면 안 된다: 다시 켜진 담벼락이 벌써 읽고 지웠을 수 있다.)
if (!fs.existsSync(job.marker)) {
  try { fs.writeFileSync(job.result, JSON.stringify({ ok: false, version: job.version, from: job.from, message: 'PowerShell을 쓸 수 없어 바꾸지 못했습니다. 받는 곳에서 직접 받아 주세요.' })); } catch {}
  if (job.relaunch) {
    try { spawn(job.exe, job.args, { detached: true, stdio: 'ignore', env, cwd: job.cwd }).unref(); } catch (err) { note('relaunch failed: ' + err.message); }
  }
}
`;

// runner: 도우미를 돌릴 담벼락.exe(전체면 임시 폴더의 새것, 앱 부분만이면 지금 것), stage: 도우미 파일을 둘 임시 폴더, log: 도우미 기록 파일
function launchHelper(options, { runner, stage, log }, spawnImpl = spawn) {
  const js = path.join(stage, 'apply-update.cjs');
  const jobFile = path.join(stage, 'apply-update.json');
  const marker = path.join(stage, 'apply-update.ran');
  fs.rmSync(marker, { force: true });
  const args = (options.args ?? []).filter((a) => typeof a === 'string' && a.startsWith('--') && !a.includes('"'));
  fs.writeFileSync(js, APPLY_JS);
  fs.writeFileSync(jobFile, JSON.stringify({
    script: helperScript({ ...options, marker }),
    marker,
    result: options.result,
    version: options.version,
    from: options.from,
    relaunch: Boolean(options.relaunch),
    exe: path.join(options.dst, EXE),
    cwd: options.dst,
    args,
    log,
  }));
  const child = spawnImpl(runner, [js, jobFile], { detached: true, stdio: 'ignore', windowsHide: true, cwd: stage, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  child.unref();
  return child;
}

// 다시 켠 뒤: 도우미가 남긴 결과를 읽고 지운다.
function readResult(file, currentVersion) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  fs.rmSync(file, { force: true });
  try {
    const r = JSON.parse(raw.replace(/^﻿/, ''));
    const version = String(r.version ?? '');
    if (r.ok && version !== currentVersion) return { ok: false, version, message: `바꾼 뒤 버전이 ${currentVersion}입니다. 받는 곳에서 직접 받아 주세요.` };
    return { ok: Boolean(r.ok), version, from: String(r.from ?? ''), message: String(r.message ?? '') };
  } catch {
    return { ok: false, version: '', message: '새 버전으로 바꾼 결과를 읽지 못했습니다.' };
  }
}

module.exports = { pickAsset, parseLatest, packagesFor, okFinalUrl, download, extract, checkExtracted, writable, helperScript, launchHelper, readResult, runPowerShell, psQuote, EXE, TOP, LATEST_URL, DOWNLOAD_PREFIX };
