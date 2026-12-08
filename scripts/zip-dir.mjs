// 폴더를 zip으로 묶는다(파일 이름에 UTF-8 표시를 붙여 윈도우 탐색기에서 한글이 깨지지 않게). 파일을 하나씩 읽어 바로 써서 메모리를 아낀다.
// pack.mjs와 시험(가짜 새 버전 만들기)이 함께 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function* walk(dir, rel = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const name = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) yield* walk(full, name);
    else yield { full, name };
  }
}

// dir 안의 것을 zip 안 top 폴더 아래에 넣는다. { count, raw } 를 돌려준다.
// include(rel): dir 안 상대 경로('resources/app/package.json' 꼴)를 받아 넣을지 정한다(없으면 모두).
export function zipDir(dir, zipFile, top, { include = () => true } = {}) {
  const fd = fs.openSync(zipFile, 'w');
  const central = [];
  let offset = 0;
  let count = 0;
  let raw = 0;
  for (const { full, name } of walk(dir, top)) {
    if (!include(name.slice(top.length + 1))) continue;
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
  return { count, raw };
}
