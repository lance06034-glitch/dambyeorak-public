const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { MODEL, MAX_CHARS, summarizeText, checkKey, readSummary } = require('../electron/ai.cjs');
const { createKeyStore } = require('../electron/key-store.cjs');

const KEY = 'test-key-0123456789-abcdef';
const HOST = 'https://generativelanguage.googleapis.com/v1beta';
const good = { headline: '계획서 27일 5시까지 제출', points: ['계획서는 27일 금요일 오후 5시까지 제출한다.', '양식은 공지에 있다.'] };
const message = (body, finishReason = 'STOP') => ({
  candidates: [{ finishReason, content: { role: 'model', parts: [{ text: '생각', thought: true }, { text: typeof body === 'string' ? body : JSON.stringify(body) }] } }],
  modelVersion: MODEL,
});
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const apiError = (status, code, reason) => reply(status, { error: { code: status, message: 'x', status: code, details: reason ? [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] : [] } });
const summarize = (fetch, text = '비밀 글') => summarizeText({ apiKey: KEY, date: '2026-11-25', text, fetch, retryDelay: 1 });

test('누른 글만 정해진 주소로 보내고 결과를 읽는다', async () => {
  const calls = [];
  const result = await summarize(async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return reply(200, message(good));
  }, '계획서는 27일까지 내 주세요.');
  assert.deepEqual(result, { ...good, model: MODEL });
  assert.equal(calls.length, 1);
  const { url, init, body } = calls[0];
  assert.equal(url, `${HOST}/models/${MODEL}:generateContent`);
  assert.ok(!url.includes(KEY)); // 키는 주소가 아니라 머리글로만 보낸다.
  assert.equal(new Headers(init.headers).get('x-goog-api-key'), KEY);
  assert.equal(init.redirect, 'error');
  assert.equal(body.store, false);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.contents.length, 1);
  assert.equal(body.contents[0].parts[0].text, '<note date="2026-11-25">\n계획서는 27일까지 내 주세요.\n</note>');
});

test('거절되거나 잘린 응답은 저장하지 않는다', () => {
  assert.throws(() => readSummary({ promptFeedback: { blockReason: 'SAFETY' } }), /요약하지 않았습니다/);
  for (const reason of ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'SPII']) assert.throws(() => readSummary(message(good, reason)), /요약하지 않았습니다/);
  for (const reason of ['MAX_TOKENS', 'OTHER', 'CONTINUATION', undefined]) {
    const r = message(good);
    r.candidates[0].finishReason = reason;
    assert.throws(() => readSummary(r), /끝까지/);
  }
  assert.throws(() => readSummary({}), /끝까지/);
  assert.throws(() => readSummary(null), /끝까지/);
  assert.throws(() => readSummary(message('{"headline":')), /읽지 못했습니다/);
  assert.throws(() => readSummary(message({ headline: ' ', points: ['a'] })), /비어/);
  assert.throws(() => readSummary(message({ headline: 'a', points: [] })), /비어/);
});

test('여러 줄로 온 값은 한 줄로, 항목은 세 개까지만 쓴다', () => {
  const r = readSummary(message({ headline: '한\n줄', points: ['a\nb', '', 'c', 'd', 'e'] }));
  assert.deepEqual(r, { headline: '한 줄', points: ['a b', 'c', 'd'], model: MODEL });
});

test('오류는 쉬운 말로 바꾸고 글 내용과 키를 담지 않는다', async () => {
  const cases = [
    [400, 'INVALID_ARGUMENT', 'API_KEY_INVALID', /올바르지/],
    [401, 'UNAUTHENTICATED', null, /올바르지/],
    [402, 'FAILED_PRECONDITION', null, /크레딧/],
    [403, 'PERMISSION_DENIED', null, /권한/],
    [404, 'NOT_FOUND', null, /모델/],
    [429, 'RESOURCE_EXHAUSTED', null, /너무 많/],
    [400, 'FAILED_PRECONDITION', null, /지역/],
    [400, 'INVALID_ARGUMENT', null, /\(400\)/],
    [500, 'INTERNAL', null, /바쁩/],
    [503, 'UNAVAILABLE', null, /바쁩/],
  ];
  for (const [status, code, reason, pattern] of cases) {
    const err = await summarize(async () => apiError(status, code, reason)).catch((e) => e);
    assert.match(err.message, pattern, `${status} ${err.message}`);
    assert.equal(err.code, undefined);
    const dump = JSON.stringify(err, Object.getOwnPropertyNames(err));
    assert.ok(!dump.includes('비밀 글') && !dump.includes(KEY));
  }
  const html = await summarize(async () => new Response('<html>', { status: 502 })).catch((e) => e);
  assert.match(html.message, /바쁩/);
  const offline = await summarize(async () => { throw new TypeError('fetch failed'); }).catch((e) => e);
  assert.match(offline.message, /연결하지 못했습니다/);
  const late = await summarize(async () => { throw new DOMException('x', 'TimeoutError'); }).catch((e) => e);
  assert.match(late.message, /늦어/);
});

test('서버가 붐빌 때(5xx)만 두 번까지 다시 시도하고, 한도 초과(429)는 바로 알린다', async () => {
  const count = async (status, code) => {
    let n = 0;
    await summarize(async () => { n++; return apiError(status, code); }).catch(() => {});
    return n;
  };
  // 담벼락 모델 3번(처음 + 다시 두 번) + 다른 모델 두 개 한 번씩
  assert.equal(await count(503, 'UNAVAILABLE'), 5);
  assert.equal(await count(500, 'INTERNAL'), 5);
  assert.equal(await count(429, 'RESOURCE_EXHAUSTED'), 1);
  assert.equal(await count(400, 'INVALID_ARGUMENT'), 1);
  let n = 0;
  const result = await summarize(async () => (n++ === 0 ? apiError(503, 'UNAVAILABLE') : reply(200, message(good))));
  assert.equal(result.headline, good.headline);
});

test('계속 붐비면 다른 Gemini 모델로(생각 설정 없이) 보내고, 그 키로 못 쓰는 모델은 건너뛴다', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    const model = /models\/([^:]+):/.exec(String(url))[1];
    calls.push([model, Boolean(JSON.parse(init.body).generationConfig.thinkingConfig)]);
    if (model === MODEL) return apiError(503, 'UNAVAILABLE');
    if (model === 'gemini-3.6-flash') return apiError(404, 'NOT_FOUND');
    return reply(200, message(good));
  };
  const result = await summarize(fetch);
  assert.equal(result.headline, good.headline);
  assert.deepEqual(calls, [[MODEL, true], [MODEL, true], [MODEL, true], ['gemini-3.6-flash', false], ['gemini-3.5-flash-lite', false]]);
  const allBusy = await summarize(async () => apiError(503, 'UNAVAILABLE')).catch((e) => e);
  assert.match(allBusy.message, /바쁩/);
});

test('빈 글과 너무 긴 글은 보내지 않는다', async () => {
  let sent = 0;
  const fetch = async () => { sent++; return reply(200, message(good)); };
  await assert.rejects(summarize(fetch, '  \n'), /없습니다/);
  await assert.rejects(summarize(fetch, '가'.repeat(MAX_CHARS + 1)), /너무 길어/);
  assert.equal(sent, 0);
});

test('키 확인은 글을 보내지 않고, 다른 AI의 키는 Google로 보내지 않는다', async () => {
  const calls = [];
  await checkKey(KEY, async (url, o) => {
    calls.push([o.method, String(url), o.body]);
    return reply(200, { name: `models/${MODEL}` });
  });
  assert.deepEqual(calls, [['GET', `${HOST}/models/${MODEL}`, undefined]]);
  const never = async () => { throw new Error('보내면 안 됨'); };
  await assert.rejects(checkKey('짧음', never), /모양/);
  await assert.rejects(checkKey('sk-ant-test-0123456789abcdef', never), /다른 AI/);
  await assert.rejects(checkKey(KEY, async () => apiError(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID')), /올바르지/);
});

test('API 키는 암호화해서 저장하고 지울 수 있다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wall-key-'));
  const file = path.join(dir, 'key');
  const flip = (b) => Buffer.from(b.map((x) => x ^ 0x5a));
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => flip(Buffer.from(s)), decryptString: (b) => flip(b).toString() };
  const keys = createKeyStore(file, safe);
  assert.equal(keys.has(), false);
  assert.throws(() => keys.get(), /먼저 넣어/);
  keys.set(KEY);
  assert.equal(keys.get(), KEY);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(KEY));
  keys.clear();
  assert.equal(keys.has(), false);
  assert.throws(() => createKeyStore(file, { ...safe, isEncryptionAvailable: () => false }).set(KEY), /안전하게/);
  assert.equal(keys.has(), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
