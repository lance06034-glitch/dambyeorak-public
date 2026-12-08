const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pickAsset, parseLatest, packagesFor, okFinalUrl, download, checkExtracted, writable, helperScript, launchHelper, readResult, psQuote, LATEST_URL } = require('../electron/updater.cjs');

const MB = 1024 * 1024;
const release = (assets) => ({ tag_name: 'v0.3.2', assets });
const zipAsset = { name: 'dambyeorak-windows-x64-v0.3.2.zip', size: 150 * MB, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: 'https://github.com/lance06034-glitch/dambyeorak-public/releases/download/v0.3.2/dambyeorak-windows-x64-v0.3.2.zip' };

test('picks only our zip for that version from our repo', () => {
  assert.deepEqual(pickAsset(release([zipAsset]), '0.3.2'), { name: zipAsset.name, url: zipAsset.browser_download_url, size: 150 * MB, sha256: 'a'.repeat(64) });
  assert.equal(pickAsset(release([zipAsset]), '0.3.3'), null);
  assert.equal(pickAsset(release([{ ...zipAsset, browser_download_url: 'https://evil.example.com/x.zip' }]), '0.3.2'), null);
  assert.equal(pickAsset(release([{ ...zipAsset, browser_download_url: 'https://github.com/someone/else/releases/download/v0.3.2/dambyeorak-windows-x64-v0.3.2.zip' }]), '0.3.2'), null);
  assert.equal(pickAsset(release([{ ...zipAsset, name: 'source.zip' }]), '0.3.2'), null);
  assert.equal(pickAsset(release([{ ...zipAsset, size: 10 }]), '0.3.2'), null);
  assert.equal(pickAsset(release([{ ...zipAsset, digest: undefined }]), '0.3.2').sha256, null);
  assert.equal(pickAsset({}, '0.3.2'), null);
  // 시험 서버는 allowLocal일 때만
  const local = { ...zipAsset, browser_download_url: 'http://127.0.0.1:9999/z.zip' };
  assert.equal(pickAsset(release([local]), '0.3.2'), null);
  assert.equal(pickAsset(release([local]), '0.3.2', { allowLocal: true }).url, 'http://127.0.0.1:9999/z.zip');
});

test('final download address must be GitHub over https', () => {
  assert.equal(okFinalUrl('https://release-assets.githubusercontent.com/github-production-release-asset/1/x?sig=1'), true);
  assert.equal(okFinalUrl('https://objects.githubusercontent.com/x'), true);
  assert.equal(okFinalUrl('https://github.com/a/b'), true);
  assert.equal(okFinalUrl('http://objects.githubusercontent.com/x'), false);
  assert.equal(okFinalUrl('https://githubusercontent.com.evil.example/x'), false);
  assert.equal(okFinalUrl('https://evilgithubusercontent.com/x'), false);
  assert.equal(okFinalUrl('http://127.0.0.1:1/x'), false);
  assert.equal(okFinalUrl('http://127.0.0.1:1/x', true), true);
  assert.equal(okFinalUrl('not a url'), false);
});

function fakeFetch(body, { status = 200, url = 'https://objects.githubusercontent.com/x', chunk = 64 * 1024, stall = false } = {}) {
  return async (_u, { signal }) => ({
    ok: status === 200,
    status,
    url,
    body: (async function* gen() {
      for (let i = 0; i < body.length; i += chunk) {
        if (stall && i > 0) await new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
        yield body.subarray(i, i + chunk);
      }
    })(),
  });
}

test('download checks size and sha256, reports progress, removes bad files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '업데이트 '));
  const body = crypto.randomBytes(300 * 1024);
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const file = path.join(dir, 'a.zip');
  const seen = [];
  await download({ url: 'u', size: body.length, sha256, file, fetchImpl: fakeFetch(body), onProgress: (p) => seen.push(p) });
  assert.deepEqual(fs.readFileSync(file), body);
  assert.equal(seen.at(-1), 1);

  await assert.rejects(download({ url: 'u', size: body.length, sha256: 'b'.repeat(64), file, fetchImpl: fakeFetch(body) }), /깨졌습니다/);
  assert.equal(fs.existsSync(file), false);
  await assert.rejects(download({ url: 'u', size: body.length + 5, sha256: null, file, fetchImpl: fakeFetch(body) }), /끝까지/);
  await assert.rejects(download({ url: 'u', size: body.length - 5, sha256: null, file, fetchImpl: fakeFetch(body) }), /크기보다 큽니다/);
  await assert.rejects(download({ url: 'u', size: body.length, sha256, file, fetchImpl: fakeFetch(body, { url: 'https://evil.example.com/x' }) }), /깃허브가 아니라서/);
  await assert.rejects(download({ url: 'u', size: body.length, sha256, file, fetchImpl: fakeFetch(body, { status: 404 }) }), /404/);
  await assert.rejects(download({ url: 'u', size: body.length, sha256, file, idleMs: 50, fetchImpl: fakeFetch(body, { stall: true }) }), /느리거나 끊겨/);
  assert.equal(fs.existsSync(file), false);
});

test('extracted folder must hold 담벼락.exe of that version', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '푼 곳 '));
  assert.throws(() => checkExtracted(dir, '0.3.2'), /담벼락.exe가 없습니다/);
  const top = path.join(dir, '담벼락');
  fs.mkdirSync(path.join(top, 'resources', 'app'), { recursive: true });
  fs.writeFileSync(path.join(top, '담벼락.exe'), 'x');
  assert.throws(() => checkExtracted(dir, '0.3.2'), /알 수 없음/);
  fs.writeFileSync(path.join(top, 'resources', 'app', 'package.json'), JSON.stringify({ version: '0.3.1' }));
  assert.throws(() => checkExtracted(dir, '0.3.2'), /0\.3\.1/);
  fs.writeFileSync(path.join(top, 'resources', 'app', 'package.json'), JSON.stringify({ version: '0.3.2' }));
  assert.equal(checkExtracted(dir, '0.3.2'), top);
  assert.equal(writable(dir), true);
  assert.equal(writable(path.join(dir, '없는 폴더')), false);
});

test('helper script quotes paths and keeps only safe flags', () => {
  const script = helperScript({ pid: 42, src: "C:\\임시\\새 버전\\담벼락", dst: "C:\\Users\\o'brien\\담벼락", keep: 'C:\\임시\\이전', result: 'C:\\설정\\update-result.json', version: '0.3.2', from: '0.3.1', relaunch: true, args: ['--user-data-dir=C:\\a b\\ud', '--remote-debugging-port=9', 'positional', '--bad="x"'] });
  assert.match(script, /\$appPid = 42/);
  assert.match(script, /\$dst = 'C:\\Users\\o''brien\\담벼락'/);
  assert.match(script, /\$argList = @\('"--user-data-dir=C:\\a b\\ud"', '"--remote-debugging-port=9"'\)/);
  assert.doesNotMatch(script, /positional|bad=/);
  assert.match(script, /Start-Process -FilePath \$exe/);
  assert.match(script, /"version":"0\.3\.2","from":"0\.3\.1"/);
  assert.match(script, /'\/MIR'/);
  assert.doesNotMatch(helperScript({ pid: 1, src: 'a', dst: 'b', keep: 'c', result: 'd', version: '1.0.0', from: '0.9.0', relaunch: false }), /Start-Process/);
  assert.equal(psQuote("a'b"), "'a''b'");
});

test('helper runs detached from the new exe in node mode, outside the app folder', () => {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), '새 버전 '));
  const calls = [];
  const fake = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { unref() {} }; };
  const runner = path.join(stage, '새것', '담벼락', '담벼락.exe');
  launchHelper({ pid: 7, src: path.dirname(runner), dst: 'C:\\담벼락', keep: path.join(stage, '이전'), result: path.join(stage, 'r.json'), version: '0.3.3', from: '0.3.2', relaunch: true, args: ['--user-data-dir=C:\\ud', 'x'] }, { runner, stage, log: path.join(stage, 'log.txt') }, fake);
  assert.equal(calls.length, 1);
  const [{ cmd, args, opts }] = calls;
  assert.equal(cmd, runner);
  assert.equal(opts.detached, true);
  assert.equal(opts.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(opts.cwd, stage);
  assert.deepEqual(args, [path.join(stage, 'apply-update.cjs'), path.join(stage, 'apply-update.json')]);
  const job = JSON.parse(fs.readFileSync(args[1], 'utf8'));
  assert.equal(job.exe, 'C:\\담벼락\\담벼락.exe');
  assert.deepEqual(job.args, ['--user-data-dir=C:\\ud']);
  assert.match(job.script, /Remove-Item Env:ELECTRON_RUN_AS_NODE/);
  assert.equal(job.marker, path.join(stage, 'apply-update.ran'));
  assert.ok(job.script.indexOf('apply-update.ran') < job.script.indexOf('$appPid')); // 맨 먼저 표시한다
  const js = fs.readFileSync(args[0], 'utf8');
  assert.match(js, /delete env\.ELECTRON_RUN_AS_NODE/);
  new Function('require', 'process', js); // 문법만 확인(돌리지는 않음)
});

test('result file is read once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '결과 '));
  const file = path.join(dir, 'update-result.json');
  assert.equal(readResult(file, '0.3.2'), null);
  fs.writeFileSync(file, `\uFEFF${JSON.stringify({ ok: true, version: '0.3.2', from: '0.3.1', message: '' })}`);
  assert.deepEqual(readResult(file, '0.3.2'), { ok: true, version: '0.3.2', from: '0.3.1', message: '' });
  assert.equal(fs.existsSync(file), false);
  fs.writeFileSync(file, JSON.stringify({ ok: true, version: '0.3.2' }));
  assert.equal(readResult(file, '0.3.1').ok, false); // 바꿨다는데 버전이 그대로
  fs.writeFileSync(file, JSON.stringify({ ok: false, version: '0.3.2', message: '담벼락이 아직 꺼지지 않아 바꾸지 못했습니다.' }));
  assert.match(readResult(file, '0.3.1').message, /꺼지지 않아/);
  fs.writeFileSync(file, '깨진 파일');
  assert.equal(readResult(file, '0.3.1').ok, false);
});

const latest = {
  version: '0.3.3',
  electron: '45.5.0',
  full: { name: 'dambyeorak-windows-x64-v0.3.3.zip', size: 143 * MB, sha256: 'A'.repeat(64) },
  app: { name: 'dambyeorak-app-update-v0.3.3.zip', size: 2 * MB, sha256: 'b'.repeat(64) },
};

test('latest.json gives both zips with GitHub download addresses', () => {
  assert.match(LATEST_URL, /^https:\/\/github\.com\/lance06034-glitch\/dambyeorak-public\/releases\/latest\/download\/latest\.json$/);
  const info = parseLatest(latest);
  assert.deepEqual(info.asset, { name: latest.full.name, url: `https://github.com/lance06034-glitch/dambyeorak-public/releases/download/v0.3.3/${latest.full.name}`, size: 143 * MB, sha256: 'a'.repeat(64) });
  assert.deepEqual(info.app, { name: latest.app.name, url: `https://github.com/lance06034-glitch/dambyeorak-public/releases/download/v0.3.3/${latest.app.name}`, size: 2 * MB, sha256: 'b'.repeat(64), electron: '45.5.0' });
  assert.equal(parseLatest(latest, { base: 'http://127.0.0.1:9/download/' }).app.url, `http://127.0.0.1:9/download/v0.3.3/${latest.app.name}`);
  // 맞지 않는 곳이 있으면 쓰지 않는다(전체가 없으면 null → API로 봄, 앱 부분만 이상하면 전체만).
  assert.equal(parseLatest({ ...latest, version: 'v0.3.3' }), null);
  assert.equal(parseLatest({ ...latest, full: { ...latest.full, name: 'dambyeorak-windows-x64-v0.3.2.zip' } }), null);
  assert.equal(parseLatest({ ...latest, full: { ...latest.full, sha256: 'x' } }), null);
  assert.equal(parseLatest({ ...latest, full: { ...latest.full, name: '../evil.zip' } }), null);
  assert.equal(parseLatest({ ...latest, app: { ...latest.app, name: 'dambyeorak-app-update-v0.3.2.zip' } }).app, null);
  assert.equal(parseLatest({ ...latest, app: { ...latest.app, size: 10 } }).app, null);
  assert.equal(parseLatest({ ...latest, electron: undefined }).app, null);
  assert.equal(parseLatest({ ...latest, app: undefined }).app, null);
  assert.equal(parseLatest(null), null);
});

test('small app zip only when Electron is the same, full zip after it', () => {
  const info = parseLatest(latest);
  assert.deepEqual(packagesFor(info, '45.5.0').map((p) => [p.name, p.appOnly]), [[latest.app.name, true], [latest.full.name, false]]);
  assert.deepEqual(packagesFor(info, '46.0.0').map((p) => p.appOnly), [false]);
  assert.deepEqual(packagesFor({ ...info, app: null }, '45.5.0').map((p) => p.appOnly), [false]);
  assert.deepEqual(packagesFor({ version: '0.3.3', asset: null, app: null }, '45.5.0'), []);
  assert.deepEqual(packagesFor(null, '45.5.0'), []);
});

test('app-only zip may hold only resources/app and the readme', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '앱만 '));
  const top = path.join(dir, '담벼락');
  const app = path.join(top, 'resources', 'app');
  assert.throws(() => checkExtracted(dir, '0.3.3', { appOnly: true }), /앱이 없습니다/);
  fs.mkdirSync(path.join(app, 'electron'), { recursive: true });
  fs.writeFileSync(path.join(app, 'electron', 'main.cjs'), '');
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ version: '0.3.3' }));
  fs.writeFileSync(path.join(top, '읽어보기.txt'), 'x');
  assert.equal(checkExtracted(dir, '0.3.3', { appOnly: true }), top); // exe 없어도 됨
  assert.throws(() => checkExtracted(dir, '0.3.4', { appOnly: true }), /0\.3\.3/);
  fs.writeFileSync(path.join(top, 'resources', 'default_app.asar'), 'x');
  assert.throws(() => checkExtracted(dir, '0.3.3', { appOnly: true }), /앱 부분만이 아닙니다/);
  fs.rmSync(path.join(top, 'resources', 'default_app.asar'));
  fs.writeFileSync(path.join(top, '담벼락.exe'), 'x');
  assert.throws(() => checkExtracted(dir, '0.3.3', { appOnly: true }), /앱 부분만이 아닙니다/);
});

test('app-only helper keeps and restores resources only, and ignores its own runner', () => {
  const base = { pid: 1, src: 'C:\\임시\\새 버전\\담벼락', dst: 'C:\\담벼락', keep: 'C:\\임시\\이전', result: 'r', version: '0.3.3', from: '0.3.2', relaunch: true };
  const full = helperScript(base);
  const part = helperScript({ ...base, appOnly: true });
  assert.match(full, /Copy-Tree \$dst \$keep @\('\/MIR'\)/);
  assert.match(full, /Copy-Tree \$keep \$dst @\('\/MIR'\)/);
  assert.match(part, /Copy-Tree \(Join-Path \$dst 'resources'\) \(Join-Path \$keep 'resources'\) @\('\/MIR'\)/);
  assert.match(part, /Copy-Tree \(Join-Path \$keep 'resources'\) \(Join-Path \$dst 'resources'\) @\('\/MIR'\)/);
  assert.doesNotMatch(part, /Copy-Tree \$dst \$keep/);
  for (const s of [full, part]) assert.match(s, /\$_\.Id -ne \$helperPid/);
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), '앱만 도우미 '));
  const calls = [];
  const runner = 'C:\\담벼락\\담벼락.exe';
  launchHelper({ ...base, keep: path.join(stage, '이전'), result: path.join(stage, 'r.json'), appOnly: true }, { runner, stage, log: path.join(stage, 'log.txt') }, (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { unref() {} }; });
  assert.equal(calls[0].cmd, runner);
  const job = JSON.parse(fs.readFileSync(calls[0].args[1], 'utf8'));
  assert.equal(job.exe, 'C:\\담벼락\\담벼락.exe'); // 다시 켜는 것은 담벼락 폴더의 exe
  assert.match(job.script, /\$dst = 'C:\\담벼락'/);
  assert.match(job.script, /Join-Path \$keep 'resources'/);
  assert.match(fs.readFileSync(calls[0].args[0], 'utf8'), /DAMBYEORAK_HELPER_PID: String\(process\.pid\)/);
});
