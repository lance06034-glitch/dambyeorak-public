const MAX = 300;

// 찾은 낱말에 색을 입힌다. patterns는 electron/search.cjs가 만든 것
export default function Marked({ text, patterns }) {
  if (!patterns?.length) return text;
  const out = [];
  let at = 0;
  for (const m of text.matchAll(new RegExp(patterns.join('|'), 'giu'))) {
    if (out.length > MAX * 2) break;
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push(<mark key={m.index}>{m[0]}</mark>);
    at = m.index + m[0].length;
  }
  out.push(text.slice(at));
  return out;
}
