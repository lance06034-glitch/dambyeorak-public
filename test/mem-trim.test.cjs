const test = require('node:test');
const assert = require('node:assert/strict');
const { createTrimmer } = require('../electron/mem-trim.cjs');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function setup({ busy = () => false, gap = 0 } = {}) {
  const calls = [];
  const t = createTrimmer({ pids: () => [11, 22], busy, wait: 30, gap, trim: (pids) => calls.push(pids) });
  return { t, calls };
}

test('정한 시간이 지나면 담벼락 프로세스들의 메모리를 돌려준다', async () => {
  const { t, calls } = setup();
  t.soon();
  await wait(10);
  assert.equal(calls.length, 0);
  await wait(50);
  assert.deepEqual(calls, [[11, 22]]);
});

test('다시 부르면 처음부터 세고, 멈추면 하지 않는다', async () => {
  const { t, calls } = setup();
  t.soon();
  await wait(20);
  t.soon();
  await wait(20);
  assert.equal(calls.length, 0);
  t.cancel();
  await wait(50);
  assert.equal(calls.length, 0);
});

test('그때 담벼락을 쓰는 중이면 미루었다가, 손을 떼면 다시 부르지 않아도 한다', async () => {
  let using = true;
  const { t, calls } = setup({ busy: () => using });
  t.soon();
  await wait(50);
  assert.equal(calls.length, 0);
  using = false; // 창은 그대로 둔 채 자리를 비움(떠나는 일 없음)
  await wait(50);
  assert.equal(calls.length, 1);
  await wait(80);
  assert.equal(calls.length, 1); // 한 번 하고 나면 되풀이하지 않는다
});

test('꺼 두면 하지 않고, 너무 자주 하지 않는다', async () => {
  const { t, calls } = setup({ gap: 200 });
  t.setOn(false);
  t.soon();
  await wait(50);
  assert.equal(calls.length, 0);
  t.setOn(true);
  t.soon();
  await wait(50);
  assert.equal(calls.length, 1);
  t.soon(); // 방금 했으므로 gap이 지날 때까지 미룬다
  await wait(60);
  assert.equal(calls.length, 1);
  await wait(200);
  assert.equal(calls.length, 2);
});

test('돌려주다 오류가 나도 앱을 멈추지 않는다', async () => {
  const t = createTrimmer({ pids: () => [1], wait: 10, gap: 0, trim: () => { throw new Error('x'); } });
  const original = console.error;
  console.error = () => {};
  try {
    t.soon();
    await wait(40);
  } finally {
    console.error = original;
  }
});
