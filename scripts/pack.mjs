// 선생님들이 Node.js 없이 바로 쓰는 묶음 만들기: release\담벼락\담벼락.exe 와 release\dambyeorak-windows-x64-v버전.zip
// (자동 업데이트용 release\dambyeorak-app-update-v버전.zip, release\latest.json 도 함께)
// 쓰는 법: npm run pack  (먼저 npm install로 Electron을 받아 두어야 한다)
// Electron 실행 파일 옆 resources\app 폴더에 앱을 넣는 방식(Electron 공식 배포 방법)이라 따로 꾸러미가 필요 없다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { zipDir } from './zip-dir.mjs';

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
  `3. 처음 켜면 바탕화면·시작 메뉴에 바로 가기를 만들지 묻습니다(설정 › 화면·시작 › 바로 가기에서도 만들 수 있음).`,
  `4. 기록은 '문서\\담벼락기록' 폴더에 저장됩니다. 새 버전이 나오면 담벼락 위쪽에 알림이 뜨고 '지금 바꾸기'를 누르면 바뀝니다. 기록과 설정은 그대로 남습니다.`,
  `5. 윈도우를 켤 때 함께 켜려면 담벼락 설정 › 화면·시작 › 자동 시작을 켜세요.`,
  `6. 지우려면 이 폴더를 지우면 됩니다. 기록(문서\\담벼락기록)과 설정(%APPDATA%\\담벼락)은 따로 남습니다. 바로 가기는 따로 지워 주세요.`,
  '',
  `이 폴더 안의 Electron(LICENSE, LICENSES.chromium.html)은 MIT 등 각 라이선스를 따릅니다.`,
].join('\r\n');
fs.writeFileSync(path.join(out, '읽어보기.txt'), `﻿${readme}\r\n`, 'utf8');

// 4) zip
const { count, raw } = zipDir(out, zipFile, NAME);
const mb = (n) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)}MB`;
console.log(`[pack] ${path.relative(root, out)}\\${NAME}.exe (${count}개 파일, ${mb(raw)})`);
console.log(`[pack] ${path.relative(root, zipFile)} (${mb(fs.statSync(zipFile).size)})`);

// 5) 자동 업데이트용: 앱 부분만 담은 zip(resources\app과 읽어보기)과 버전 정보 latest.json.
// 담벼락은 latest.json을 읽고, Electron 버전이 같으면 작은 zip만 받는다(다르면 위의 전체 zip).
// 셋 다 Release에 올린다. 선생님이 직접 받을 것은 전체 zip 하나뿐이다.
const appZip = path.join(releaseDir, `dambyeorak-app-update-v${pkg.version}.zip`);
fs.rmSync(appZip, { force: true });
const appPart = zipDir(out, appZip, NAME, { include: (rel) => rel.startsWith('resources/app/') || rel === '읽어보기.txt' });
const electron = fs.readFileSync(path.join(out, 'version'), 'utf8').trim();
const describe = (file) => ({ name: path.basename(file), size: fs.statSync(file).size, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
const latest = { version: pkg.version, electron, full: describe(zipFile), app: describe(appZip) };
fs.writeFileSync(path.join(releaseDir, 'latest.json'), `${JSON.stringify(latest, null, 2)}\n`);
console.log(`[pack] ${path.relative(root, appZip)} (${appPart.count}개 파일, ${mb(latest.app.size)}, Electron ${electron})`);
console.log(`[pack] ${path.relative(root, path.join(releaseDir, 'latest.json'))}`);
