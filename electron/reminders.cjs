// 일정 알림: 언제 무엇을 알릴지 정한다. 화면에 띄우는 일은 main.cjs가 한다.
// 한 번 알린 것은 이 PC에 적어 두어, 앱을 껐다 켜도 다시 알리지 않는다.
const fs = require('node:fs');
const path = require('node:path');

const MIN = 60000;
const DAY = 24 * 60 * MIN;
const LEADS = [0, 10, 30, 60, 120, 1440]; // 몇 분 전에 알릴지
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const LATE = 10 * MIN; // 늦게 켜도 시작한 지 이만큼까지는 알린다.
const STAY = 60 * MIN; // 확인을 누르지 않은 알림을 담벼락 위쪽에 남겨 두는 시간
const KEEP = 40 * DAY;
// 담벼락이 꺼져 있거나 PC가 잠든 사이에 알릴 때가 지나 버린 일정(놓친 알림): 이만큼 지난 것까지 모아 알리고, 위쪽 알림 줄에는 이만큼 남긴다.
const MISS_BACK = 2 * DAY;
const MISS_STAY = 12 * 60 * MIN;
const SEEN_SAVE = 5 * MIN; // 마지막으로 살핀 때는 이만큼마다만 파일에 적는다(20초마다 쓰지 않게)

const DEFAULTS = { on: true, lead: 30, eveOn: true, eveAt: '16:00', morningOn: true, morningAt: '08:30', sound: true, changedAt: 0 };

function cleanOptions(saved) {
  const out = { ...DEFAULTS };
  if (!saved || typeof saved !== 'object') return out;
  for (const key of ['on', 'eveOn', 'morningOn', 'sound']) if (typeof saved[key] === 'boolean') out[key] = saved[key];
  for (const key of ['eveAt', 'morningAt']) if (TIME_RE.test(saved[key])) out[key] = saved[key];
  if (saved.lead === null || LEADS.includes(saved.lead)) out.lead = saved.lead;
  if (Number.isFinite(saved.changedAt)) out.changedAt = saved.changedAt;
  return out;
}

// 일정마다 따로 고른 알림. null이면 설정을 따른다.
const cleanRemind = (value) => (value === 'off' || LEADS.includes(value) ? value : null);

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const atTime = (date, time) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
};
const hasTime = (e) => TIME_RE.test(e.time ?? '');
const when = (iso) => Date.parse(iso ?? '') || 0;
const byTime = (a, b) => (a.time ?? '').localeCompare(b.time ?? '');

// 지금 알릴 것을 찾는다. state.fired에는 이미 알린 것이 들어 있다.
function findDue(events, options, state, nowDate) {
  const now = nowDate.getTime();
  const fired = Object.fromEntries(Object.entries(state.fired).filter(([, f]) => now - f.at < KEEP));
  const found = { timed: [], eve: [], morning: [], missed: [] };
  if (!options.on) return { found, fired };
  // 지난번에 살핀 때부터 지금 사이에 알릴 때가 된 일정은 놓친 것이다(처음 켰을 때는 없음).
  const since = Number.isFinite(state.seen) ? Math.max(state.seen, now - MISS_BACK) : now;

  for (const e of events) {
    if (!hasTime(e) || e.remind === 'off' || e.doneAt) continue;
    const lead = LEADS.includes(e.remind) ? e.remind : options.lead;
    if (lead === null) continue;
    const start = atTime(e.date, e.time);
    const key = `${e.id}|${e.date}T${e.time}`;
    const done = fired[key];
    if (now >= start + LATE) {
      // 늦게 켜서 이미 지나간 일정: 알릴 때가 꺼져 있던 사이였으면 '놓친 일정'으로 한 번 알린다.
      const due = start - lead * MIN;
      const changed = Math.max(when(e.createdAt), when(e.updatedAt), options.changedAt);
      if (!done && due > since && due <= now && changed < due) {
        found.missed.push(e);
        fired[key] = { lead, at: now, missed: true };
      }
      continue;
    }
    if (now < start - DAY - 60 * MIN) continue;
    let due = start - lead * MIN;
    if (done && (done.lead === lead || due <= done.at)) continue;
    // 알릴 때가 지난 뒤에 적거나 고친 일정은, 적자마자 알리지 않고 시작할 때 알린다.
    if (due < Math.max(when(e.createdAt), when(e.updatedAt), options.changedAt)) due = start;
    if (now < due) continue;
    found.timed.push(e);
    fired[key] = { lead, at: now };
  }
  found.timed.sort((a, b) => atTime(a.date, a.time) - atTime(b.date, b.time));
  found.missed.sort((a, b) => atTime(a.date, a.time) - atTime(b.date, b.time));

  const today = dayKey(nowDate);
  const tomorrow = dayKey(new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1));
  for (const [kind, date] of [['morning', today], ['eve', tomorrow]]) {
    const at = options[`${kind}At`];
    const key = `${kind}|${today}|${at}`;
    if (!options[`${kind}On`] || fired[key] || clock(nowDate) < at) continue;
    fired[key] = { at: now }; // 일정이 없어도 오늘 몫은 지난 것으로 둔다.
    if (atTime(today, at) < options.changedAt) continue; // 정한 시각이 지난 뒤에 켰으면 다음 날부터 알린다.
    found[kind] = events
      .filter((e) => e.date === date && e.remind !== 'off' && !e.doneAt && !found.timed.includes(e) && (kind === 'eve' || !hasTime(e) || atTime(e.date, e.time) > now))
      .sort(byTime);
  }
  return { found, fired };
}

function untilText(start, now) {
  const left = Math.ceil((start - now) / MIN);
  if (left <= -1) return `${-left}분 전에 시작`;
  if (left <= 0) return '지금 시작';
  if (left < 60) return `${left}분 뒤`;
  if (left > 180 && dayKey(new Date(start)) !== dayKey(new Date(now))) return '내일';
  return `${Math.floor(left / 60)}시간${left % 60 ? ` ${left % 60}분` : ''} 뒤`;
}

const cut = (text, max) => {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
};

// 윈도우 알림에는 글자 수 제한(제목 63, 내용 255)이 있어 네 줄까지만 쓴다.
function toMessage(found, nowDate) {
  const now = nowDate.getTime();
  const line = (e) => `${e.todo ? '☐ ' : ''}${e.time ? `${e.time} ` : ''}${e.title}`;
  const parts = [];
  if (found.timed.length > 0) parts.push({ head: untilText(atTime(found.timed[0].date, found.timed[0].time), now), lines: found.timed.map((e) => ({ text: line(e), lead: `${untilText(atTime(e.date, e.time), now)} · ` })) });
  if (found.morning.length > 0) parts.push({ head: `오늘 일정 ${found.morning.length}개`, lines: found.morning.map((e) => ({ text: line(e), lead: '오늘 · ' })) });
  if (found.eve.length > 0) parts.push({ head: `내일 일정 ${found.eve.length}개`, lines: found.eve.map((e) => ({ text: line(e), lead: '내일 · ' })) });
  const missed = found.missed ?? [];
  const again = found.again ?? [];
  if (again.length > 0) parts.push({ head: again.length === 1 ? '다시 알림' : `다시 알림 ${again.length}개`, lines: again.map((e) => ({ text: line(e), lead: '다시 · ' })) });
  if (missed.length > 0) parts.push({ head: `꺼져 있던 동안 지난 일정 ${missed.length}개`, lines: missed.map((e) => ({ text: line(e), lead: `놓침(${e.date === dayKey(nowDate) ? '오늘' : `${Number(e.date.slice(5, 7))}/${Number(e.date.slice(8))}`}) · ` })) });
  if (parts.length === 0) return null;
  const all = parts.flatMap((p) => p.lines);
  // 한 가지만 알릴 때는 제목이 설명하므로 줄마다 되풀이하지 않는다.
  const plain = parts.length === 1 && (found.timed.length === 0 || all.every((l) => l.lead === all[0].lead));
  const lines = all.slice(0, 4).map((l) => cut(`${plain ? '' : l.lead}${l.text}`, 48));
  if (all.length > 4) lines.push(`그 밖에 ${all.length - 4}개`);
  const first = found.timed[0] ?? again[0] ?? found.morning[0] ?? found.eve[0] ?? missed[0];
  return { title: plain ? `${found.timed.length > 0 ? '일정 알림 · ' : ''}${parts[0].head}` : '담벼락 일정 알림', body: lines.join('\n'), target: { date: first.date, id: all.length === 1 ? first.id : null } };
}

function createReminders(file) {
  let state = { fired: {}, open: [], seen: null, snoozed: [] };
  let savedSeen = null; // 파일에 적힌 '마지막으로 살핀 때'
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [key, f] of Object.entries(saved?.fired ?? {})) if (Number.isFinite(f?.at)) state.fired[key] = { at: f.at, ...(LEADS.includes(f.lead) ? { lead: f.lead } : {}) };
    if (Array.isArray(saved?.open)) state.open = saved.open.filter((o) => typeof o?.id === 'string' && typeof o.date === 'string' && TIME_RE.test(o.time)).map((o) => ({ id: o.id, date: o.date, time: o.time, ...(o.missed === true ? { missed: true } : {}), ...(o.again === true && Number.isFinite(o.at) ? { again: true, at: o.at } : {}) }));
    if (Number.isFinite(saved?.seen)) state.seen = savedSeen = saved.seen;
    if (Array.isArray(saved?.snoozed)) state.snoozed = saved.snoozed.filter((z) => typeof z?.id === 'string' && typeof z.date === 'string' && TIME_RE.test(z.time) && Number.isFinite(z.at)).map(({ id, date, time, at }) => ({ id, date, time, at }));
  } catch {
    // 처음이거나 파일이 깨졌으면 새로 시작한다.
  }

  function save(next) {
    // '마지막으로 살핀 때'만 바뀌었으면 5분에 한 번만 적는다.
    const same = JSON.stringify({ ...next, seen: 0 }) === JSON.stringify({ ...state, seen: 0 });
    if (same && (next.seen ?? 0) - (savedSeen ?? 0) < SEEN_SAVE) { state = next; return; }
    savedSeen = next.seen;
    state = next;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, ...state }, null, 2), 'utf8');
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      console.error('[reminders]', err); // 적지 못해도 켜져 있는 동안은 다시 알리지 않는다.
    }
  }

  // 놓친 일정은 시작한 뒤 12시간까지, 보통 알림은 1시간까지 위쪽 알림 줄에 남긴다.
  // 미뤘다가 다시 알린 것은 다시 알린 때부터 1시간까지.
  const alive = (o, now) => now < (o.again ? o.at : atTime(o.date, o.time)) + (o.missed ? MISS_STAY : STAY);

  return {
    // 지금 띄울 알림. 없으면 null
    check(events, options, nowDate = new Date()) {
      const now = nowDate.getTime();
      const { found, fired } = findDue(events, options, state, nowDate);
      // 미룬 알림 가운데 때가 된 것(그사이 지우거나 옮긴 일정은 버린다)
      found.again = state.snoozed.filter((z) => z.at <= now).map((z) => events.find((e) => e.id === z.id && e.date === z.date && e.time === z.time)).filter(Boolean);
      const snoozed = state.snoozed.filter((z) => z.at > now);
      const added = [...found.timed.map(({ id, date, time }) => ({ id, date, time })), ...found.again.map(({ id, date, time }) => ({ id, date, time, again: true, at: now })), ...found.missed.map(({ id, date, time }) => ({ id, date, time, missed: true }))];
      const open = [...state.open.filter((o) => alive(o, now) && !added.some((a) => a.id === o.id)), ...added];
      save({ fired, open, seen: now, snoozed });
      return toMessage(found, nowDate);
    },
    // 알림 미루기: 알림 줄에서 빼고 minutes분 뒤에 다시 알린다.
    snooze(id, date, time, minutes = 10, now = Date.now()) {
      const wait = Math.min(Math.max(Math.round(Number(minutes) || 10), 1), 240);
      if (typeof id !== 'string' || typeof date !== 'string' || !TIME_RE.test(time ?? '')) return;
      save({ ...state, open: state.open.filter((o) => o.id !== id), snoozed: [...state.snoozed.filter((z) => !(z.id === id && z.date === date)), { id, date, time, at: now + wait * MIN }] });
    },
    // 아직 확인을 누르지 않은 알림
    open: (now = Date.now()) => state.open.filter((o) => alive(o, now)),
    dismiss: (id) => save({ ...state, open: state.open.filter((o) => o.id !== id) }),
  };
}

module.exports = { createReminders, cleanOptions, cleanRemind, findDue, toMessage, LEADS, DEFAULTS };
