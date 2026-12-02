// 쪽지와 받은 파일 잇기. 쪽지 글에 이름이 적힌 파일과, 쪽지를 저장할 즈음 받은 파일을 고른다.
const norm = (s) => String(s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
// 같은 이름을 또 받으면 붙는 '(1)', '_2'를 뗀다.
const plain = (name) => name.replace(/(?:\s*\(\d+\)|_\d+)(\.[^.]+)?$/, '$1');
const BEFORE = 3 * 3600 * 1000;
const AFTER = 30 * 60 * 1000;

function matchAttachments(text, savedAt, files) {
  const body = norm(text);
  const at = Date.parse(savedAt ?? '');
  const byName = [];
  const byTime = [];
  for (const f of files) {
    const full = norm(plain(f.name));
    const base = full.replace(/\.[^.]+$/, '');
    if (full.length >= 5 && (body.includes(full) || (base.length >= 6 && body.includes(base)))) byName.push(f);
  }
  if (Number.isFinite(at)) {
    for (const f of files) {
      const t = Date.parse(f.created ?? f.modified);
      if (!byName.includes(f) && t >= at - BEFORE && t <= at + AFTER) byTime.push({ f, gap: Math.abs(t - at) });
    }
  }
  return { byName: byName.slice(0, 10), byTime: byTime.sort((a, b) => a.gap - b.gap).slice(0, 5).map((x) => x.f) };
}

module.exports = { matchAttachments };
