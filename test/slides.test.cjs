const test = require('node:test');
const assert = require('node:assert/strict');
const { plainDeck, aiDeck, tidyDeck, deckHtml } = require('../electron/slides.cjs');

test('AI 없이: 글 하나에 한 장, 줄이 많으면 이어서 여러 장', () => {
  const long = ['체험학습 안내', ...Array.from({ length: 8 }, (_, i) => `- ${i + 1}번 줄`)].join('\n');
  const deck = plainDeck([{ date: '2026-11-29', title: '체험학습 안내', text: long }, { date: '2026-11-29', title: '회의 메모', text: '회의 메모\n1. 평가 계획\n2. 예산' }], '11월 정리');
  assert.equal(deck.title, '11월 정리');
  assert.deepEqual(deck.slides.map((s) => [s.heading, s.bullets.length]), [['체험학습 안내', 6], ['체험학습 안내 (이어서)', 2], ['회의 메모', 2]]);
  assert.deepEqual(deck.slides[2].bullets, ['평가 계획', '예산']); // 번호·글머리표는 뺀다
});

test('AI 답은 다듬고, 비면 멈춘다', () => {
  const deck = tidyDeck({ title: '', slides: [{ heading: '한눈에 보기', bullets: ['가', '', '나'] }, { heading: '', bullets: [] }] }, '기본 제목');
  assert.deepEqual(deck, { title: '기본 제목', subtitle: '', slides: [{ heading: '한눈에 보기', bullets: ['가', '나'] }] });
  assert.throws(() => tidyDeck({ slides: [] }, 'x'), /비어 있습니다/);
});

test('AI로 정리할 때 글을 note로 감싸 보내고 답을 받는다', async () => {
  let sent = null;
  const fetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body), key: init.headers['x-goog-api-key'] };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ title: '체험학습', subtitle: '', slides: [{ heading: '일정', bullets: ['12월 3일'] }] }) }] } }] }) };
  };
  const deck = await aiDeck({ apiKey: 'test-key-0123456789abcdef', notes: [{ date: '2026-11-29', title: '안내', text: '12월 3일 체험학습' }], title: '기본', fetch });
  assert.equal(deck.slides[0].heading, '일정');
  assert.match(sent.url, /generateContent$/);
  assert.equal(sent.body.store, false);
  assert.match(sent.body.contents[0].parts[0].text, /<note date="2026-11-29" title="안내">\n12월 3일 체험학습\n<\/note>/);
});

test('HTML은 글자를 그대로 보이게 바꿔 넣고, 표지와 쪽 수를 넣는다', () => {
  const html = deckHtml({ title: '<b>제목</b>', subtitle: '', slides: [{ heading: 'A & B', bullets: ['<script>x</script>'] }] }, { date: '2026. 11. 29.(일)' });
  assert.match(html, /&lt;b&gt;제목&lt;\/b&gt;/);
  assert.match(html, /A &amp; B/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.equal((html.match(/<section class="slide/g) || []).length, 2);
});
