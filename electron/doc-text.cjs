// 문서에서 글만 꺼낸다(발표 자료 만들기용). 외부 꾸러미 없이 읽는다.
// 한글(.hwp: OLE 복합 파일 + 압축된 본문 레코드, .hwpx: zip + XML), 워드(.docx), 파워포인트(.pptx), 엑셀(.xlsx),
// PDF(글자가 든 PDF: 압축 풀기 + 글꼴의 ToUnicode 표로 글자 되살리기), 글 파일(.txt·.md·.csv)
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { readZip, readXlsx } = require('./xlsx.cjs');

const MAX_BYTES = 40 * 1024 * 1024;
const SUPPORTED = ['.hwp', '.hwpx', '.docx', '.pptx', '.xlsx', '.pdf', '.txt', '.md', '.csv'];
const PAGE = '\f'; // 쪽(슬라이드) 나눔 표시

const unxml = (s) => String(s)
  .replace(/<[^>]+>/g, '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tidy = (text) => String(text)
  .replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0008\u000b\u000e-\u001f]/g, '')
  .replace(/[ \t 　]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

// ---------- 글 파일
function decodeText(buf) {
  let b = buf;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  if (b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString('utf16le');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('euc-kr').decode(b); }
}

// ---------- zip 속 XML 문서들
const byNumber = (re) => (a, b) => Number(re.exec(a)?.[1] ?? 0) - Number(re.exec(b)?.[1] ?? 0);
function hwpxText(buf) {
  const files = readZip(buf);
  const sections = [...files.keys()].filter((n) => /^Contents\/section\d+\.xml$/i.test(n)).sort(byNumber(/section(\d+)/i));
  if (!sections.length) throw new Error('한글(.hwpx) 본문을 찾지 못했습니다.');
  // <hp:t> 안의 글만 모으고, 탭·줄바꿈 부호는 <hp:t> 안팎 어디에 있어도 넣는다
  return sections.map((n) => {
    let out = '';
    let inText = false;
    for (const m of files.get(n).toString('utf8').matchAll(/<hp:t(?:\s[^>]*)?\/>|<hp:t(?:\s[^>]*)?>|<\/hp:t>|<hp:tab\b[^>]*\/>|<hp:lineBreak\b[^>]*\/>|<\/hp:p>|<[^>]+>|[^<]+/g)) {
      const tok = m[0];
      if (tok[0] !== '<') { if (inText) out += unxml(tok); } else if (tok.startsWith('<hp:tab')) out += '\t';
      else if (tok.startsWith('<hp:lineBreak')) out += '\n';
      else if (tok === '</hp:p>') out += '\n';
      else if (tok === '</hp:t>') inText = false;
      else if (/^<hp:t[\s>]/.test(tok) && !tok.endsWith('/>')) inText = true;
    }
    return out;
  }).join('\n');
}
function docxText(buf) {
  const xml = readZip(buf).get('word/document.xml');
  if (!xml) throw new Error('워드(.docx) 본문을 찾지 못했습니다.');
  let out = '';
  for (const m of xml.toString('utf8').matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<\/w:p>/g)) {
    if (m[1] !== undefined) out += unxml(m[1]);
    else out += m[0].startsWith('<w:tab') ? '\t' : '\n';
  }
  return out;
}
function pptxText(buf) {
  const files = readZip(buf);
  const slides = [...files.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n)).sort(byNumber(/slide(\d+)\.xml/i));
  if (!slides.length) throw new Error('파워포인트(.pptx) 슬라이드를 찾지 못했습니다.');
  return slides.map((n) => {
    let out = '';
    for (const m of files.get(n).toString('utf8').matchAll(/<a:t>([\s\S]*?)<\/a:t>|<\/a:p>|<a:br\/>/g)) out += m[1] === undefined ? '\n' : unxml(m[1]);
    return tidy(out);
  }).filter(Boolean).join(`\n${PAGE}\n`);
}
function xlsxText(buf) {
  return readXlsx(buf).map((sheet) => {
    const rows = new Map();
    for (const [at, v] of sheet.cells) {
      const m = /^([A-Z]+)(\d+)$/.exec(at);
      if (!m) continue;
      let c = 0;
      for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
      const r = Number(m[2]);
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push([c, String(v).replace(/\s*\n\s*/g, ' ')]);
    }
    const lines = [...rows].sort((a, b) => a[0] - b[0]).map(([, cells]) => cells.sort((a, b) => a[0] - b[0]).map(([, v]) => v).join(' · '));
    return `${sheet.name}\n${lines.join('\n')}`;
  }).join(`\n${PAGE}\n`);
}

// ---------- 한글 .hwp (HWP 5.0: OLE 복합 파일)
const END = 0xfffffffa;
function readCfb(buf) {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xe011cfd0 || buf.readUInt32LE(4) !== 0xe11ab1a1) throw new Error('한글(.hwp) 파일이 아니거나 너무 오래된 형식(한글 97 이전)입니다.');
  const sec = 1 << buf.readUInt16LE(30);
  const mini = 1 << buf.readUInt16LE(32);
  const dirStart = buf.readUInt32LE(48);
  const cutoff = buf.readUInt32LE(56);
  const miniFatStart = buf.readUInt32LE(60);
  let difat = buf.readUInt32LE(68);
  const numDifat = buf.readUInt32LE(72);
  const at = (n) => (n + 1) * sec;
  const fatSecs = [];
  for (let i = 0; i < 109; i++) { const v = buf.readUInt32LE(76 + i * 4); if (v < END) fatSecs.push(v); }
  for (let k = 0; k < numDifat && difat < END && at(difat) + sec <= buf.length; k++) {
    for (let i = 0; i < sec / 4 - 1; i++) { const v = buf.readUInt32LE(at(difat) + i * 4); if (v < END) fatSecs.push(v); }
    difat = buf.readUInt32LE(at(difat) + sec - 4);
  }
  const table = (secs) => { const t = []; for (const s of secs) { if (at(s) + sec > buf.length) break; for (let i = 0; i < sec / 4; i++) t.push(buf.readUInt32LE(at(s) + i * 4)); } return t; };
  const fat = table(fatSecs);
  const chain = (start, t) => { const out = []; const seen = new Set(); for (let s = start; s < END && !seen.has(s) && out.length < 500000; s = t[s] ?? END) { seen.add(s); out.push(s); } return out; };
  const big = (start) => Buffer.concat(chain(start, fat).filter((s) => at(s) + sec <= buf.length).map((s) => buf.subarray(at(s), at(s) + sec)));
  const dir = big(dirStart);
  const entries = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const len = dir.readUInt16LE(o + 64);
    entries.push({ name: dir.subarray(o, o + Math.max(0, Math.min(64, len) - 2)).toString('utf16le'), type: dir[o + 66], left: dir.readUInt32LE(o + 68), right: dir.readUInt32LE(o + 72), child: dir.readUInt32LE(o + 76), start: dir.readUInt32LE(o + 116), size: dir.readUInt32LE(o + 120) });
  }
  if (!entries.length) throw new Error('한글(.hwp) 파일 안을 읽지 못했습니다.');
  const miniStream = big(entries[0].start);
  const miniFat = table(chain(miniFatStart, fat));
  const read = (e) => (e.size < cutoff
    ? Buffer.concat(chain(e.start, miniFat).map((s) => miniStream.subarray(s * mini, s * mini + mini))).subarray(0, e.size)
    : big(e.start).subarray(0, e.size));
  const children = (e) => {
    const out = [];
    const walk = (i, depth) => { if (i >= entries.length || depth > 64) return; const x = entries[i]; walk(x.left, depth + 1); out.push(x); walk(x.right, depth + 1); };
    walk(e.child, 0);
    return out;
  };
  return { root: entries[0], read, children };
}
// 본문 레코드의 PARA_TEXT(꼬리표 67) 글: UTF-16LE, 0 ~ 31은 조판 부호(일부는 8글자 크기)
const ONE = new Set([0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31]);
function paraText(b) {
  let s = '';
  for (let i = 0; i + 1 < b.length;) {
    const c = b.readUInt16LE(i);
    if (c >= 32) { s += String.fromCharCode(c); i += 2; continue; }
    if (ONE.has(c)) { if (c === 10) s += '\n'; else if (c === 24) s += '-'; else if (c >= 30) s += ' '; i += 2; continue; }
    if (c === 9) s += '\t';
    i += 16;
  }
  return s;
}
function hwpText(buf) {
  const cfb = readCfb(buf);
  const top = cfb.children(cfb.root);
  const header = top.find((e) => e.name === 'FileHeader');
  if (!header) throw new Error('한글(.hwp) 파일이 아닙니다.');
  const h = cfb.read(header);
  if (!h.subarray(0, 17).toString('latin1').startsWith('HWP Document File')) throw new Error('한글(.hwp) 파일이 아닙니다.');
  const flags = h.readUInt32LE(36);
  if (flags & 2) throw new Error('암호가 걸린 한글 파일은 읽을 수 없습니다. 한글에서 암호를 푼 뒤 다시 골라 주세요.');
  if (flags & 4) throw new Error('배포용으로 저장된 한글 문서는 읽을 수 없습니다.');
  const body = top.find((e) => e.name === 'BodyText');
  if (!body) throw new Error('한글(.hwp) 본문을 찾지 못했습니다.');
  const sections = cfb.children(body).filter((e) => /^Section\d+$/.test(e.name)).sort((a, b) => Number(a.name.slice(7)) - Number(b.name.slice(7)));
  const parts = [];
  for (const s of sections) {
    let data = cfb.read(s);
    if (flags & 1) {
      try { data = zlib.inflateRawSync(data, { maxOutputLength: MAX_BYTES * 4 }); } catch { throw new Error('한글(.hwp) 본문 압축을 풀지 못했습니다.'); }
    }
    for (let o = 0; o + 4 <= data.length;) {
      const head = data.readUInt32LE(o);
      o += 4;
      let size = head >>> 20;
      if (size === 0xfff) { if (o + 4 > data.length) break; size = data.readUInt32LE(o); o += 4; }
      if ((head & 0x3ff) === 67) parts.push(paraText(data.subarray(o, o + size)));
      o += size;
    }
  }
  return parts.join('\n');
}

// ---------- PDF (글자가 든 PDF)
function inflate(data) {
  for (const fn of [() => zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }), () => zlib.inflateRawSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH })]) {
    try { return fn(); } catch { /* 다음 방법 */ }
  }
  return null;
}
function pdfObjects(buf) {
  const s = buf.toString('latin1');
  const objs = new Map(); // 번호 → { dict, data }
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf('endobj', start);
    if (end < 0) break;
    let body = s.slice(start, end);
    let data = null;
    const st = /\bstream\r?\n/.exec(body);
    if (st && body.lastIndexOf('>>', st.index) >= 0) {
      const dataStart = start + st.index + st[0].length;
      const stop = s.indexOf('endstream', dataStart);
      if (stop > 0) {
        let raw = buf.subarray(dataStart, stop);
        const lenM = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(body.slice(0, st.index)); // '/Length 17 0 R'(참조)은 쓰지 않는다
        if (lenM && Number(lenM[1]) <= raw.length) raw = raw.subarray(0, Number(lenM[1]));
        const dict = body.slice(0, st.index);
        data = /\/FlateDecode/.test(dict) ? inflate(raw) : /\/Filter/.test(dict) ? null : raw;
        body = dict;
        re.lastIndex = Math.max(re.lastIndex, s.indexOf('endobj', stop));
      }
    } else re.lastIndex = end;
    objs.set(Number(m[1]), { dict: body, data });
  }
  // 객체 묶음(/ObjStm) 속 객체
  for (const { dict, data } of [...objs.values()]) {
    if (!data || !/\/Type\s*\/ObjStm/.test(dict)) continue;
    const n = Number(/\/N\s+(\d+)/.exec(dict)?.[1] ?? 0);
    const first = Number(/\/First\s+(\d+)/.exec(dict)?.[1] ?? 0);
    const text = data.toString('latin1');
    const nums = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n && i * 2 + 1 < nums.length; i++) {
      const a = first + nums[i * 2 + 1];
      const b = i + 1 < n ? first + nums[(i + 1) * 2 + 1] : text.length;
      if (!objs.has(nums[i * 2])) objs.set(nums[i * 2], { dict: text.slice(a, b), data: null });
    }
  }
  return objs;
}
// << … >> 안에서 /Key 값(참조면 그 객체의 사전)을 꺼낸다
function dictValue(dict, key, objs) {
  const i = dict.search(new RegExp(`/${key}(?![A-Za-z])`));
  if (i < 0) return null;
  const rest = dict.slice(i + key.length + 1).trimStart();
  const ref = /^(\d+)\s+\d+\s+R/.exec(rest);
  if (ref) return { ref: Number(ref[1]), dict: objs.get(Number(ref[1]))?.dict ?? '' };
  if (rest.startsWith('<<')) {
    let depth = 0;
    for (let k = 0; k < rest.length - 1; k++) {
      if (rest[k] === '<' && rest[k + 1] === '<') { depth++; k++; } else if (rest[k] === '>' && rest[k + 1] === '>') { depth--; k++; if (depth === 0) return { dict: rest.slice(0, k + 1) }; }
    }
  }
  if (rest.startsWith('[')) return { array: rest.slice(1, rest.indexOf(']')) };
  return { raw: /^[^\s/<>[\]]+|^\/[^\s/<>[\]()]+/.exec(rest)?.[0] ?? '' };
}
const refsIn = (text) => [...String(text ?? '').matchAll(/(\d+)\s+\d+\s+R/g)].map((x) => Number(x[1]));
const namesToRefs = (dict) => { const out = new Map(); for (const x of String(dict ?? '').matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) out.set(x[1], Number(x[2])); return out; };
const hexBytes = (h) => { const t = h.replace(/[^0-9a-f]/gi, ''); return Buffer.from(t.length % 2 ? `${t}0` : t, 'hex'); };
const utf16be = (b) => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i)); return s; };

function parseCmap(text) {
  const map = new Map();
  let width = 1;
  const cs = /begincodespacerange([\s\S]*?)endcodespacerange/.exec(text);
  if (cs) { const h = /<([0-9a-f]+)>/i.exec(cs[1]); if (h) width = Math.max(1, Math.ceil(h[1].length / 2)); }
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const x of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]*)>/gi)) map.set(parseInt(x[1], 16), utf16be(hexBytes(x[2])));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const x of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
      const lo = parseInt(x[1], 16);
      const hi = Math.min(parseInt(x[2], 16), lo + 65535);
      if (x[3] !== undefined) {
        const base = hexBytes(x[3]);
        for (let c = lo; c <= hi; c++) { const b = Buffer.from(base); b.writeUInt16BE((b.readUInt16BE(b.length - 2) + (c - lo)) & 0xffff, b.length - 2); map.set(c, utf16be(b)); }
      } else {
        [...x[4].matchAll(/<([0-9a-f]*)>/gi)].forEach((y, k) => { if (lo + k <= hi) map.set(lo + k, utf16be(hexBytes(y[1]))); });
      }
    }
  }
  return { map, width };
}

// ToUnicode 표가 없는 글꼴: PDF에 들어 있는 트루타입 글꼴의 cmap(글자 → 글리프)을 거꾸로 써서 글리프 → 글자
function trueTypeUnicode(font) {
  if (!font || font.length < 12) return null;
  const tables = font.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < tables && 12 + i * 16 + 16 <= font.length; i++) {
    if (font.toString('latin1', 12 + i * 16, 16 + i * 16) === 'cmap') cmap = font.readUInt32BE(20 + i * 16);
  }
  if (cmap < 0 || cmap + 4 > font.length) return null;
  const subs = [];
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const at = cmap + 4 + i * 8;
    if (at + 8 > font.length) break;
    subs.push({ platform: font.readUInt16BE(at), encoding: font.readUInt16BE(at + 2), offset: cmap + font.readUInt32BE(at + 4) });
  }
  const rank = (s) => (s.platform === 3 && s.encoding === 10 ? 0 : s.platform === 0 ? 1 : s.platform === 3 && s.encoding === 1 ? 2 : 9);
  const map = new Map();
  for (const s of subs.sort((a, b) => rank(a) - rank(b))) {
    if (rank(s) === 9 || s.offset + 4 > font.length) continue;
    const format = font.readUInt16BE(s.offset);
    const put = (gid, code) => { if (gid && !map.has(gid)) map.set(gid, String.fromCodePoint(code)); };
    if (format === 4) {
      const segs = font.readUInt16BE(s.offset + 6) / 2;
      const ends = s.offset + 14;
      const starts = ends + segs * 2 + 2;
      const deltas = starts + segs * 2;
      const ranges = deltas + segs * 2;
      if (ranges + segs * 2 > font.length) continue;
      for (let k = 0; k < segs; k++) {
        const end = font.readUInt16BE(ends + k * 2);
        const start = font.readUInt16BE(starts + k * 2);
        const delta = font.readInt16BE(deltas + k * 2);
        const ro = font.readUInt16BE(ranges + k * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let gid;
          if (ro === 0) gid = (c + delta) & 0xffff;
          else { const at = ranges + k * 2 + ro + (c - start) * 2; if (at + 2 > font.length) break; gid = font.readUInt16BE(at); if (gid) gid = (gid + delta) & 0xffff; }
          put(gid, c);
        }
      }
    } else if (format === 12) {
      const groups = font.readUInt32BE(s.offset + 12);
      for (let k = 0; k < groups && s.offset + 16 + k * 12 + 12 <= font.length; k++) {
        const at = s.offset + 16 + k * 12;
        const a = font.readUInt32BE(at);
        const b = Math.min(font.readUInt32BE(at + 4), a + 70000);
        const g = font.readUInt32BE(at + 8);
        for (let c = a; c <= b; c++) put(g + (c - a), c);
      }
    }
    if (map.size) break;
  }
  return map.size ? map : null;
}

// 내용 흐름(content stream)에서 글자 보이기 명령(Tj, TJ, ', ")을 따라 글을 모은다.
// 글자 폭은 모르므로 어림(한글·한자 1em, 그 밖 0.55em)으로 줄 안의 다음 글 위치를 셈해, 멀리 떨어진 글(표의 다른 칸 등) 사이에 빈칸을 넣는다.
const WIDE = /[ᄀ-ᇿ⺀-鿿가-힯豈-﫿＀-￯]/;
function runContent(text, fontOf, xobjOf, depth, out, stats = { ok: 0, lost: 0 }) {
  let font = null;
  let size = 10;
  let scale = 1;
  const stack = [];
  let lineX = 0;
  let ty = 0;
  let x = 0;
  let lastY = null;
  let endX = null;
  let leading = 0;
  let i = 0;
  const show = (bytes) => {
    const em = Math.abs(size * scale) || 10;
    if (lastY !== null && Math.abs(ty - lastY) > Math.max(1.5, em * 0.3)) { out.push('\n'); endX = null; } else if (endX !== null && x > endX + em * 0.3 && out.length && !/\s$/.test(out.at(-1))) out.push(' ');
    lastY = ty;
    const f = font ? fontOf(font) : null;
    let shown = '';
    if (f?.map) {
      for (let k = 0; k + f.width <= bytes.length; k += f.width) {
        const code = f.width === 2 ? bytes.readUInt16BE(k) : bytes[k];
        const ch = f.map.get(code);
        if (ch !== undefined) shown += ch;
      }
    } else if (!f?.twoByte) shown = bytes.toString('latin1');
    else stats.lost += bytes.length / 2; // 글자로 되살릴 수 없는 글꼴(ToUnicode도 내장 글꼴 cmap도 없음)
    stats.ok += shown.replace(/\s/g, '').length;
    out.push(shown);
    for (const ch of shown) x += em * (WIDE.test(ch) ? 1 : 0.55);
    endX = x;
  };
  const readString = () => {
    const bytes = [];
    let depthP = 1;
    i++;
    while (i < text.length && depthP > 0) {
      const c = text[i];
      if (c === '\\') {
        const n = text[i + 1];
        const map = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
        if (n in map) { bytes.push(map[n]); i += 2; } else if (/[0-7]/.test(n)) { const oct = /^[0-7]{1,3}/.exec(text.slice(i + 1, i + 4))[0]; bytes.push(parseInt(oct, 8) & 255); i += 1 + oct.length; } else if (n === '\r' || n === '\n') { i += 2; } else { i += 1; }
        continue;
      }
      if (c === '(') depthP++;
      if (c === ')') { depthP--; if (depthP === 0) { i++; break; } }
      bytes.push(c.charCodeAt(0) & 255);
      i++;
    }
    return Buffer.from(bytes);
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '(') { stack.push({ str: readString() }); continue; }
    if (c === '<' && text[i + 1] !== '<') { const e = text.indexOf('>', i); if (e < 0) break; stack.push({ str: hexBytes(text.slice(i + 1, e)) }); i = e + 1; continue; }
    if (c === '[') { stack.push({ open: true }); i++; continue; }
    if (c === ']') { const items = []; while (stack.length && !stack.at(-1).open) items.unshift(stack.pop()); stack.pop(); stack.push({ arr: items }); i++; continue; }
    if (c === '%') { const e = text.indexOf('\n', i); i = e < 0 ? text.length : e + 1; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '<' || c === '>') { i += 2; stack.length = 0; continue; } // 인라인 사전은 넘긴다
    const tok = /^(\/[^\s/<>[\]()%]*|[+-]?(?:\d+\.?\d*|\.\d+)|[^\s/<>[\]()%]+)/.exec(text.slice(i, i + 64))?.[0] ?? c;
    i += tok.length;
    if (tok[0] === '/') { stack.push({ name: tok.slice(1) }); continue; }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(tok)) { stack.push({ num: Number(tok) }); continue; }
    const nums = stack.filter((x) => 'num' in x).map((x) => x.num);
    switch (tok) {
      case 'BI': { const e = text.indexOf('EI', i); i = e < 0 ? text.length : e + 2; break; } // 그림 데이터 건너뛰기
      case 'Tf': font = stack.find((v) => v.name)?.name ?? font; size = nums[0] ?? size; break;
      case 'Td': case 'TD': lineX += (nums[0] ?? 0) * scale; ty += (nums[1] ?? 0) * scale; x = lineX; if (tok === 'TD') leading = -(nums[1] ?? 0); break;
      case 'TL': leading = nums[0] ?? leading; break;
      case 'Tm': if (nums.length >= 6) { scale = Math.hypot(nums[0], nums[1]) || 1; lineX = nums[4]; ty = nums[5]; x = lineX; } break;
      case 'T*': ty -= (leading || size * 1.2) * scale; x = lineX; break;
      case 'BT': lineX = 0; ty = 0; x = 0; scale = 1; break;
      case 'Tj': { const sx = stack.find((v) => v.str); if (sx) show(sx.str); break; }
      case "'": case '"': { ty -= (leading || size * 1.2) * scale; x = lineX; const sx = stack.findLast((v) => v.str); if (sx) show(sx.str); break; }
      case 'TJ': {
        const arr = stack.find((v) => v.arr)?.arr ?? [];
        for (const it of arr) {
          if (it.str) show(it.str);
          else if ('num' in it) { x -= (it.num / 1000) * Math.abs(size * scale); if (it.num < -250 && out.length && !/\s$/.test(out.at(-1))) { out.push(' '); endX = x; } }
        }
        break;
      }
      case 'Do': { const n = stack.find((x) => x.name)?.name; if (n && depth < 4) xobjOf(n, depth + 1); break; }
      default: break;
    }
    if (!/^[+-]?\d/.test(tok)) stack.length = 0;
  }
  out.push('\n');
}

function pdfText(buf) {
  if (!buf.subarray(0, 1024).toString('latin1').includes('%PDF')) throw new Error('PDF 파일이 아닙니다.');
  const objs = pdfObjects(buf);
  if ([...objs.values()].some((o) => /\/Encrypt\b/.test(o.dict)) || /\/Encrypt\s+\d+\s+\d+\s+R/.test(buf.subarray(Math.max(0, buf.length - 4096)).toString('latin1'))) throw new Error('보호(암호화)된 PDF라 글을 꺼낼 수 없습니다.');
  const cmaps = new Map();
  const fontCache = new Map();
  const fontInfo = (ref) => {
    if (fontCache.has(ref)) return fontCache.get(ref);
    const dict = objs.get(ref)?.dict ?? '';
    const tu = dictValue(dict, 'ToUnicode', objs);
    let info = { twoByte: /\/Type0\b/.test(dict) || /Identity-H/.test(dict) };
    if (tu?.ref !== undefined) {
      if (!cmaps.has(tu.ref)) { const data = objs.get(tu.ref)?.data; cmaps.set(tu.ref, data ? parseCmap(data.toString('latin1')) : null); }
      const cm = cmaps.get(tu.ref);
      if (cm) info = { ...info, map: cm.map, width: info.twoByte ? 2 : cm.width };
    }
    if (!info.map && info.twoByte) {
      // 글자 번호(CID) → 글리프(CIDToGIDMap, 보통 Identity) → 글꼴 cmap을 거꾸로
      const desc = objs.get(refsIn(dictValue(dict, 'DescendantFonts', objs)?.array ?? dictValue(dict, 'DescendantFonts', objs)?.dict ?? '')[0])?.dict ?? '';
      const fd = dictValue(desc, 'FontDescriptor', objs)?.dict ?? '';
      const ff = dictValue(fd, 'FontFile2', objs);
      const glyphs = ff?.ref !== undefined ? trueTypeUnicode(objs.get(ff.ref)?.data) : null;
      if (glyphs) {
        const toGid = dictValue(desc, 'CIDToGIDMap', objs);
        const table = toGid?.ref !== undefined ? objs.get(toGid.ref)?.data : null;
        const map = new Map();
        if (table) for (let cid = 0; cid * 2 + 1 < table.length; cid++) { const ch = glyphs.get(table.readUInt16BE(cid * 2)); if (ch) map.set(cid, ch); }
        else for (const [gid, ch] of glyphs) map.set(gid, ch);
        info = { ...info, map, width: 2 };
      }
    }
    fontCache.set(ref, info);
    return info;
  };
  const resourcesOf = (dict) => {
    let d = dict;
    for (let k = 0; k < 20 && d; k++) {
      const r = dictValue(d, 'Resources', objs);
      if (r) return r.dict ?? '';
      const parent = dictValue(d, 'Parent', objs);
      d = parent?.dict ?? null;
    }
    return '';
  };
  const runWith = (contentText, res, depth, out) => {
    const fonts = namesToRefs(dictValue(res, 'Font', objs)?.dict ?? '');
    const xobjs = namesToRefs(dictValue(res, 'XObject', objs)?.dict ?? '');
    runContent(contentText, (name) => (fonts.has(name) ? fontInfo(fonts.get(name)) : null), (name, d) => {
      const ref = xobjs.get(name);
      const o = ref !== undefined ? objs.get(ref) : null;
      if (o?.data && /\/Subtype\s*\/Form/.test(o.dict)) runWith(o.data.toString('latin1'), resourcesOf(o.dict) || res, d, out);
    }, depth, out, stats);
  };
  // 쪽 순서: /Pages 나무를 따라간다(없으면 객체 번호 순)
  const pages = [];
  const rootPages = [...objs.entries()].find(([, o]) => /\/Type\s*\/Pages\b/.test(o.dict) && !/\/Parent\b/.test(o.dict));
  const walk = (ref, depth) => {
    const o = objs.get(ref);
    if (!o || depth > 32) return;
    if (/\/Type\s*\/Page\b/.test(o.dict)) { pages.push(o.dict); return; }
    for (const kid of refsIn(dictValue(o.dict, 'Kids', objs)?.array ?? '')) walk(kid, depth + 1);
  };
  if (rootPages) walk(rootPages[0], 0);
  if (!pages.length) for (const o of objs.values()) if (/\/Type\s*\/Page\b/.test(o.dict)) pages.push(o.dict);
  const texts = [];
  const stats = { ok: 0, lost: 0 };
  for (const page of pages.slice(0, 300)) {
    const c = dictValue(page, 'Contents', objs);
    const refs = c?.ref !== undefined ? (objs.get(c.ref)?.data ? [c.ref] : refsIn(objs.get(c.ref)?.dict)) : refsIn(c?.array ?? '');
    const content = refs.map((r) => objs.get(r)?.data?.toString('latin1') ?? '').join('\n');
    const out = [];
    runWith(content, resourcesOf(page), 0, out);
    texts.push(out.join('').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n'));
  }
  // partial: 되살리지 못한 글자가 많다(AI로 정리하면 PDF를 그대로 보낸다)
  return { text: texts.join(`\n${PAGE}\n`), partial: stats.lost > 0 && stats.lost > stats.ok * 0.1, pages: pages.length };
}

// 파일 → { text, kind }
async function extractText(file) {
  const ext = path.extname(file).toLowerCase();
  if (!SUPPORTED.includes(ext)) throw new Error(`${ext || '이 형식'} 파일은 아직 읽을 수 없습니다. 한글·워드·파워포인트·엑셀·PDF·글 파일을 골라 주세요.`);
  const { size } = await fs.promises.stat(file);
  if (size > MAX_BYTES) throw new Error('파일이 너무 큽니다(40MB까지).');
  let buf;
  try {
    buf = await fs.promises.readFile(file);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') throw new Error('다른 프로그램이 파일을 쓰고 있습니다. 저장하고 닫은 뒤 다시 골라 주세요.');
    throw err;
  }
  const read = { '.hwp': hwpText, '.hwpx': hwpxText, '.docx': docxText, '.pptx': pptxText, '.xlsx': xlsxText, '.pdf': pdfText }[ext] ?? decodeText;
  const got = read(buf);
  const text = tidy(typeof got === 'string' ? got : got.text);
  return { text, kind: ext.slice(1), name: path.basename(file, path.extname(file)), partial: typeof got === 'object' && Boolean(got.partial), file, size: buf.length };
}

module.exports = { extractText, SUPPORTED, PAGE, hwpText, hwpxText, docxText, pptxText, pdfText, decodeText, readCfb, paraText, parseCmap, pdfObjects, runContent, dictValue };
