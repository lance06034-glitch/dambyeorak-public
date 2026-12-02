// 붙여넣은 쪽지에서 날짜·시간·장소를 찾아, 일정이나 할 일로 넣을 만한 것을 고른다.
// 인터넷이나 AI를 쓰지 않고 이 PC 안에서만 글자를 살핀다.
const WEEK = '일월화수목금토';
const DEADLINE = /까지|마감|기한|제출|회신|접수|신청\s*기간|완료/;
const MEETING = /일시|회의|연수|협의회|설명회|교육|행사|모임|총회|간담회|워크숍|위원회|평가회|발표|대회|설명|면담|상담/;
const RANGE = /~|∼|〜/;

// 2026. 11. 30.(월) / 11월 30일(월) / 11.30.(월) / 2026-11-30
const DATE = /(?<![\d.\-/])(?:(20\d{2})\s*(?:년|[.\-/])\s*)?(1[0-2]|0?[1-9])\s*(월|[.\-/])\s*(3[01]|[12]\d|0?[1-9])(?!\d)\s*(일|\.(?!\d))?(?:\s*\(\s*([월화수목금토일])(?:요일)?\s*\))?/g;
const RELATIVE = /(오늘|금일|내일|명일|모레)|(이번|다음)\s*주\s*([월화수목금토일])요일/g;
const TIME = /(?<![\d:.])(오전|오후|낮|저녁|밤|아침)?\s*([01]?\d|2[0-3])\s*(?::\s*([0-5]\d)|시(?!간|수|대|기)(?:\s*([0-5]?\d)\s*분|\s*(반))?)/g;
const LABEL = /(일시|일자|날짜|기한|기간|마감|일정|시간|장소|제출\s*기한|회신\s*기한|신청\s*기간|접수\s*기간)\s*[:：]/g;
const GENERIC = /^(제출|회신|마감|신청|접수|기한|기간|시간|일정|안내|참고|예정|실시|방법)$/;
const BULLET = /^\s*(?:(?:\d{1,2}|[가-하])[.)]\s*|[-–•·*○●□■◦▶▷▸►※>#]\s*)+/;

const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const real = (y, m, d) => {
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? t : null;
};

// 연도가 없으면 글을 적은 날에 가까운 앞날로 본다. 요일이 적혀 있으면 요일이 맞는 해를 고른다.
function pickYear(m, d, weekday, base) {
  const years = [base.getFullYear(), base.getFullYear() + 1, base.getFullYear() - 1];
  const dates = years.map((y) => real(y, m, d)).filter(Boolean);
  if (weekday) {
    const fit = dates.filter((t) => WEEK[t.getDay()] === weekday);
    if (fit.length > 0) return fit.sort((a, b) => Math.abs(a - base) - Math.abs(b - base))[0];
  }
  const near = dates.find((t) => t.getFullYear() === base.getFullYear());
  if (near && near >= new Date(base.getFullYear(), base.getMonth(), base.getDate() - 30)) return near;
  return dates.find((t) => t.getFullYear() === base.getFullYear() + 1) ?? near ?? null;
}

function datesIn(line, base, loose) {
  const out = [];
  for (const m of line.matchAll(DATE)) {
    const [text, y, mo, sep, d, end, weekday] = m;
    const after = line.slice(m.index + text.length, m.index + text.length + 8);
    // '3.5점' 같은 숫자와 헷갈리지 않게, 월·일 글자나 끝의 점, 요일, 연도, 뒤의 '까지·~·시간'이 있어야 날짜로 본다.
    if (sep !== '월' && !y && !end && !weekday && !/^\s*(까지|~|∼|부터|\d{1,2}\s*[:시]|오전|오후)/.test(after)) continue;
    if (sep === '-' && !y) continue;
    const date = y ? real(Number(y), Number(mo), Number(d)) : pickYear(Number(mo), Number(d), weekday, base);
    if (date) out.push({ index: m.index, length: text.length, date: key(date) });
  }
  if (loose) {
    for (const m of line.matchAll(RELATIVE)) {
      let date = new Date(base);
      if (m[1]) date.setDate(date.getDate() + ({ 오늘: 0, 금일: 0, 내일: 1, 명일: 1, 모레: 2 })[m[1]]);
      else {
        const want = WEEK.indexOf(m[3]);
        const monday = new Date(base);
        monday.setDate(base.getDate() - ((base.getDay() + 6) % 7));
        date = new Date(monday);
        date.setDate(monday.getDate() + ((want + 6) % 7) + (m[2] === '다음' ? 7 : 0));
      }
      out.push({ index: m.index, length: m[0].length, date: key(date) });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

function timesIn(line) {
  return [...line.matchAll(TIME)].map((m) => {
    const [text, part, h, min1, min2, half] = m;
    let hour = Number(h);
    if (['오후', '저녁', '밤'].includes(part) && hour < 12) hour += 12;
    else if (!part && hour >= 1 && hour <= 7) hour += 12; // 학교에서 '3시'는 보통 오후 3시다.
    if (part === '낮' && hour < 6) hour += 12;
    const minute = Number(min1 ?? min2 ?? (half ? 30 : 0));
    return { index: m.index, length: text.length, time: `${pad(hour % 24)}:${pad(minute)}` };
  });
}

// 날짜·시간·이름표·말머리를 지운 글
function tidy(line) {
  return line.replace(DATE, ' ').replace(TIME, ' ').replace(RELATIVE, ' ').replace(LABEL, ' ')
    .replace(/^(\s*[[【<〈(][^\]】>〉)]{1,20}[\]】>〉)]\s*)+/, '')
    .replace(/\(\s*[월화수목금토일]\s*\)|까지|부터|이내|중으로|[~∼〜,]/g, ' ')
    .replace(BULLET, '').replace(/\s+/g, ' ').trim()
    .replace(/\s*(안내|알림|협조|요청)(\s*\(.*\))?$/, '').trim();
}
const meaningful = (t) => /[가-힣]{2}/.test(t) && !GENERIC.test(t);
const cut40 = (t) => Array.from(t).slice(0, 40).join('');

// 쪽지의 제목: 뜻이 있는 첫 줄. 보낸 사람 같은 머리줄은 건너뛴다.
function subjectOf(lines) {
  for (const line of lines) {
    if (/^\s*(보낸|받는|발신|수신|보낸\s*시간|from|to)/i.test(line)) continue;
    const t = tidy(line);
    if (meaningful(t)) return cut40(t);
  }
  return null;
}

// text: 쪽지 글, baseKey: 글을 적은 날짜(YYYY-MM-DD)
export function findDates(text, baseKey) {
  const base = fromKey(baseKey);
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const subject = subjectOf(lines);
  const found = new Map();
  lines.forEach((line, i) => {
    const loose = DEADLINE.test(line) || TIME.test(line);
    TIME.lastIndex = 0;
    let dates = datesIn(line, base, loose);
    if (dates.length === 0) return;
    // '11. 30.(월) ~ 12. 4.(금)'은 끝나는 날만 본다.
    if (dates.length >= 2 && RANGE.test(line.slice(dates[0].index, dates[1].index))) dates = [dates.at(-1)];
    const times = timesIn(line);
    const next = lines[i + 1] ?? '';
    const nextTimes = /^\s*[-•·*]?\s*(시간|시각)\s*[:：]/.test(next) ? timesIn(next) : [];
    const near = lines.slice(Math.max(0, i - 3), i + 4).join('\n');
    const place = /장소\s*[:：]\s*([^\n]+)/.exec(near)?.[1].trim().replace(/\s+/g, ' ').slice(0, 30) || null;

    // 날짜와 시간, 이름표를 지운 나머지가 이 줄의 할 일이다. 너무 짧으면 쪽지 제목을 쓴다.
    let rest = line;
    for (const t of [...dates, ...times].sort((a, b) => b.index - a.index)) rest = `${rest.slice(0, t.index)} ${rest.slice(t.index + t.length)}`;
    rest = tidy(rest);
    const title = meaningful(rest) ? cut40(rest) : subject ?? (rest || '쪽지 일정');

    dates.forEach((d, n) => {
      if (d.date < baseKey) return; // 지난 날짜는 넣을 일이 없다.
      const own = dates.length === 1 ? times : times.filter((t) => t.index > d.index && (n + 1 >= dates.length || t.index < dates[n + 1].index));
      const time = (own[0] ?? (dates.length === 1 ? nextTimes[0] : null))?.time ?? null;
      const tail = line.slice(d.index, d.index + d.length + 20);
      const kind = DEADLINE.test(tail) || /(제출|회신|접수|신청)\s*(기한|기간)|마감/.test(line) ? 'deadline' : MEETING.test(line) || time ? 'meeting' : 'date';
      const k = `${d.date}|${time ?? ''}`;
      if (!found.has(k)) found.set(k, { key: k, date: d.date, time, kind, title, place: kind === 'meeting' ? place : null, line: line.trim().slice(0, 80) });
    });
  });
  return [...found.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(0, 8);
}
