// 트레이와 창에 쓰는 아이콘(assets/icon.png)과 바로 가기 아이콘(assets/icon.ico)을 만든다.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const N = 64;
const px = Buffer.alloc(N * N * 4);
function rect(x0, y0, x1, y1, [r, g, b], radius = 0) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const dx = Math.max(x0 + radius - x - 1, x - (x1 - radius), 0);
      const dy = Math.max(y0 + radius - y - 1, y - (y1 - radius), 0);
      if (dx * dx + dy * dy > radius * radius) continue;
      px.set([r, g, b, 255], (y * N + x) * 4);
    }
  }
}
rect(2, 2, 62, 62, [43, 92, 138], 12);
rect(11, 12, 28, 32, [250, 240, 214], 3);
rect(11, 36, 28, 52, [226, 236, 245], 3);
rect(33, 12, 53, 52, [255, 255, 255], 3);
rect(33, 12, 53, 19, [179, 54, 43], 3);
for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) rect(36 + c * 5, 24 + r * 6, 39 + c * 5, 27 + r * 6, [98, 106, 96]);

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
const head = Buffer.alloc(13);
head.writeUInt32BE(N, 0);
head.writeUInt32BE(N, 4);
head.set([8, 6, 0, 0, 0], 8);
const rows = Buffer.concat(Array.from({ length: N }, (_, y) => Buffer.concat([Buffer.from([0]), px.subarray(y * N * 4, (y + 1) * N * 4)])));
mkdirSync(new URL('../assets/', import.meta.url), { recursive: true });
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
writeFileSync(new URL('../assets/icon.png', import.meta.url), png);

// 바로 가기에 쓰는 assets/icon.ico: ICO 안에 같은 PNG를 그대로 넣는다(윈도우 비스타부터 읽음).
const ico = Buffer.alloc(22);
ico.writeUInt16LE(0, 0); // 예약
ico.writeUInt16LE(1, 2); // 아이콘
ico.writeUInt16LE(1, 4); // 그림 1개
ico.writeUInt8(N, 6); // 너비
ico.writeUInt8(N, 7); // 높이
ico.writeUInt16LE(1, 10); // 면
ico.writeUInt16LE(32, 12); // 색 깊이
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18); // 그림이 시작하는 곳
writeFileSync(new URL('../assets/icon.ico', import.meta.url), Buffer.concat([ico, png]));
