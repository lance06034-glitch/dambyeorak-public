// 보낸 사람 이름 고르기: 초성('ㅎㄱㄷ')이나 일부('홍길', '홍ㄱ')로 찾는다.
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const isCho = (c) => /^[ㄱ-ㅎ]$/.test(c);

export function initials(s) {
  return Array.from(String(s ?? '')).map((c) => {
    const code = c.charCodeAt(0) - 0xac00;
    return code >= 0 && code < 11172 ? CHO[Math.floor(code / 588)] : c;
  }).join('');
}

export function nameMatches(name, query) {
  const q = Array.from(String(query ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase());
  if (q.length === 0) return true;
  const n = Array.from(String(name ?? '').normalize('NFC').replace(/\s+/g, '').toLowerCase());
  for (let start = 0; start + q.length <= n.length; start++) {
    if (q.every((c, i) => c === n[start + i] || (isCho(c) && initials(n[start + i]) === c))) return true;
  }
  return false;
}

// 고를 만한 이름: 최근에 고른 사람 먼저, 그다음 명단. 같은 이름은 한 번만. 이름이 그 글자로 시작하는 것을 앞에 둔다.
export function suggestNames(query, recent = [], people = [], limit = 6) {
  const seen = new Set();
  const all = [];
  for (const p of [...recent, ...people]) {
    if (!p?.name || seen.has(p.name) || !nameMatches(p.name, query)) continue;
    seen.add(p.name);
    all.push(p);
  }
  const first = (p) => (nameMatches(Array.from(p.name).slice(0, Array.from(String(query ?? '').replace(/\s+/g, '')).length).join(''), query) ? 0 : 1);
  return all.map((p, i) => [first(p), i, p]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map((x) => x[2]);
}

// 직접 친 이름. 초성만 친 것은 이름으로 보지 않는다.
export function typedName(s) {
  const t = String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  return t && !/^[ㄱ-ㅎㅏ-ㅣ\s]+$/.test(t) ? Array.from(t).slice(0, 30).join('') : '';
}
