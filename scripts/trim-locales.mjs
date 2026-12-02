// Electron이 함께 가져오는 55개 언어 파일 가운데 한국어·영어만 남긴다(약 48MB 절약).
// 언어 파일은 오른쪽 클릭 메뉴처럼 Electron이 스스로 띄우는 글자에만 쓰이고, 없으면 영어로 보인다.
// npm install 뒤에 저절로 돈다(package.json의 postinstall). 다시 받으려면 node_modules\electron을 지우고 npm install.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'electron', 'dist', 'locales');
const KEEP = new Set(['ko.pak', 'en-US.pak']);

if (!fs.existsSync(path.join(dir, 'ko.pak')) || !fs.existsSync(path.join(dir, 'en-US.pak'))) {
  console.log('[trim-locales] 한국어·영어 언어 파일이 없어 그대로 둡니다.');
} else {
  let removed = 0;
  let freed = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.pak') || KEEP.has(name)) continue;
    const file = path.join(dir, name);
    freed += fs.statSync(file).size;
    fs.rmSync(file);
    removed += 1;
  }
  console.log(`[trim-locales] 언어 파일 ${removed}개를 지웠습니다 (${(freed / 1024 / 1024).toFixed(1)}MB).`);
}
