// 선생님들이 Node.js 없이 바로 쓰는 묶음 만들기: release\담벼락\담벼락.exe 와 release\dambyeorak-windows-x64-v버전.zip
// 쓰는 법: npm run pack  (먼저 npm install로 Electron을 받아 두어야 한다)
// Electron 실행 파일 옆 resources\app 폴더에 앱을 넣는 방식(Electron 공식 배포 방법)이라 따로 꾸러미가 필요 없다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const NAME = pkg.productName ?? '담벼락';
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const releaseDir = path.join(root, 'release');
const out = path.join(releaseDir, NAME);
const zipFile = path.join(releaseDir, `dambyeorak-windows-x64-v${pkg.version}.zip`);

const must = (p, hint) => { if (!fs.existsSync(p)) { console.error(`[pack] ${path.relative(root, p)} 이(가) 없습니다. ${hint}`); process.exit(1); } };
must(path.join(electronDist, 'electron.exe'), 'npm install을 먼저 하세요.');
must(path.join(root, 'dist', 'index.html'), 'npm run build를 먼저 하세요(npm run pack은 저절로 합니다).');
const koffiNative = path.join(root, 'node_modules', '@koromix', 'koffi-win32-x64');
must(koffiNative, 'npm install을 다시 하세요(koffi 윈도우용 파일).');

fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(zipFile, { force: true });
fs.mkdirSync(releaseDir, { recursive: true });

// 1) Electron 실행 파일과 부속(언어 파일은 postinstall에서 한국어·영어만 남김)
fs.cpSync(electronDist, out, { recursive: true });
fs.rmSync(path.join(out, 'resources', 'default_app.asar'), { force: true });
fs.renameSync(path.join(out, 'electron.exe'), path.join(out, `${NAME}.exe`));

// 2) 앱: resources\app 에 메인 코드, 화면(dist), 그림, 메인이 쓰는 src\*.mjs, 네이티브 모듈 koffi
const app = path.join(out, 'resources', 'app');
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: pkg.name, productName: NAME, version: pkg.version, description: pkg.description, main: pkg.main, private: true }, null, 2));
for (const dir of ['electron', 'dist', 'assets']) fs.cpSync(path.join(root, dir), path.join(app, dir), { recursive: true });
fs.mkdirSync(path.join(app, 'src'), { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'src'))) if (f.endsWith('.mjs')) fs.copyFileSync(path.join(root, 'src', f), path.join(app, 'src', f));
fs.cpSync(path.join(root, 'node_modules', 'koffi'), path.join(app, 'node_modules', 'koffi'), { recursive: true });
fs.cpSync(koffiNative, path.join(app, 'node_modules', '@koromix', 'koffi-win32-x64'), { recursive: true });

// 3) 읽어보기(메모장에서 한글이 보이도록 UTF-8 BOM + CRLF)
const readme = [
  `${NAME} ${pkg.version} (Windows 64비트)`,
  '',
  `1. 이 폴더를 원하는 곳(예: 문서, 바탕화면)에 두고 '${NAME}.exe'를 두 번 누르세요.`,
  `2. 처음 실행할 때 'Windows의 PC 보호' 창이 뜨면 '추가 정보' → '실행'을 누르세요(서명하지 않은 프로그램이라 뜹니다).`,
  `3. 기록은 '문서\\담벼락기록' 폴더에 저장됩니다. 새 버전으로 바꿀 때는 이 폴더만 새것으로 바꾸면 되고 기록은 그대로 남습니다.`,
  `4. 윈도우를 켤 때 함께 켜려면 담벼락 설정 › 화면·시작 › 자동 시작을 켜세요.`,
  `5. 지우려면 이 폴더를 지우면 됩니다. 기록(문서\\담벼락기록)과 설정(%APPDATA%\\담벼락)은 따로 남습니다.`,
  '',
  `이 폴더 안의 Electron(LICENSE, LICENSES.chromium.html)은 MIT 등 각 라이선스를 따릅니다.`,
].join('\r\n');
fs.writeFileSync(path.join(out, '읽어보기.txt'), `﻿${readme}\r\n`, 'utf8');

// 4) zip(파일 이름은 UTF-8 표시를 붙여 윈도우 탐색기에서 한글이 깨지지 않게). 파일을 하나씩 읽어 바로 써서 메모리를 아낀다.
function* walk(dir, rel = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const name = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) yield* walk(full, name);
    else yield { full, name };
  }
}
const fd = fs.openSync(zipFile, 'w');
const central = [];
let offset = 0;
let count = 0;
let raw = 0;
for (const { full, name } of walk(out, NAME)) {
  const data = fs.readFileSync(full);
  const { mtime } = fs.statSync(full);
  const time = (mtime.getHours() << 11) | (mtime.getMinutes() << 5) | Math.floor(mtime.getSeconds() / 2);
  const date = ((Math.max(mtime.getFullYear(), 1980) - 1980) << 9) | ((mtime.getMonth() + 1) << 5) | mtime.getDate();
  const crc = zlib.crc32(data) >>> 0;
  const body = zlib.deflateRawSync(data, { level: 9 });
  const nameBuf = Buffer.from(name, 'utf8');
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
  head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(body.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
  fs.writeSync(fd, head); fs.writeSync(fd, nameBuf); fs.writeSync(fd, body);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x0800, 8); entry.writeUInt16LE(8, 10);
  entry.writeUInt16LE(time, 12); entry.writeUInt16LE(date, 14); entry.writeUInt32LE(crc, 16);
  entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(nameBuf.length, 28); entry.writeUInt32LE(offset, 42);
  central.push(entry, nameBuf);
  offset += head.length + nameBuf.length + body.length;
  count += 1;
  raw += data.length;
}
const dirBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(dirBuf.length, 12); end.writeUInt32LE(offset, 16);
fs.writeSync(fd, dirBuf); fs.writeSync(fd, end);
fs.closeSync(fd);
const mb = (n) => `${(n / 1024 / 1024).toFixed(0)}MB`;
console.log(`[pack] ${path.relative(root, out)}\\${NAME}.exe (${count}개 파일, ${mb(raw)})`);
console.log(`[pack] ${path.relative(root, zipFile)} (${mb(fs.statSync(zipFile).size)})`);
