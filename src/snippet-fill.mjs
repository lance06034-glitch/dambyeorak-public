// 문구·양식의 빈칸. {장소} 같은 빈칸은 물어서 채우고, {오늘} 같은 날짜는 저절로 채운다.
// {장소=도서실}처럼 쓰면 '도서실'이 미리 채워진다.
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const TOKEN = /\{([^{}=\n]{1,20})(?:=([^{}\n]{0,60}))?\}/g;

// 공문 표기: 2026. 11. 29.(일)
export function officialDate(d) {
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.(${WEEK[d.getDay()]})`;
}

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekday = (d, target, nextWeek) => {
  const monday = addDays(d, -((d.getDay() + 6) % 7));
  return addDays(monday, (target + 6) % 7 + (nextWeek ? 7 : 0));
};

// 저절로 채우는 낱말
export function autoValues(now = new Date()) {
  const schoolYear = now.getMonth() + 1 >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    오늘: officialDate(now),
    내일: officialDate(addDays(now, 1)),
    모레: officialDate(addDays(now, 2)),
    '이번 주 금요일': officialDate(addDays(now, (5 - now.getDay() + 7) % 7)), // 다가오는 금요일(오늘이 금요일이면 오늘)
    '다음 주 월요일': officialDate(weekday(now, 1, true)),
    '다음 주 금요일': officialDate(weekday(now, 5, true)),
    이번달: `${now.getMonth() + 1}월`,
    학년도: `${schoolYear}학년도`,
  };
}

const clean = (s) => String(s ?? '').trim();

// 사용자가 채울 빈칸들 [{ name, value(기본값) }]. 같은 이름은 한 번만, 나온 차례대로
export function blanks(body, now = new Date()) {
  const auto = autoValues(now);
  const seen = new Map();
  for (const m of String(body ?? '').matchAll(TOKEN)) {
    const name = clean(m[1]);
    if (!name || Object.hasOwn(auto, name) || seen.has(name)) continue;
    seen.set(name, clean(m[2]));
  }
  return [...seen].map(([name, value]) => ({ name, value }));
}

// 빈칸을 채운 글. 채우지 않은 빈칸은 기본값, 그것도 없으면 빈칸 이름 그대로 둔다(나중에 고치기 쉽게).
export function fill(body, values = {}, now = new Date()) {
  const auto = autoValues(now);
  return String(body ?? '').replace(TOKEN, (whole, rawName, rawDefault) => {
    const name = clean(rawName);
    if (Object.hasOwn(auto, name)) return auto[name];
    const v = values[name];
    if (typeof v === 'string' && v.trim()) return v.replace(TOKEN, (w, n) => auto[clean(n)] ?? w); // 빈칸에 {내일}처럼 써도 채운다.
    return clean(rawDefault) || `{${name}}`;
  });
}

// 양식만 붙여 넣을 때(문구 숫자 키): 날짜 같은 말은 채우고, {이름=값}은 그 값, 나머지 빈칸은 비워 둔다.
// 내용은 붙여 넣은 뒤 공문에서 바로 쓴다.
export function formOnly(body, now = new Date()) {
  const auto = autoValues(now);
  return String(body ?? '').replace(TOKEN, (whole, rawName, rawDefault) => {
    const name = clean(rawName);
    if (Object.hasOwn(auto, name)) return auto[name];
    return clean(rawDefault);
  });
}

// 다른 프로그램에 붙여 넣을 글: 윈도우 줄바꿈(\r\n)으로 바꾸고, 빈 줄에는 보이지 않는 공백(NBSP)을 넣는다.
// 에듀파인 같은 웹 편집기는 완전히 빈 줄을 지우기도 해서, '붙임' 앞의 한 줄 띄움이 사라지지 않게 한다.
export function forPaste(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => (line.trim() === '' ? '\u00A0' : line))
    .join('\r\n');
}

// 붙여 넣을 글꼴(기본 굴림체). 글자만 붙이면 받는 곳(에듀파인·한글)이 제 글꼴을 써서 글씨체가 바뀌므로,
// 글꼴을 적은 HTML도 함께 클립보드에 넣는다. 'none'이면 글자만 넣는다(받는 곳 글꼴).
export const PASTE_FONTS = ['굴림체', '굴림', '바탕체', '돋움체', '맑은 고딕', '함초롬바탕', 'none'];
const FONT_FALLBACK = { 굴림체: 'GulimChe', 굴림: 'Gulim', 바탕체: 'BatangChe', 돋움체: 'DotumChe', '맑은 고딕': 'Malgun Gothic', 함초롬바탕: 'HCR Batang' };
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 한 줄씩 문단으로(사이 띄움 없이). 줄 앞 공백과 두 칸 이상 공백은 HTML에서 줄어들지 않게 &nbsp;로, 빈 줄도 &nbsp; 한 칸.
export function pasteHtml(text, font = '굴림체') {
  const family = FONT_FALLBACK[font] ? `'${font}', '${FONT_FALLBACK[font]}'` : `'${font}'`;
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((line) => {
    const html = escapeHtml(line.replace(/\u00A0/g, ' '))
      .replace(/^ +/, (m) => '&nbsp;'.repeat(m.length))
      .replace(/ {2,}/g, (m) => `${'&nbsp;'.repeat(m.length - 1)} `);
    return `<p style="margin:0">${html.trim() ? html : '&nbsp;'}</p>`;
  });
  return `<div style="font-family:${family}">${lines.join('')}</div>`;
}

export const AUTO_NAMES = Object.keys(autoValues());
