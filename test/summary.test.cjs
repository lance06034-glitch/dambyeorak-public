const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, MAX } = require('../electron/summary.cjs');

test('인사말은 건너뛰고 날짜와 할 일이 있는 문장을 고른다', () => {
  assert.equal(
    summarize('안녕하세요. 견적서는 26일 목요일 오후 6시까지 제출 부탁드립니다. 감사합니다.'),
    '견적서는 26일 목요일 오후 6시까지 제출',
  );
});

test('긴 글에서는 뒤에 나오는 마감 문장을 고른다', () => {
  const text = `안녕하세요 선생님. ${'이번 학기 교육과정 운영과 관련하여 여러 부서에서 협의한 내용을 정리하여 공유드립니다. '.repeat(8)}\n계획서는 27일 금요일 오후 5시까지 제출해 주시기 바랍니다.\n감사합니다.`;
  assert.equal(summarize(text), '계획서는 27일 금요일 오후 5시까지 제출');
});

test('짧은 머리글이 있으면 머리글을 쓴다', () => {
  assert.equal(summarize('신제품 회의\n1차 시안은 B안으로 결정\n포장 색상은 다음 회의에서 논의'), '신제품 회의');
  assert.equal(summarize('# 워크숍 안내\n\n본문입니다.'), '워크숍 안내');
});

test('메일은 제목 줄을 쓴다', () => {
  assert.equal(summarize('보낸 사람: 누군가\n날짜: 2026-11-24\n제목: 12월 교육 신청 안내\n안녕하세요.'), '12월 교육 신청 안내');
});

test('카톡을 복사한 글에서 이름과 시간을 뺀다', () => {
  assert.equal(
    summarize('--------------- 2026년 11월 24일 화요일 ---------------\n[홍길동] [오후 3:12] 네 확인했습니다\n[홍길동] [오후 3:13] 내일 회의는 10시로 변경되었습니다'),
    '내일 회의는 10시로 변경',
  );
});

test('아무리 길어도 한 줄로 줄이고 줄바꿈이 없다', () => {
  for (const text of ['가'.repeat(5000), '단어 '.repeat(2000), `${'긴 문장이 이어지고 '.repeat(50)}\n둘째 줄`]) {
    const s = summarize(text);
    assert.ok(Array.from(s).length <= MAX + 1, s);
    assert.ok(!/\n/.test(s));
  }
});

test('요약할 글자가 없어도 멈추지 않는다', () => {
  assert.equal(summarize(''), '내용 없음');
  assert.equal(summarize('----'), '----');
  assert.equal(summarize('안녕하세요'), '안녕하세요');
  assert.equal(summarize('😀😀'), '😀😀');
});
