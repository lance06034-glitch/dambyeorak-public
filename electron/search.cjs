// 글에서 낱말을 찾는 부분. 낱말 안의 띄어쓰기는 달라도 찾는다. ('학부모총회' = '학부모 총회')
const MAX_WORDS = 8;
const MAX_LENGTH = 60;
const BEFORE = 24;
const AFTER = 70;

const escape = (ch) => ch.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&');
const patternOf = (word) => Array.from(word).map(escape).join('[ \\t]*');

// 글자 하나(이모지 등)의 가운데를 자르지 않는다.
const isLow = (text, i) => i > 0 && i < text.length && text.charCodeAt(i) >= 0xdc00 && text.charCodeAt(i) <= 0xdfff;

// 찾을 낱말이 없으면 null
function createFinder(query) {
  const words = String(query ?? '')
    .normalize('NFC')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_WORDS)
    .map((w) => Array.from(w).slice(0, MAX_LENGTH).join(''));
  if (words.length === 0) return null;
  const patterns = [...new Set(words.map(patternOf))];
  const each = patterns.map((p) => new RegExp(p, 'iu'));
  const any = new RegExp(patterns.join('|'), 'iu');

  return {
    patterns,
    // 낱말이 모두 들어 있는지
    test(text) {
      const t = text.normalize('NFC');
      return each.every((re) => re.test(t));
    },
    // 처음 나오는 곳의 앞뒤. 없으면 빈 글자
    snippet(text) {
      const t = text.normalize('NFC');
      const hit = any.exec(t);
      if (!hit) return '';
      let from = Math.max(0, hit.index - BEFORE);
      let to = Math.min(t.length, hit.index + hit[0].length + AFTER);
      if (isLow(t, from)) from--;
      if (isLow(t, to)) to++;
      return `${from > 0 ? '…' : ''}${t.slice(from, to).replace(/\s+/g, ' ').trim()}${to < t.length ? '…' : ''}`;
    },
  };
}

module.exports = { createFinder };
