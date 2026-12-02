const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { releaseWhenIdle } = require('../electron/idle.cjs');

function fakeWin() {
  const w = new EventEmitter();
  w.visible = true;
  w.destroyed = false;
  w.isVisible = () => w.visible;
  w.isDestroyed = () => w.destroyed;
  w.hide = () => { w.visible = false; w.emit('hide'); };
  w.show = () => { w.visible = true; w.emit('show'); };
  return w;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('숨긴 채로 정한 시간이 지나면 없앤다', async () => {
  const w = fakeWin();
  let released = 0;
  releaseWhenIdle(w, () => { released++; }, 40);
  w.hide();
  await wait(80);
  assert.equal(released, 1);
});

test('그 전에 다시 보이면 없애지 않고, 다시 숨기면 처음부터 센다', async () => {
  const w = fakeWin();
  let released = 0;
  releaseWhenIdle(w, () => { released++; }, 60);
  w.hide();
  await wait(30);
  w.show();
  await wait(60);
  assert.equal(released, 0);
  w.hide();
  await wait(30);
  assert.equal(released, 0);
  await wait(60);
  assert.equal(released, 1);
});

test('이미 없어진 창은 건드리지 않는다', async () => {
  const w = fakeWin();
  let released = 0;
  releaseWhenIdle(w, () => { released++; }, 30);
  w.hide();
  w.emit('closed');
  await wait(60);
  assert.equal(released, 0);
});
