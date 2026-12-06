// 캘린더 파일(iCalendar, .ics) 만들기와 읽기.
// 만들기: 담벼락 일정을 구글 캘린더·아웃룩·휴대폰 캘린더에서 '가져오기'할 수 있는 파일로.
// 읽기: 구글 캘린더의 'iCal 형식 주소'에서 받은 일정을 날짜별로 펼친다(반복 일정 포함).
const CRLF = '\r\n';
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// ---- 만들기
const escText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// 한 줄은 75바이트까지. 넘으면 다음 줄 앞에 빈칸을 두고 잇는다(한글이 쪼개지지 않게 글자 단위로).
function fold(line) {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const parts = [];
  let cur = '';
  let len = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    const max = parts.length === 0 ? 75 : 74;
    if (len + n > max) {
      parts.push(cur);
      cur = ch;
      len = n;
    } else {
      cur += ch;
      len += n;
    }
  }
  parts.push(cur);
  return parts.join(`${CRLF} `);
}

const utcStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const localStamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const dateStamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

// events: 담벼락 일정 [{ id, date, time, title, todo, doneAt, remind }]
function buildIcs(events, { now = new Date(), name = '담벼락' } = {}) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dambyeorak//Dambyeorak//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escText(name)}`, 'X-WR-TIMEZONE:Asia/Seoul',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Seoul', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'TZNAME:KST', 'END:STANDARD', 'END:VTIMEZONE',
  ];
  for (const e of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date ?? '')) continue;
    const day = parseDay(e.date);
    const title = `${e.todo ? (e.doneAt ? '[끝냄] ' : '[할 일] ') : ''}${e.title ?? ''}`;
    lines.push('BEGIN:VEVENT', `UID:${e.id}@dambyeorak`, `DTSTAMP:${utcStamp(now)}`);
    // 여러 날 일정은 끝나는 날(until)까지, 반복 일정은 RRULE(이 날만 지운 것은 EXDATE)로
    const last = /^\d{4}-\d{2}-\d{2}$/.test(e.until ?? '') && e.until > e.date ? parseDay(e.until) : day;
    const timed = /^\d{2}:\d{2}$/.test(e.time ?? '');
    const [h, mi] = timed ? e.time.split(':').map(Number) : [0, 0];
    if (timed) {
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, mi);
      const end = new Date(last.getFullYear(), last.getMonth(), last.getDate(), h, mi + 60);
      lines.push(`DTSTART;TZID=Asia/Seoul:${localStamp(start)}`, `DTEND;TZID=Asia/Seoul:${localStamp(end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dateStamp(day)}`, `DTEND;VALUE=DATE:${dateStamp(new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1))}`);
    }
    const rule = { daily: 'FREQ=DAILY', weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', weekly: 'FREQ=WEEKLY', biweekly: 'FREQ=WEEKLY;INTERVAL=2', monthly: 'FREQ=MONTHLY', yearly: 'FREQ=YEARLY' }[e.repeat?.freq];
    if (rule) {
      let until = '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(e.repeat.until ?? '')) {
        const u = parseDay(e.repeat.until);
        until = timed ? `;UNTIL=${utcStamp(new Date(u.getFullYear(), u.getMonth(), u.getDate(), 23, 59, 59))}` : `;UNTIL=${dateStamp(u)}`;
      }
      lines.push(`RRULE:${rule}${until}`);
      const skips = (e.skip ?? []).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).map(parseDay);
      if (skips.length) lines.push(timed ? `EXDATE;TZID=Asia/Seoul:${skips.map((s) => localStamp(new Date(s.getFullYear(), s.getMonth(), s.getDate(), h, mi))).join(',')}` : `EXDATE;VALUE=DATE:${skips.map(dateStamp).join(',')}`);
    }
    lines.push(`SUMMARY:${escText(title)}`, `DESCRIPTION:${escText('담벼락에서 내보낸 일정')}`);
    if (e.time && Number.isInteger(e.remind) && e.remind >= 0) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escText(title)}`, `TRIGGER:-PT${e.remind}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join(CRLF) + CRLF;
}

// ---- 읽기
const unescText = (s) => String(s ?? '').replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));

// 'NAME;A=B;C="D:E":VALUE' → { name, params, value }
function parseLine(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (c === ':' && !quoted) {
      const [name, ...rest] = line.slice(0, i).split(';');
      const params = {};
      for (const p of rest) {
        const at = p.indexOf('=');
        if (at > 0) params[p.slice(0, at).toUpperCase()] = p.slice(at + 1).replace(/^"|"$/g, '');
      }
      return { name: name.toUpperCase(), params, value: line.slice(i + 1) };
    }
  }
  return null;
}

// 날짜·시각 값 → { date: Date(이 PC 시각), allDay }
function parseWhen(prop) {
  if (!prop) return null;
  const v = prop.value.trim();
  if (prop.params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(v);
    return m ? { date: new Date(+m[1], +m[2] - 1, +m[3]), allDay: true } : null;
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const date = m[7] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0))) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  return { date, allDay: false };
}

const DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const sameMoment = (a, b, allDay) => (allDay ? keyOf(a) === keyOf(b) : a.getTime() === b.getTime());
const withTime = (d, from) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), from.getHours(), from.getMinutes(), from.getSeconds());

// 반복 규칙(RRULE)으로 시작 시각들을 만든다. 자주 쓰는 매일·매주(요일)·매달(날짜·몇째 요일)·매년만 다룬다.
function expand(start, rule, until, limit = 3000) {
  const r = Object.fromEntries(String(rule).split(';').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k.toUpperCase(), v]));
  const freq = r.FREQ;
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = Number(r.COUNT) || Infinity;
  const ruleUntil = r.UNTIL ? parseWhen({ value: r.UNTIL, params: {} })?.date : null;
  const end = ruleUntil && ruleUntil < until ? ruleUntil : until;
  const byDay = (r.BYDAY ?? '').split(',').filter(Boolean).map((d) => { const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d); return m ? { n: m[1] ? Number(m[1]) : null, day: DAYS[m[2]] } : null; }).filter(Boolean);
  const byMonthDay = (r.BYMONTHDAY ?? '').split(',').filter(Boolean).map(Number).filter(Boolean);
  const out = [];
  // 더 만들지 말아야 하면 false
  const push = (d) => {
    if (d > end || out.length >= count) return false;
    if (d >= start) out.push(d);
    return out.length < count;
  };
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return [start];
  for (let step = 0, guard = 0; guard < limit; step++, guard++) {
    if (freq === 'DAILY') {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + step * interval, start.getHours(), start.getMinutes(), start.getSeconds());
      if (d > end || !push(d)) break;
    } else if (freq === 'WEEKLY') {
      const weekStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - start.getDay() + step * 7 * interval);
      if (weekStart > end) break;
      const days = byDay.length ? byDay.map((b) => b.day).sort((a, b) => a - b) : [start.getDay()];
      let go = true;
      for (const wd of days) {
        const d = withTime(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + wd), start);
        if (d >= start) go = push(d);
        if (!go) break;
      }
      if (!go) break;
    } else if (freq === 'MONTHLY') {
      const month = new Date(start.getFullYear(), start.getMonth() + step * interval, 1);
      if (month > end) break;
      let days = [];
      if (byMonthDay.length) days = byMonthDay.map((n) => (n > 0 ? n : new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() + n + 1));
      else if (byDay.length) {
        for (const b of byDay) {
          const all = [];
          for (let dd = 1; dd <= new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(); dd++) if (new Date(month.getFullYear(), month.getMonth(), dd).getDay() === b.day) all.push(dd);
          if (b.n == null) days.push(...all);
          else if (b.n > 0 && all[b.n - 1]) days.push(all[b.n - 1]);
          else if (b.n < 0 && all[all.length + b.n]) days.push(all[all.length + b.n]);
        }
      } else days = [start.getDate()];
      let go = true;
      for (const dd of [...new Set(days)].sort((a, b) => a - b)) {
        if (dd > new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) continue; // 31일이 없는 달은 건너뛴다
        const d = withTime(new Date(month.getFullYear(), month.getMonth(), dd), start);
        if (d >= start) go = push(d);
        if (!go) break;
      }
      if (!go) break;
    } else {
      const d = withTime(new Date(start.getFullYear() + step * interval, start.getMonth(), start.getDate()), start);
      if (d.getMonth() !== start.getMonth()) continue; // 2월 29일
      if (d > end || !push(d)) break;
    }
  }
  return out;
}

// .ics 글 → 날짜별 일정 [{ uid, date, time, endTime, title, location, allDay }] (from~to 사이만)
function parseIcs(text, { from, to } = {}) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  if (!lines.some((l) => l.trim().toUpperCase() === 'BEGIN:VCALENDAR')) throw new Error('캘린더 주소가 아닌 것 같습니다. iCal 형식(.ics) 주소인지 확인해 주세요.');
  const raw = [];
  let cur = null;
  let depth = 0;
  for (const line of lines) {
    const p = parseLine(line.trim());
    if (!p) continue;
    if (p.name === 'BEGIN' && p.value.toUpperCase() === 'VEVENT') { cur = { props: {}, exdates: [] }; depth = 0; continue; }
    if (!cur) continue;
    if (p.name === 'BEGIN') { depth += 1; continue; } // VALARM 같은 안쪽 묶음은 건너뛴다
    if (p.name === 'END') {
      if (depth > 0) { depth -= 1; continue; }
      if (p.value.toUpperCase() === 'VEVENT') { raw.push(cur); cur = null; }
      continue;
    }
    if (depth > 0) continue;
    if (p.name === 'EXDATE') for (const v of p.value.split(',')) cur.exdates.push(parseWhen({ value: v, params: p.params }));
    else if (!cur.props[p.name]) cur.props[p.name] = p;
  }

  const lo = from ?? new Date(1970, 0, 1);
  const hi = to ?? new Date(2100, 0, 1);
  const overrides = new Set(raw.filter((e) => e.props['RECURRENCE-ID']).map((e) => `${e.props.UID?.value}|${parseWhen(e.props['RECURRENCE-ID'])?.date.getTime()}`));
  const out = [];
  for (const e of raw) {
    if ((e.props.STATUS?.value ?? '').toUpperCase() === 'CANCELLED') continue;
    const start = parseWhen(e.props.DTSTART);
    if (!start) continue;
    const endWhen = parseWhen(e.props.DTEND);
    const uid = e.props.UID?.value ?? '';
    const title = unescText(e.props.SUMMARY?.value ?? '(제목 없음)').slice(0, 200);
    const location = unescText(e.props.LOCATION?.value ?? '').slice(0, 200);
    const lengthMs = endWhen ? endWhen.date - start.date : 0;
    const starts = e.props.RRULE && !e.props['RECURRENCE-ID'] ? expand(start.date, e.props.RRULE.value, hi) : [start.date];
    for (const s of starts) {
      if (e.props.RRULE && e.exdates.some((x) => x && sameMoment(x.date, s, start.allDay))) continue;
      if (e.props.RRULE && overrides.has(`${uid}|${s.getTime()}`)) continue;
      // 하루 종일 일정이 여러 날이면(방학 등) 날마다 보인다. 너무 길면 31일까지만.
      const days = start.allDay ? Math.min(31, Math.max(1, Math.round(lengthMs / 86400000) || 1)) : 1;
      for (let i = 0; i < days; i++) {
        const day = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i);
        if (day < new Date(lo.getFullYear(), lo.getMonth(), lo.getDate()) || day > hi) continue;
        out.push({
          uid,
          date: keyOf(day),
          time: start.allDay ? null : hm(s),
          endTime: !start.allDay && lengthMs > 0 ? hm(new Date(s.getTime() + lengthMs)) : null,
          title,
          location,
          allDay: start.allDay,
        });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.time ?? '').localeCompare(String(b.time ?? '')));
}

module.exports = { buildIcs, parseIcs, expand, fold, escText, unescText };
