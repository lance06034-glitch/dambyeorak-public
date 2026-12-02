const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createCalendars, isAllowedUrl, MAX_BYTES } = require('../electron/calendars.cjs');

const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:a@test', 'DTSTART;VALUE=DATE:20261201', 'SUMMARY:시험 일정', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s, 'utf8'), decryptString: (b) => b.toString('utf8') };

function setup(routes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-'));
  const asked = [];
  const fetch = async (url, opts) => {
    asked.push(url);
    assert.equal(opts.redirect, 'manual');
    const make = routes[url];
    if (!make) throw new Error(`unexpected request ${url}`);
    return make();
  };
  const cal = createCalendars({ file: path.join(dir, 'c.json'), cacheFile: path.join(dir, 'cache.json'), safeStorage, fetch, now: () => new Date(2026, 10, 30) });
  return { cal, asked, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const go = (to, status = 302) => () => new Response(null, { status, headers: { location: to } });
const ok = (body = ICS, headers = {}) => () => new Response(body, { status: 200, headers });

test('넘겨진 주소 규칙: https, 이 PC 안이면 http, 아이디·비밀번호 없음', () => {
  assert.ok(isAllowedUrl('https://calendar.google.com/x.ics'));
  assert.ok(isAllowedUrl('http://127.0.0.1:8080/x.ics'));
  assert.ok(!isAllowedUrl('http://calendar.google.com/x.ics'));
  assert.ok(!isAllowedUrl('http://192.168.0.10/x.ics'));
  assert.ok(!isAllowedUrl('https://user:pw@example.com/x.ics'));
  assert.ok(!isAllowedUrl('file:///C:/x.ics'));
  assert.ok(!isAllowedUrl('아무 말'));
});

test('https로 넘겨지면 따라가 읽는다', async () => {
  const { cal, asked, done } = setup({
    'https://a.example/cal.ics': go('https://b.example/real.ics'),
    'https://b.example/real.ics': ok(),
  });
  const item = await cal.add({ name: '학교', url: 'https://a.example/cal.ics' });
  assert.equal(item.count, 1);
  assert.deepEqual(asked, ['https://a.example/cal.ics', 'https://b.example/real.ics']);
  done();
});

test('https가 아닌 주소로 넘기면 그쪽에는 연결하지 않고 멈춘다', async () => {
  const { cal, asked, done } = setup({
    'https://a.example/cal.ics': go('http://192.168.0.10/admin'),
  });
  await assert.rejects(cal.add({ name: '학교', url: 'https://a.example/cal.ics' }), /https가 아닌 주소/);
  assert.deepEqual(asked, ['https://a.example/cal.ics']);
  assert.equal(cal.list().length, 0);
  done();
});

test('너무 여러 번 넘기면 멈춘다', async () => {
  const routes = {};
  for (let i = 0; i < 8; i++) routes[`https://a.example/${i}`] = go(`https://a.example/${i + 1}`);
  const { cal, asked, done } = setup(routes);
  await assert.rejects(cal.add({ name: '학교', url: 'https://a.example/0' }), /너무 여러 번/);
  assert.equal(asked.length, 6);
  done();
});

test('8MB를 넘으면 다 받기 전에 끊는다 (크기를 밝힌 것과 밝히지 않은 것)', async () => {
  let pulled = 0;
  const endless = () => new Response(new ReadableStream({
    pull(c) {
      pulled += 1;
      c.enqueue(new Uint8Array(1024 * 1024));
      if (pulled > 50) c.close();
    },
  }), { status: 200 });
  const { cal, done } = setup({
    'https://a.example/declared.ics': ok('x', { 'content-length': String(MAX_BYTES + 1) }),
    'https://a.example/stream.ics': endless,
  });
  await assert.rejects(cal.add({ name: '큰 것', url: 'https://a.example/declared.ics' }), /너무 큽니다/);
  await assert.rejects(cal.add({ name: '끝없는 것', url: 'https://a.example/stream.ics' }), /너무 큽니다/);
  assert.ok(pulled <= 10, `읽은 조각 ${pulled}개`);
  done();
});
