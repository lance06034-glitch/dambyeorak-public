// AI 없이 글에서 가장 중요해 보이는 한 줄을 골라 짧게 줄인다.
// 2단계에서 AI 요약이 생기면 그 값이 먼저 쓰이고, 이 함수는 AI를 못 쓸 때만 쓴다.
const MAX = 30;

const GREETING = /^(안녕(하세요|하십니까|히)|수고(가|많|하)|감사(합니다|드립니다)|고맙습니다|좋은 (아침|하루|오후|저녁)|잘 부탁|넵|네[,.!\s]|네$|확인했습니다)/;
const MAIL_HEADER = /^(보낸\s?(사람|날짜)|받는\s?사람|참조|날짜|from|to|cc|sent|date)\s*:/i;
const SUBJECT = /^(제목|subject)\s*:\s*/i;
const DATE_DIVIDER = /^[-=\s]*\d{4}년\s*\d{1,2}월\s*\d{1,2}일(\s*[월화수목금토일]요일)?[-=\s]*$/;
const KEYWORDS = /마감|제출|회의|미팅|발표|변경|신청|공지|안내|확정|결정|예정|참석|요청|일정|취소|연기|계약|견적|납품|입금|결제|예약|면접|교육|행사|접수|모집|보고/g;
const WHEN = /\d{1,2}월\s?\d{1,2}일|\d{1,2}일|\d{1,2}[/.]\d{1,2}|\d{1,2}시|\d{1,2}:\d{2}|오늘|내일|모레|다음\s?주|이번\s?주|[월화수목금토일]요일/;
const DEADLINE = /까지|마감|기한/;

const ENDINGS = [
  [/(해|하여)?\s*주시(기|길)\s*바랍니다$/, ''],
  [/\s*(부탁\s?드립니다|부탁\s?드려요|부탁합니다|바랍니다|바라겠습니다)$/, ''],
  [/(해|하여)\s*주세요$/, ''],
  [/할\s*예정입니다$/, ' 예정'],
  [/(되었|됐)습니다$/, ''],
  [/(하였|했)습니다$/, ''],
  [/합니다$/, ''],
  [/입니다$/, ''],
];

function cleanLine(line) {
  return line
    .replace(/^﻿/, '')
    .replace(/^\[[^\]]{1,30}\]\s*\[(오전|오후)?\s*\d{1,2}:\d{2}\]\s*/, '') // 카톡 복사
    .replace(/^\d{4}년 \d{1,2}월 \d{1,2}일 (오전|오후) \d{1,2}:\d{2},\s*[^:]{1,30}:\s*/, '') // 카톡 내보내기
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*_`]{2,}|`/g, '')
    .replace(/^[\s#>*\-–—•·▶▷■□●○◆◇※☞✔✅📌📢]+/u, '')
    .replace(/^\(?\d{1,2}[.)]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(sentence, max = MAX) {
  let s = sentence.replace(/[\s.!?~,:;。]+$/g, '');
  for (const [pattern, to] of ENDINGS) {
    const next = s.replace(pattern, to).trim();
    if (next !== s) {
      // 어미를 떼고 너무 짧아지면 원래 문장을 쓴다.
      if (Array.from(next).length >= 4) s = next;
      break;
    }
  }
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  const cut = chars.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.·(\[]+$/, '')}…`;
}

function summarize(text) {
  const candidates = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = cleanLine(raw);
    if (!line || !/[\p{L}\p{N}]/u.test(line) || DATE_DIVIDER.test(line) || MAIL_HEADER.test(line)) continue;
    const subject = SUBJECT.test(line);
    const sentences = line.replace(SUBJECT, '').split(/(?<=[.!?。])\s+/);
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s || GREETING.test(s)) continue;
      candidates.push({ s, subject, whole: sentences.length === 1 });
    }
  }
  if (candidates.length === 0) {
    const first = String(text ?? '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).find(Boolean);
    return first ? shorten(first) : '내용 없음';
  }
  let best = null;
  candidates.slice(0, 60).forEach((c, i) => {
    const length = Array.from(c.s).length;
    let score = -Math.min(i, 8) * 0.25;
    if (c.subject) score += 10;
    if (i === 0 && c.whole && length >= 3 && length <= 30 && !/(다|요|죠|까)[.!?]?$/.test(c.s)) score += 5;
    score += Math.min((c.s.match(KEYWORDS) || []).length, 3) * 1.5;
    if (WHEN.test(c.s)) score += DEADLINE.test(c.s) ? 4.5 : 2;
    if (!shorten(c.s).endsWith('…')) score += 1; // 잘리지 않고 한 줄에 들어가는 문장
    if (length < 3) score -= 4;
    if (!best || score > best.score) best = { score, s: c.s };
  });
  return shorten(best.s);
}

module.exports = { summarize, shorten, MAX };
