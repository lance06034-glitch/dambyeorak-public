// 엑셀(.xlsx) 파일을 쓰고 읽는다. 외부 꾸러미 없이 zip(노드 zlib)과 XML 글자만 다룬다(메모리를 아끼려고).
// 쓰기: 시트·열 너비·줄 높이·칸 모양(글꼴·색·채우기·테두리·줄바꿈)·셀 합치기·인쇄(가로, 한 쪽에 맞춤)
// 읽기: 시트 이름과 칸 글자(공유 문자열·직접 쓴 글자·숫자) — 엑셀·한셀에서 고쳐 저장한 파일도 읽는다.
const zlib = require('node:zlib');

const MAX_ENTRIES = 3000;
const MAX_ENTRY_BYTES = 40 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;

// ---------- zip
function dosStamp(d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

function writeZip(files, now = new Date()) {
  const { time, date } = dosStamp(now);
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
    const crc = zlib.crc32(raw) >>> 0;
    const body = zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // 파일 이름이 UTF-8
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += local.length + name.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, dir, end]);
}

const bad = () => new Error('엑셀 파일(.xlsx)이 아니거나 망가진 파일입니다.');

function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw bad();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw bad();
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES || at >= buf.length) throw bad();
  const out = new Map();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw bad();
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 24);
    const compSize = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const localAt = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (size === 0xffffffff || compSize === 0xffffffff) throw bad(); // zip64는 다루지 않는다
    if (size > MAX_ENTRY_BYTES || (total += size) > MAX_TOTAL_BYTES) throw new Error('엑셀 파일이 너무 큽니다.');
    if (localAt + 30 > buf.length || buf.readUInt32LE(localAt) !== 0x04034b50) throw bad();
    const start = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
    const body = buf.subarray(start, start + compSize);
    if (body.length !== compSize) throw bad();
    let data;
    if (method === 0) data = body;
    else if (method === 8) {
      try { data = zlib.inflateRawSync(body, { maxOutputLength: MAX_ENTRY_BYTES }); } catch { throw bad(); }
    } else throw bad();
    out.set(name.replace(/^\/+/, ''), data);
  }
  return out;
}

// ---------- XML 글자
const BAD_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;
const esc = (s) => String(s ?? '').replace(BAD_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function unesc(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/_x([0-9a-f]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\r\n?/g, '\n');
}
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? unesc(m[1]) : null; };
// <t>…</t> 들을 이어 붙인 글(읽는 법 표시 rPh는 뺀다)
const textOf = (xml) => [...String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?\/>|<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1] ?? '')).join('');

// ---------- 칸 주소
const colName = (c) => { let s = ''; let n = c + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const ref = (c, r) => `${colName(c)}${r + 1}`;
function parseRef(a) {
  const m = /^([A-Z]+)(\d+)$/.exec(a);
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { c: c - 1, r: Number(m[2]) - 1 };
}

// ---------- 쓰기
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const argb = (hex) => `FF${String(hex).replace('#', '').toUpperCase()}`;

// styles: { 이름: { bold, italic, size, color, fill, border: { top, bottom, left, right } | true, h, v, wrap } }
function stylesXml(styles, font) {
  const fonts = [`<font><sz val="10"/><name val="${esc(font)}"/><family val="2"/><charset val="129"/></font>`];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const index = new Map();
  const put = (list, xml) => { let i = list.indexOf(xml); if (i < 0) { list.push(xml); i = list.length - 1; } return i; };
  const side = (on, name) => (on ? `<${name} style="thin"><color rgb="FFB4B4B4"/></${name}>` : `<${name}/>`);
  for (const [name, s] of Object.entries(styles)) {
    const fontXml = `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}<sz val="${s.size ?? 10}"/>${s.color ? `<color rgb="${argb(s.color)}"/>` : ''}<name val="${esc(font)}"/><family val="2"/><charset val="129"/></font>`;
    const fillXml = s.fill ? `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>` : fills[0];
    const b = s.border === true ? { top: true, bottom: true, left: true, right: true } : (s.border ?? {});
    const borderXml = `<border>${side(b.left, 'left')}${side(b.right, 'right')}${side(b.top, 'top')}${side(b.bottom, 'bottom')}<diagonal/></border>`;
    const align = s.h || s.v || s.wrap ? `<alignment${s.h ? ` horizontal="${s.h}"` : ''}${s.v ? ` vertical="${s.v}"` : ''}${s.wrap ? ' wrapText="1"' : ''}/>` : '';
    const xf = `<xf numFmtId="0" fontId="${put(fonts, fontXml)}" fillId="${put(fills, fillXml)}" borderId="${put(borders, borderXml)}" xfId="0" applyFont="1" applyFill="1" applyBorder="1"${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`;
    xfs.push(xf);
    index.set(name, xfs.length - 1);
  }
  const xml = `${HEAD}<styleSheet xmlns="${NS}">`
    + `<fonts count="${fonts.length}">${fonts.join('')}</fonts>`
    + `<fills count="${fills.length}">${fills.join('')}</fills>`
    + `<borders count="${borders.length}">${borders.join('')}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>`
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>';
  return { xml, index };
}

// 틀 고정: { col, row } — 왼쪽 col열과 위 row줄을 고정
function freezeXml(freeze) {
  if (!freeze || !(freeze.col > 0 || freeze.row > 0)) return '';
  const col = freeze.col ?? 0;
  const row = freeze.row ?? 0;
  const pane = col && row ? 'bottomRight' : col ? 'topRight' : 'bottomLeft';
  return `<pane${col ? ` xSplit="${col}"` : ''}${row ? ` ySplit="${row}"` : ''} topLeftCell="${ref(col, row)}" activePane="${pane}" state="frozen"/><selection pane="${pane}" activeCell="${ref(col, row)}" sqref="${ref(col, row)}"/>`;
}

// book: { font, styles, sheets: [{ name, cols: [너비], rows: [{ height, cells: [{ v | f, s } | null] }], merges: ['A1:G1'], landscape, fitHeight, freeze }] }
function writeXlsx(book, now = new Date()) {
  const { xml: styleXml, index } = stylesXml(book.styles ?? {}, book.font ?? '맑은 고딕');
  const strings = [];
  const stringAt = new Map();
  const sid = (s) => { if (!stringAt.has(s)) { stringAt.set(s, strings.length); strings.push(s); } return stringAt.get(s); };
  const sheets = book.sheets.map((sheet) => {
    const cols = (sheet.cols ?? []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    const rows = sheet.rows.map((row, r) => {
      const cells = (row.cells ?? []).map((cell, c) => {
        if (!cell) return '';
        const s = cell.s != null && index.has(cell.s) ? ` s="${index.get(cell.s)}"` : '';
        if (cell.f) return `<c r="${ref(c, r)}"${s} t="str"><f>${esc(cell.f)}</f></c>`; // 수식(값은 엑셀이 열 때 셈)
        if (cell.v === undefined || cell.v === null || cell.v === '') return s ? `<c r="${ref(c, r)}"${s}/>` : '';
        if (typeof cell.v === 'number') return `<c r="${ref(c, r)}"${s}><v>${cell.v}</v></c>`;
        return `<c r="${ref(c, r)}"${s} t="s"><v>${sid(String(cell.v))}</v></c>`;
      }).join('');
      const ht = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      return `<row r="${r + 1}"${ht}>${cells}</row>`;
    }).join('');
    const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    return `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${NS_R}">`
      + '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
      + `<sheetViews><sheetView workbookViewId="0"${sheet.gridLines === false ? ' showGridLines="0"' : ''}>${freezeXml(sheet.freeze)}</sheetView></sheetViews>`
      + '<sheetFormatPr defaultRowHeight="16.5"/>'
      + (cols ? `<cols>${cols}</cols>` : '')
      + `<sheetData>${rows}</sheetData>`
      + merges
      + '<printOptions horizontalCentered="1"/>'
      + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
      + `<pageSetup paperSize="9" orientation="${sheet.landscape === false ? 'portrait' : 'landscape'}" fitToWidth="1" fitToHeight="${sheet.fitHeight ?? 1}"/>`
      + '</worksheet>';
  });
  const shared = `${HEAD}<sst xmlns="${NS}" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
  const n = sheets.length;
  const files = [
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${NS_R}/extended-properties" Target="docProps/app.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(book.title ?? '')}</dc:title><dc:creator>담벼락</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now.toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>` },
    { name: 'docProps/app.xml', data: `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>담벼락</Application></Properties>` },
    { name: 'xl/workbook.xml', data: `${HEAD}<workbook xmlns="${NS}" xmlns:r="${NS_R}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="0" fullCalcOnLoad="1"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="${NS_R}/styles" Target="styles.xml"/><Relationship Id="rId${n + 2}" Type="${NS_R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: styleXml },
    { name: 'xl/sharedStrings.xml', data: shared },
    ...sheets.map((data, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data })),
  ];
  return writeZip(files, now);
}

// ---------- 읽기: [{ name, cells: Map('A1' → 글) }]
function readXlsx(buf) {
  const files = readZip(buf);
  const text = (name) => { const b = files.get(name); return b ? b.toString('utf8') : null; };
  const workbook = text('xl/workbook.xml');
  if (!workbook) throw bad();
  const rels = new Map();
  for (const m of (text('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)) rels.set(attr(m[0], 'Id'), attr(m[0], 'Target'));
  const strings = [...(text('xl/sharedStrings.xml') ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => textOf(m[1] ?? ''));
  const out = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name') ?? '';
    const target = rels.get(attr(m[0], 'r:id'));
    if (!target) continue;
    const file = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = text(file);
    if (xml === null) continue;
    const cells = new Map();
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = c[1];
      const body = c[2] ?? '';
      const at = attr(head, 'r');
      if (!at || !parseRef(at)) continue;
      const type = attr(head, 't');
      const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (type === 's') value = strings[Number(v)] ?? '';
      else if (type === 'inlineStr') value = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
      else if (v !== undefined) value = unesc(v);
      if (value !== '') cells.set(at, value);
    }
    out.push({ name, cells });
  }
  return out;
}

module.exports = { writeXlsx, readXlsx, writeZip, readZip, colName, ref, parseRef };
