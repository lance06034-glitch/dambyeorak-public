const test = require('node:test');
const assert = require('node:assert/strict');
const { LAYOUTS, fit, toRatio, fromRatio, isRatio, afterMove, resize, nearDock } = require('../electron/placement.cjs');

const big = { x: 0, y: 0, width: 2195, height: 1187 };
const small = { x: -1920, y: 157, width: 1920, height: 1032 };
const inside = (b, a) => b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;

test('큰 화면의 창을 작은 화면에 놓아도 밖으로 나가지 않는다', () => {
  const b = fit({ x: -1703, y: 157, width: 1640, height: 1184 }, small);
  assert.ok(inside(b, small));
  assert.deepEqual(b, { x: -1703, y: 157, width: 1640, height: 1032 });
});

test('모든 배치가 어떤 해상도에서도 화면 안에 들어온다', () => {
  const areas = [big, small, { x: 0, y: 0, width: 1093, height: 582 }, { x: 0, y: 0, width: 1080, height: 1880 }, { x: 3840, y: -200, width: 800, height: 560 }, { x: 0, y: 0, width: 500, height: 400 }];
  for (const area of areas) for (const r of Object.values(LAYOUTS)) assert.ok(inside(fromRatio(r, area), area), JSON.stringify(area));
});

test('해상도가 바뀌어도 같은 비율을 지키고, 여러 번 왕복해도 크기가 변하지 않는다', () => {
  let ratio = LAYOUTS['right-wide'];
  for (let i = 0; i < 20; i++) ratio = toRatio(fromRatio(ratio, i % 2 ? small : big), i % 2 ? small : big);
  const b = fromRatio(ratio, big);
  assert.ok(Math.abs(b.width - 1646) <= 3 && b.height === 1187, JSON.stringify(b));
});

test('다른 화면으로 끌어 옮기면 그 화면에서 같은 비율이 된다', () => {
  const ratio = LAYOUTS['right-wide'];
  const r = afterMove({ ratio, lastSize: { width: 1646, height: 1187 }, bounds: { x: -1703, y: 300, width: 1646, height: 1187 }, area: small, sameDisplay: false });
  const b = fromRatio(r, small);
  assert.deepEqual([b.width, b.height, b.y], [1440, 1032, 157]);
  assert.ok(inside(b, small));
});

test('같은 화면에서 옮기기만 하면 크기 비율은 그대로고, 붙이기로 바뀐 크기는 따라간다', () => {
  const ratio = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
  const lastSize = { width: 960, height: 516 };
  const moved = afterMove({ ratio, lastSize, bounds: { x: -1500, y: 400, width: 963, height: 518 }, area: small, sameDisplay: true });
  assert.deepEqual([moved.w, moved.h], [0.5, 0.5]);
  const snapped = afterMove({ ratio, lastSize, bounds: { x: -1920, y: 157, width: 960, height: 1032 }, area: small, sameDisplay: true });
  assert.deepEqual([snapped.w, snapped.h], [0.5, 1]);
});

test('손잡이를 끌면 반대쪽은 움직이지 않고, 너무 작아지거나 화면을 넘지 않는다', () => {
  const start = { x: 100, y: 100, width: 1000, height: 800 };
  assert.deepEqual(resize(start, 'w', -50, 0, big), { x: 50, y: 100, width: 1050, height: 800 });
  assert.deepEqual(resize(start, 'se', 100, 50, big), { x: 100, y: 100, width: 1100, height: 850 });
  const tiny = resize(start, 'nw', 5000, 5000, big);
  assert.deepEqual([tiny.width, tiny.height, tiny.x + tiny.width, tiny.y + tiny.height], [640, 460, 1100, 900]);
  assert.ok(inside(resize(start, 'se', 9999, 9999, big), big));
  assert.ok(inside(resize(start, 'nw', -9999, -9999, big), big));
});

test('깨진 값은 쓰지 않는다', () => {
  assert.equal(isRatio({ x: 0, y: 0, w: 0.5, h: 1 }), true);
  for (const r of [null, {}, { x: 0, y: 0, w: 0, h: 1 }, { x: NaN, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: '1', h: 1 }]) assert.equal(isRatio(r), false);
});

test('떼어 둔 즐겨찾기는 담벼락 왼쪽 가장자리에 걸쳐 놓을 때만 붙는다', () => {
  const main = { x: 672, y: 103, width: 1056, height: 826 };
  const at = (x, y) => ({ x, y, width: 240, height: 420 });
  assert.equal(nearDock(at(472, 300), main), true); // 가장자리에 걸침
  assert.equal(nearDock(at(400, 300), main), true); // 오른쪽 끝이 40 안으로 다가옴
  assert.equal(nearDock(at(700, 300), main), true); // 왼쪽 끝을 맞춰 겹침
  assert.equal(nearDock(at(60, 500), main), false); // 멀리 있음
  assert.equal(nearDock(at(1100, 300), main), false); // 담벼락 한가운데 위
  assert.equal(nearDock(at(472, 920), main), false); // 세로로 거의 겹치지 않음
  assert.equal(nearDock(at(0, 200), { x: 0, y: 0, width: 1920, height: 1032 }), true); // 화면 왼쪽 끝에 붙은 담벼락
});
