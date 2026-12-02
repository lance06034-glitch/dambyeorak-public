// 예산 장부의 '클립보드에서 넣기': 복사한 품의 글에서 날짜·사업명·예산 과목·내용·금액·메모를 찾아 한 줄로 만든다.
// 사용자가 준 실제 품의 5건(강사비 지급, 실습재료 구매, NEAT 수수료 납부, 위탁용역 수수료 지출, 순회지도비 지급)을 기준으로 맞췄다.
//  - 첫 문장 'X을(를) 다음과 같이 지급·구매·납부·지출하고자 합니다'의 X → 내용(앞의 '○○학년도', '…사업의 일환으로 진행한'은 뗀다)
//  - '지출 항목: AI역량강화사업> 교육운영비> …' → 예산 과목, 그 안의 '…사업' → 사업명
//  - '소요예산·금액·지급금액: 금1,750,000원(금백칠십오만원)' → 품의액
//  - '품명·내역·지출내역·구매방법' → 메모
//  - '관련: …(2026. 6. 5.)'의 날짜는 다른 문서 날짜라 쓰지 않고, 날짜는 오늘(표에서 복사한 '품의일자'가 있으면 그것)
// 못 찾은 칸은 비워 둔다.

const LABELS = {
  spent: ['지출액', '지출금액', '집행액', '집행금액', '결제금액'],
  amount: ['소요예산', '품의액', '품의금액', '견적금액', '계약금액', '지급금액', '합계금액', '총액', '합계', '금액'],
  subject: ['예산과목', '지출항목', '예산항목', '세부사업', '통계목', '과목'],
  project: ['사업명', '사업', '과제명', '목적사업'],
  title: ['건명', '제목'],
  detail: ['상세내역', '지출내역', '내역', '품명', '품목', '구입물품', '물품', '구매방법', '구입방법'],
  date: ['품의일자', '지출일자', '일자', '날짜'],
};
const KINDS = ['spent', 'amount', 'subject', 'project', 'title', 'detail', 'date']; // 겹치는 말은 앞쪽이 먼저(예: '지출금액'은 금액보다 지출)

const clean = (s) => String(s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const tidyValue = (s) => clean(s).replace(/\s*끝\.?$/, '').replace(/\.$/, '').trim();
const officialDate = (y, m, d) => `${y}. ${Number(m)}. ${Number(d)}.`;

export function moneyOf(text) {
  const m = String(text ?? '').replace(/\s/g, '').match(/(?:금|₩)?(-?\d{1,3}(?:,\d{3})+|-?\d+)(?:\.\d+)?원?/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function dateOf(text) {
  const m = String(text ?? '').match(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
  return m ? officialDate(m[1], m[2], m[3]) : null;
}

function kindOfLabel(label) {
  const l = String(label ?? '').replace(/[\s*:：]/g, '');
  if (!l) return null;
  for (const kind of KINDS) if (LABELS[kind].some((w) => l === w || l.endsWith(w))) return kind;
  return null;
}

// '전문교과활동-(목)AI역량강화사업-운영수당-…' / 'AI역량강화사업> 교육운영비> …' 에서 '…사업'
function projectInSubject(subject) {
  for (const part of String(subject).split(/\s*[>\-–]\s*/)) {
    const p = part.replace(/^\((?:목|세|단|정)\)\s*/, '').trim();
    if (/사업$/.test(p) && p.length <= 30) return p;
  }
  return null;
}

// 첫 문장에서 내용과 사업명
function fromSentence(lines) {
  const s = lines.find((l) => /다음과\s*같이/.test(l) && /(?:하고자|합니다)/.test(l));
  if (!s) return {};
  const body = clean(s).replace(/^\d+\.\s*/, '');
  // 담벼락 품의 양식: '○○ 운영을 위하여 다음과 같이 Y을(를) 품의합니다'
  let m = body.match(/다음과\s*같이\s*(.+?)\s*(?:을\(를\)|을|를)\s*품의/);
  if (m) {
    const p = body.match(/^(?:\d{4}학년도\s*)?(.+?)\s*(?:운영|추진|실시)?\s*을?를?\s*위하여/);
    return { item: m[1], project: p?.[1] };
  }
  // 'X을(를) 다음과 같이 지급·구매·납부·지출하고자 합니다'
  m = body.match(/^(.+?)\s*(?:을\(를\)|을|를)\s*다음과\s*같이/);
  if (!m) return {};
  let item = m[1].replace(/^\d{4}학년도\s*/, '').replace(/^\d{4}년\s+(?!\d{1,2}월)/, '');
  let project;
  const p = item.match(/^(.*?사업)(?:의\s*일환으로\s*(?:진행한|실시한|운영한|추진한)?)?\s+(.+)$/);
  if (p && p[1].length <= 30) { project = p[1]; item = p[2]; }
  // '… 결과 보고 및 순회지도비(9,10월)' → 돈을 쓰는 쪽만
  const parts = item.split(/\s+및\s+/);
  if (parts.length > 1 && /(?:비|료|수당|대금|사례금)(?:\([^)]*\))?$/.test(parts.at(-1))) item = parts.at(-1);
  return { item, project };
}

// today: 날짜를 못 찾았을 때 넣을 날('2026. 12. 1.' 꼴)
export function parseBudget(text, today = '') {
  const src = String(text ?? '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
  const lines = src.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  const got = {};
  const details = [];
  const take = (kind, raw) => {
    const v = tidyValue(raw);
    if (!v) return;
    if (kind === 'detail') { details.push(v.slice(0, 200)); return; }
    if (got[kind] != null) return;
    if (kind === 'amount' || kind === 'spent') { const n = moneyOf(v); if (n != null && n !== 0) got[kind] = n; return; }
    if (kind === 'date') { const d = dateOf(v); if (d) got.date = d; return; }
    got[kind] = v.replace(/^[-•·]\s*/, '').slice(0, 200);
  };

  // 1. 표에서 복사한 것(탭으로 나뉜 머리줄 + 값 줄)
  for (let i = 0; i < lines.length - 1; i++) {
    const head = lines[i].split('\t');
    if (head.length < 2) continue;
    const kinds = head.map(kindOfLabel);
    if (kinds.filter(Boolean).length < 2) continue;
    const values = lines[i + 1].split('\t');
    kinds.forEach((k, j) => { if (k) take(k, values[j]); });
    break;
  }

  // 2. '가. 이름: 값' 줄(이름 안의 빈칸은 무시: '품    명')
  for (const line of lines) {
    const m = line.match(/^\s*(?:[가-힣]\.|\d+\.|\d+\)|[-•·])?\s*([^:：\t]{1,12}?)\s*[:：]\s*(.+)$/);
    if (!m) continue;
    const k = kindOfLabel(m[1]);
    if (k) take(k, m[2]);
  }

  // 3. 첫 문장
  const sentence = fromSentence(lines);
  const out = {};
  if (got.date) out.date = got.date;
  out.project = got.project ?? (got.subject && projectInSubject(got.subject)) ?? (sentence.project ? tidyValue(sentence.project) : undefined);
  if (got.subject) out.subject = got.subject;
  out.item = got.title ?? (sentence.item ? tidyValue(sentence.item) : undefined) ?? details[0];
  if (got.amount != null) out.amount = got.amount;
  if (got.spent != null) out.spent = got.spent;
  const memo = details.filter((d) => d !== out.item);
  if (memo.length) out.memo = memo.join(' · ').slice(0, 300);

  // 4. 금액 이름표가 없으면 '원'이 붙은 가장 큰 금액, 내용이 없으면 첫 줄
  if (out.amount == null) {
    const all = [...src.matchAll(/(?:금|₩)?\s*(\d{1,3}(?:,\d{3})+|\d{4,})\s*원/g)].map((m) => Number(m[1].replace(/,/g, '')));
    if (all.length) out.amount = Math.max(...all);
  }
  if (out.item == null && lines.length && (out.amount != null || out.project != null)) {
    const first = clean(lines[0]).replace(/^(?:제목|건명)\s*[:：]?\s*/, '');
    if (first && !kindOfLabel(first.split(/[:：]/)[0]) && !/\d[\d,]*\s*원/.test(first)) out.item = first.slice(0, 80);
  }
  for (const k of Object.keys(out)) if (out[k] == null || out[k] === '') delete out[k];
  const found = Object.keys(out);
  if (out.date == null && today && found.length) out.date = today;
  return { ...out, found };
}

// 표의 열 이름으로 어느 칸에 넣을지 정한다. 넣은 것이 없으면 null.
const COLUMN = [
  ['date', /날짜|일자|일시/],
  ['subject', /과목|항목/],
  ['spent', /지출|집행|결제/],
  ['amount', /품의|소요|금액|예산액|견적/],
  ['project', /사업/],
  ['item', /내용|품명|품목|건명|물품/],
  ['memo', /메모|비고|내역/],
];
export function budgetRow(header, parsed) {
  const row = header.map(() => '');
  let filled = 0;
  header.forEach((name, c) => {
    const kind = COLUMN.find(([, re]) => re.test(String(name)))?.[0];
    if (!kind || parsed[kind] == null) return;
    const v = parsed[kind];
    row[c] = typeof v === 'number' ? v.toLocaleString('ko-KR') : String(v);
    if (kind !== 'date') filled++;
  });
  return filled ? row : null;
}
