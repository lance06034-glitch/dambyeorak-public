// 다른 캘린더(구글 캘린더 등) 읽어 오기. 'iCal 형식의 비공개 주소'를 받아 일정을 읽고 담벼락 달력에 함께 보여 준다(읽기만).
// 주소는 아는 사람 누구나 일정을 볼 수 있는 비밀이라, API 키처럼 이 PC의 윈도우 계정으로 암호화해 둔다(기록 폴더에 넣지 않는다).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseIcs } = require('./ics.cjs');

const COLORS = ['#3a7bd5', '#2e9d6a', '#c7663a', '#8a5cc2', '#c2486f', '#4f8f8f'];
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_CALENDARS = 10;
const MAX_REDIRECTS = 5;
const REFRESH_MS = 30 * 60000;
const PAST_DAYS = 62;
const FUTURE_DAYS = 400;

// webcal:// 은 https:// 로. https만 받는다(이 PC 안의 주소만 http 허용).
function normalizeUrl(input) {
  let t = String(input ?? '').trim();
  if (/^webcals?:\/\//i.test(t)) t = t.replace(/^webcals?:\/\//i, 'https://');
  let url;
  try {
    url = new URL(t);
  } catch {
    throw new Error('주소가 올바르지 않습니다. 구글 캘린더의 ‘iCal 형식의 비공개 주소’를 통째로 복사해 넣어 주세요.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (local && url.protocol === 'http:'))) throw new Error('https로 시작하는 캘린더 주소만 넣을 수 있습니다.');
  if (url.username || url.password) throw new Error('주소에 아이디·비밀번호가 들어 있으면 넣을 수 없습니다.');
  return url.href;
}

// 넘겨진 주소도 처음 주소와 같은 규칙(https, 이 PC 안이면 http, 아이디·비밀번호 없음)을 지켜야 따라간다.
function isAllowedUrl(href) {
  try {
    const url = new URL(href);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return (url.protocol === 'https:' || (local && url.protocol === 'http:')) && !url.username && !url.password;
  } catch {
    return false;
  }
}

// 화면에 보일 때는 주소를 다 보이지 않는다.
const maskUrl = (href) => {
  try {
    const u = new URL(href);
    return `${u.host}/…${u.pathname.slice(-12)}`;
  } catch {
    return '…';
  }
};

function createCalendars({ file, cacheFile, safeStorage, fetch = globalThis.fetch, now = () => new Date(), onChange = () => {} }) {
  let items = [];
  const cache = new Map(); // id → { at, error, events }
  let timer = null;
  let refreshing = null;

  function loadItems() {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      items = (Array.isArray(data?.items) ? data.items : []).filter((i) => i && typeof i.id === 'string' && typeof i.secret === 'string');
    } catch {
      items = [];
    }
    try {
      const data = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      for (const [id, v] of Object.entries(data ?? {})) if (Array.isArray(v?.events)) cache.set(id, { at: v.at ?? null, error: null, events: v.events });
    } catch {
      // 처음이거나 깨졌으면 새로 읽는다.
    }
  }

  const writeJson = (target, value) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(`${target}.tmp`, JSON.stringify(value), 'utf8');
    fs.renameSync(`${target}.tmp`, target);
  };
  const saveItems = () => writeJson(file, { version: 1, items });
  const saveCache = () => writeJson(cacheFile, Object.fromEntries([...cache].map(([id, v]) => [id, { at: v.at, events: v.events }])));

  const encrypt = (url) => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('이 PC에서는 캘린더 주소를 안전하게 저장할 수 없습니다.');
    return safeStorage.encryptString(url).toString('base64');
  };
  const decrypt = (item) => safeStorage.decryptString(Buffer.from(item.secret, 'base64'));

  function window() {
    const d = now();
    return { from: new Date(d.getFullYear(), d.getMonth(), d.getDate() - PAST_DAYS), to: new Date(d.getFullYear(), d.getMonth(), d.getDate() + FUTURE_DAYS) };
  }

  // 다른 주소로 넘겨질 때는 한 번씩 직접 따라가며, 넘겨진 주소도 https(이 PC 안이면 http)인지 보고 나서 연결한다.
  async function fetchFollowing(url, signal) {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(current, { redirect: 'manual', signal, headers: { accept: 'text/calendar, text/plain, */*' } });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!location) return res;
      res.body?.cancel?.().catch(() => {});
      let next;
      try {
        next = new URL(location, current).href;
      } catch {
        throw new Error('캘린더 서버가 이상한 주소로 넘겨 멈췄습니다.');
      }
      if (!isAllowedUrl(next)) throw new Error('캘린더 서버가 https가 아닌 주소로 넘겨 멈췄습니다.');
      current = next;
    }
    throw new Error('캘린더 서버가 다른 주소로 너무 여러 번 넘겨 멈췄습니다.');
  }

  // 8MB를 넘으면 다 받기 전에 끊는다.
  async function readLimited(res) {
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_BYTES) throw new Error('캘린더가 너무 큽니다.');
    if (!res.body?.getReader) {
      const text = await res.text();
      if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('캘린더가 너무 큽니다.');
      return text;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        reader.cancel().catch(() => {});
        throw new Error('캘린더가 너무 큽니다.');
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
  }

  async function download(url) {
    const signal = AbortSignal.timeout(20000);
    let res;
    try {
      res = await fetchFollowing(url, signal);
    } catch (err) {
      if (err?.message?.startsWith('캘린더 서버가')) throw err;
      throw new Error(err?.name === 'TimeoutError' ? '캘린더가 늦게 응답해 멈췄습니다. 잠시 뒤 다시 해 주세요.' : '캘린더에 연결하지 못했습니다. 인터넷 연결이나 주소를 확인해 주세요.');
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) throw new Error('캘린더를 열 수 없습니다. 주소가 바뀌었거나 비공개 주소가 아닌지 확인해 주세요.');
    if (!res.ok) throw new Error(`캘린더 서버가 거절했습니다 (${res.status}).`);
    let text;
    try {
      text = await readLimited(res);
    } catch (err) {
      if (err?.message === '캘린더가 너무 큽니다.') throw err;
      throw new Error(err?.name === 'TimeoutError' ? '캘린더가 늦게 응답해 멈췄습니다. 잠시 뒤 다시 해 주세요.' : '캘린더를 받는 중에 연결이 끊겼습니다.');
    }
    return parseIcs(text, window());
  }

  async function refreshOne(item) {
    try {
      const events = await download(decrypt(item));
      cache.set(item.id, { at: now().toISOString(), error: null, events });
    } catch (err) {
      const old = cache.get(item.id);
      cache.set(item.id, { at: old?.at ?? null, error: err.message || '읽지 못했습니다.', events: old?.events ?? [] }); // 못 읽으면 지난번 것을 그대로 보인다.
    }
  }

  // 켜 둔 캘린더를 모두 다시 읽는다. 겹쳐 부르면 하나로 합친다.
  function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      for (const item of items.filter((i) => i.on !== false)) await refreshOne(item);
      saveCache();
      onChange();
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  function list() {
    return items.map((i) => {
      const c = cache.get(i.id);
      let where = '…';
      try {
        where = maskUrl(decrypt(i));
      } catch {
        where = '주소를 읽을 수 없음';
      }
      return { id: i.id, name: i.name, color: i.color, on: i.on !== false, where, at: c?.at ?? null, error: c?.error ?? null, count: c?.events.length ?? 0 };
    });
  }

  async function add({ name, url }) {
    if (items.length >= MAX_CALENDARS) throw new Error(`캘린더는 ${MAX_CALENDARS}개까지 넣을 수 있습니다.`);
    const href = normalizeUrl(url);
    if (items.some((i) => { try { return decrypt(i) === href; } catch { return false; } })) throw new Error('이미 넣은 캘린더입니다.');
    const events = await download(href); // 넣기 전에 한 번 읽어 맞는 주소인지 본다.
    const item = { id: crypto.randomUUID(), name: Array.from(String(name ?? '').trim()).slice(0, 30).join('') || '다른 캘린더', color: COLORS[items.length % COLORS.length], on: true, secret: encrypt(href), addedAt: now().toISOString() };
    items.push(item);
    cache.set(item.id, { at: now().toISOString(), error: null, events });
    saveItems();
    saveCache();
    onChange();
    return list().find((i) => i.id === item.id);
  }

  // 지운 것은 되돌릴 수 있게 암호화된 채로 돌려준다.
  function remove(id) {
    const at = items.findIndex((i) => i.id === id);
    if (at < 0) throw new Error('캘린더를 찾을 수 없습니다.');
    const [item] = items.splice(at, 1);
    const old = cache.get(id);
    cache.delete(id);
    saveItems();
    saveCache();
    onChange();
    return { item, index: at, events: old?.events ?? [], at: old?.at ?? null };
  }

  function restore(token) {
    if (!token?.item?.id || typeof token.item.secret !== 'string') throw new Error('되돌릴 캘린더가 없습니다.');
    if (items.some((i) => i.id === token.item.id)) return list();
    items.splice(Math.min(token.index ?? items.length, items.length), 0, token.item);
    cache.set(token.item.id, { at: token.at ?? null, error: null, events: Array.isArray(token.events) ? token.events : [] });
    saveItems();
    saveCache();
    onChange();
    return list();
  }

  function setOn(id, on) {
    const item = items.find((i) => i.id === id);
    if (!item) throw new Error('캘린더를 찾을 수 없습니다.');
    item.on = Boolean(on);
    saveItems();
    onChange();
    if (item.on && !cache.get(id)?.at) refresh();
    return list();
  }

  // 달력에 보일 일정: 켜 둔 캘린더만, 캘린더 이름과 색을 붙여서
  function events() {
    const out = [];
    for (const item of items) {
      if (item.on === false) continue;
      for (const e of cache.get(item.id)?.events ?? []) out.push({ ...e, id: `${item.id}:${e.uid}:${e.date}:${e.time ?? ''}`, calendar: item.name, color: item.color });
    }
    return out;
  }

  function start() {
    loadItems();
    if (items.length) refresh();
    timer = setInterval(() => { if (items.length) refresh(); }, REFRESH_MS);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { start, stop, list, add, remove, restore, setOn, refresh, events, load: loadItems };
}

module.exports = { createCalendars, normalizeUrl, maskUrl, isAllowedUrl, MAX_BYTES };
