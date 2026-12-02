const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { extractText, hwpText, hwpxText, docxText, pptxText, pdfText, decodeText } = require('../electron/doc-text.cjs');
const { writeZip } = require('../electron/xlsx.cjs');
const { plainDeck, aiDeck, docSlides } = require('../electron/slides.cjs');

const zipOf = (files) => writeZip(Object.entries(files).map(([name, data]) => ({ name, data })));

test('글 파일: UTF-8(BOM)·EUC-KR(엑셀·메모장 옛 저장)', () => {
  assert.equal(decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('가나다')])), '가나다');
  assert.equal(decodeText(Buffer.from([0xb0, 0xa1, 0xb3, 0xaa])), '가나'); // EUC-KR
});

test('한글 .hwpx: 문단·탭·줄바꿈·표 안 글, 구역 순서', () => {
  const sec = (body) => `<?xml version="1.0"?><hs:sec xmlns:hp="x" xmlns:hs="y">${body}</hs:sec>`;
  const buf = zipOf({
    mimetype: 'application/hwp+zip',
    'Contents/section1.xml': sec('<hp:p><hp:run><hp:t>둘째 구역</hp:t></hp:run></hp:p>'),
    'Contents/section0.xml': sec('<hp:p><hp:run><hp:t>1. 목적</hp:t></hp:run></hp:p><hp:p><hp:run><hp:t>가.<hp:tab/>안전 &amp; 질서</hp:t><hp:lineBreak/><hp:t>둘째 줄</hp:t></hp:run></hp:p><hp:p><hp:run><hp:tbl><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>표 칸</hp:t></hp:run></hp:p></hp:subList></hp:tc></hp:tr></hp:tbl></hp:run></hp:p>'),
  });
  assert.equal(hwpxText(buf).replace(/\n+/g, '|'), '1. 목적|가.\t안전 & 질서|둘째 줄|표 칸|둘째 구역|');
});

test('워드 .docx와 파워포인트 .pptx(슬라이드 번호 순, 쪽 나눔 표시)', () => {
  const docx = zipOf({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>제목</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">첫 </w:t><w:tab/><w:t>줄</w:t><w:br/><w:t>둘째</w:t></w:r></w:p></w:body></w:document>' });
  assert.equal(docxText(docx), '제목\n첫 \t줄\n둘째\n');
  const slide = (t) => `<p:sld><p:txBody>${t.map((x) => `<a:p><a:r><a:t>${x}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sld>`;
  const pptx = zipOf({ 'ppt/slides/slide10.xml': slide(['열째']), 'ppt/slides/slide2.xml': slide(['둘째 제목', '요점']), 'ppt/slides/slide1.xml': slide(['첫 제목']) });
  assert.equal(pptxText(pptx), '첫 제목\n\f\n둘째 제목\n요점\n\f\n열째');
});

// 아주 작은 HWP 5.0 파일(OLE 복합 파일): FileHeader + BodyText/Section0(압축된 레코드)
function tinyHwp({ text, flags = 1 }) {
  const SEC = 512;
  const header = Buffer.alloc(256);
  header.write('HWP Document File', 0, 'latin1');
  header.writeUInt32LE(0x05000300, 32);
  header.writeUInt32LE(flags, 36);
  const utf16 = (s) => Buffer.from(s, 'utf16le');
  const tab = Buffer.alloc(16); tab.writeUInt16LE(9, 0); // 탭: 8글자 크기 조판 부호
  const paraText = Buffer.concat([utf16('안녕 '), tab, utf16(text), Buffer.from([13, 0])]);
  const rec = (tag, data) => { const h = Buffer.alloc(4); h.writeUInt32LE(tag | (data.length << 20), 0); return Buffer.concat([h, data]); };
  let section = Buffer.concat([rec(66, Buffer.alloc(22)), rec(67, paraText)]);
  if (flags & 1) section = zlib.deflateRawSync(section);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((SEC - (b.length % SEC)) % SEC)]);
  const secCount = Math.ceil(section.length / SEC);
  const fat = Buffer.alloc(SEC, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0); // 0: FAT
  fat.writeUInt32LE(0xfffffffe, 4); // 1: 디렉터리
  fat.writeUInt32LE(0xfffffffe, 8); // 2: FileHeader
  for (let k = 0; k < secCount; k++) fat.writeUInt32LE(k === secCount - 1 ? 0xfffffffe : 4 + k, (3 + k) * 4);
  const entry = (name, type, child, right, start, size) => {
    const e = Buffer.alloc(128, 0);
    const n = Buffer.from(`${name}\0`, 'utf16le');
    n.copy(e, 0);
    e.writeUInt16LE(n.length, 64);
    e[66] = type;
    e.writeUInt32LE(0xffffffff, 68);
    e.writeUInt32LE(right, 72);
    e.writeUInt32LE(child, 76);
    e.writeUInt32LE(start, 116);
    e.writeUInt32LE(size, 120);
    return e;
  };
  const dir = Buffer.concat([
    entry('Root Entry', 5, 1, 0xffffffff, 0xfffffffe, 0),
    entry('FileHeader', 2, 0xffffffff, 2, 2, header.length),
    entry('BodyText', 1, 3, 0xffffffff, 0, 0),
    entry('Section0', 2, 0xffffffff, 0xffffffff, 3, section.length),
  ]);
  const head = Buffer.alloc(SEC, 0);
  head.writeUInt32LE(0xe011cfd0, 0); head.writeUInt32LE(0xe11ab1a1, 4);
  head.writeUInt16LE(0x3e, 24); head.writeUInt16LE(3, 26); head.writeUInt16LE(0xfffe, 28);
  head.writeUInt16LE(9, 30); head.writeUInt16LE(6, 32);
  head.writeUInt32LE(1, 44); head.writeUInt32LE(1, 48);
  head.writeUInt32LE(0, 56); // 시험용: 작은 흐름도 일반 섹터에(미니 흐름 없이)
  head.writeUInt32LE(0xfffffffe, 60); head.writeUInt32LE(0xfffffffe, 68);
  for (let i = 0; i < 109; i++) head.writeUInt32LE(i === 0 ? 0 : 0xffffffff, 76 + i * 4);
  return Buffer.concat([head, fat, pad(dir), pad(header), pad(section)]);
}

test('한글 .hwp: 압축된 본문 레코드의 문단 글(탭 부호 포함), 암호·배포용은 알려 줌', () => {
  assert.equal(hwpText(tinyHwp({ text: '세상' })), '안녕 \t세상');
  assert.equal(hwpText(tinyHwp({ text: '압축 안 함', flags: 0 })), '안녕 \t압축 안 함');
  assert.throws(() => hwpText(tinyHwp({ text: 'x', flags: 3 })), /암호/);
  assert.throws(() => hwpText(tinyHwp({ text: 'x', flags: 5 })), /배포용/);
  assert.throws(() => hwpText(Buffer.from('그냥 글'.repeat(200))), /한글\(\.hwp\) 파일이 아니/);
});

// 작은 PDF: Type0 글꼴 + ToUnicode, 압축한 내용 흐름(길이는 참조로)
function tinyPdf() {
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0001> <AC00> <0002> <B098> endbfchar 1 beginbfrange <0010> <0011> <D55C> endbfrange endcmap end end';
  const content = zlib.deflateSync(Buffer.from('BT /F1 12 Tf 1 0 0 1 72 700 Tm <00010002> Tj 1 0 0 1 300 700 Tm <0010> Tj ET\nBT /F1 12 Tf 1 0 0 1 72 680 Tm [<0002> -300 <0011>] TJ ET', 'latin1'));
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /ToUnicode 7 0 R >>',
    null,
    String(content.length),
    `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`,
  ];
  const parts = [Buffer.from('%PDF-1.4\n', 'latin1')];
  objs.forEach((o, i) => {
    if (o === null) parts.push(Buffer.from(`${i + 1} 0 obj\n<< /Length 6 0 R /Filter /FlateDecode >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream\nendobj\n', 'latin1'));
    else parts.push(Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1'));
  });
  parts.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF', 'latin1'));
  return Buffer.concat(parts);
}

test('PDF: ToUnicode로 한글 되살리기, 같은 줄 먼 칸은 띄우고 다음 줄은 줄바꿈, 길이가 참조여도 압축 풀기', () => {
  const got = pdfText(tinyPdf());
  assert.equal(got.text.trim(), '가나 한\n나 핝');
  assert.equal(got.partial, false);
  assert.throws(() => pdfText(Buffer.from('not a pdf')), /PDF 파일이 아닙니다/);
});

test('파일 읽기: 모르는 형식은 알려 주고, 이름과 종류를 돌려준다', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '담벼락-문서-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, '회의 안건.hwp'), tinyHwp({ text: '안건' }));
  fs.writeFileSync(path.join(dir, '그림.png'), 'x');
  const doc = await extractText(path.join(dir, '회의 안건.hwp'));
  assert.deepEqual([doc.name, doc.kind, doc.text], ['회의 안건', 'hwp', '안녕 \t안건']);
  await assert.rejects(extractText(path.join(dir, '그림.png')), /아직 읽을 수 없습니다/);
});

test('문서로 발표 자료(AI 없이): 큰 번호를 장 제목으로, 쪽 번호 줄은 빼고, 파워포인트는 슬라이드마다', () => {
  const text = '2027학년도 안전교육 계획\n- 1 -\n1. 목적\n가. 학생 안전 의식 높이기\n나. 사고 예방\n2. 추진 내용\n○ 월 1회 교육\n○ 대피 훈련(4월, 9월)\n3. 기대 효과\n안전한 학교';
  const slides = docSlides({ title: '안전교육 계획', kind: 'hwp', text });
  assert.deepEqual(slides.map((s) => s.heading), ['안전교육 계획', '목적', '추진 내용', '기대 효과']);
  assert.deepEqual(slides[1].bullets, ['학생 안전 의식 높이기', '사고 예방']);
  assert.deepEqual(slides[2].bullets, ['월 1회 교육', '대피 훈련(4월, 9월)']);
  const ppt = docSlides({ title: '연수', kind: 'pptx', text: '첫 장\n요점 하나\n\f\n둘째 장' });
  assert.deepEqual(ppt.map((s) => [s.heading, s.bullets]), [['첫 장', ['요점 하나']], ['둘째 장', ['둘째 장']]]);
  const deck = plainDeck([{ doc: true, title: '안전교육 계획', kind: 'hwp', text }, { date: '2026-12-02', title: '메모', text: '메모\n준비물' }], '제목');
  assert.equal(deck.subtitle, '기록 1개 · 문서 1개');
});

test('문서로 발표 자료(AI): 문서는 <doc>로, 글자를 다 못 꺼낸 PDF는 파일째 함께 보낸다', async () => {
  let sent = null;
  const fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ title: '계획', slides: [{ heading: '목적', bullets: ['안전'] }] }) }] } }] }) };
  };
  await aiDeck({ apiKey: 'test-key-0123456789abcdef', title: '기본', fetch, notes: [
    { doc: true, title: '안전 계획', kind: 'hwp', text: '1. 목적' },
    { doc: true, title: '지침', kind: 'pdf', text: '', partial: true, pdf: Buffer.from('%PDF-1.4 x') },
  ] });
  const parts = sent.contents[0].parts;
  assert.equal(parts[0].inlineData.mimeType, 'application/pdf');
  assert.equal(Buffer.from(parts[0].inlineData.data, 'base64').toString(), '%PDF-1.4 x');
  assert.match(parts[1].text, /<doc title="안전 계획" kind="hwp">\n1\. 목적\n<\/doc>/);
  assert.match(parts[1].text, /<doc title="지침" kind="pdf">\(첨부한 PDF 1번째 파일\)<\/doc>/);
});
