// 문구·양식 상자. 자주 쓰는 쪽지 문구, 공문 문구, 문서 양식(글), 한글 양식 파일을 모아 둔다.
// 저장 폴더의 _앱데이터\문구.json에 두고, 어디로도 보내지 않는다. 처음에는 기본 문구를 보여 준다.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const FILE = path.join('_앱데이터', '문구.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ITEMS = 300;
const MAX_BODY = 20000;
const TEMPLATE_EXT = new Set(['.hwp', '.hwpx', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.hwt', '.txt']);
const GROUPS = ['쿨메신저', '공문 양식', '담임 양식', '문서 양식'];

const seed = (n, group, name, body) => ({ id: `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`, group, name, body, seed: true });
const DEFAULTS = [
  seed(1, '쿨메신저', '인사', '안녕하세요, {학년}학년 {반}반 담임 {내 이름}입니다.'),
  seed(2, '쿨메신저', '확인 회신', '확인했습니다. 기한 안에 제출하겠습니다. 감사합니다.'),
  seed(3, '쿨메신저', '제출 회신', '요청하신 {자료}를 붙임과 같이 제출합니다. 확인 부탁드립니다. 감사합니다.'),
  seed(4, '쿨메신저', '회의 안내', '[{부서}] {회의} 안내\n- 일시: {날짜} {시간}\n- 장소: {장소}\n- 내용: {내용}\n바쁘시더라도 참석 부탁드립니다.'),
  seed(5, '쿨메신저', '제출 요청', '[{부서}] {자료} 제출 요청\n{학년도} {자료}를 {마감}까지 제출해 주시기 바랍니다.\n문의: {담당자}\n감사합니다.'),
  // 공문 양식: 일반 공문(관련·일시·장소·대상·사유), 품의(소요 예산·상세 내역·예산 과목), 출결 공문.
  // 문구 숫자 키로는 양식만 붙여 넣는다: {이름}은 비워 두고, {이름=값}은 그 값(○○○ 같은 표시나 늘 쓰는 말)을 넣는다.
  seed(6, '공문 양식', '일반 공문', '1. 관련: {관련 공문}\n2. {제목=○○○}을(를) 다음과 같이 {시행=실시}하고자 합니다.\n  가. 일시: {일시}\n  나. 장소: {장소}\n  다. 대상: {대상}\n  라. 사유: {사유}\n\n붙임  {붙임 파일=○○○} 1부.  끝.'),
  seed(7, '공문 양식', '품의', '1. 관련: {관련 근거}\n2. {사업명=○○○} 운영을 위하여 다음과 같이 {품의 내용=예산 집행}을(를) 품의합니다.\n  가. 소요 예산: 금{금액=○○○}원\n  나. 상세 내역: {상세 내역}\n  다. 예산 과목: {예산 과목}\n\n붙임  {붙임 파일=산출 기초 조사서} 1부.  끝.'),
  // 출결 공문(인정결석·기타결석은 '결석 구분'에서 고른다)도 공문 양식이다. 학생의 학번·이름은 본문에 쓰지 않고 붙임(명단)으로 돌린다.
  seed(8, '공문 양식', '출결 공문', '1. 관련: {관련 근거=학업성적관리규정}\n2. 다음 학생의 결석을 처리하고자 합니다.\n  가. 대상: 붙임 참조\n  나. 결석 구분: {결석 구분=인정결석 / 기타결석}\n  다. 결석 기간: {결석 기간}\n  라. 결석 사유: {사유}\n  마. 확인 방법: {확인 방법=결석신고서 및 증빙 서류}\n\n붙임  1. 대상 학생 명단(학번·성명) 1부.\n      2. {증빙 서류=결석신고서 및 증빙 서류} 각 1부.  끝.'),
  // 담임 양식은 학급 관리에 쓰는 것만. (13번은 예전 기본 문구가 쓰던 번호라 다시 쓰지 않는다. 숫자 키 설정에 남아 있을 수 있다.)
  seed(14, '담임 양식', '알림장', '{오늘} 알림장\n\n1. 준비물: {준비물}\n2. 과제: {과제}\n3. 안내 사항: {안내 사항}'),
  seed(15, '담임 양식', '결석 확인 연락', '안녕하세요, {학년}학년 {반}반 담임 {내 이름}입니다.\n오늘 {학생=○○○} 학생이 아직 등교하지 않아 연락드립니다. 사정이 있으시면 회신 부탁드립니다. 감사합니다.'),
  seed(16, '담임 양식', '결석 서류 안내', '안녕하세요, {학년}학년 {반}반 담임 {내 이름}입니다.\n{학생=○○○} 학생의 결석 처리를 위해 등교한 날부터 {기한=5일} 안에 결석신고서와 증빙 서류(진료확인서, 처방전 등)를 내 주시기 바랍니다. 감사합니다.'),
  seed(17, '담임 양식', '상담 기록', '상담 기록\n\n- 일시: {오늘} {시간}\n- 대상: {대상=학생 / 학부모}\n- 방법: {방법=대면 / 전화}\n- 상담 내용:\n  가. \n- 조치 및 다음 할 일:\n  가. '),
  seed(9, '문서 양식', '가정통신문', '{학년도} {제목} 안내\n\n학부모님, 안녕하십니까?\n{인사말=늘 본교 교육 활동에 관심을 가져 주셔서 감사합니다.}\n본교에서는 {내용}을(를) 다음과 같이 실시하고자 하오니 가정에서도 많은 관심과 협조 부탁드립니다.\n\n1. 일시: {날짜}\n2. 장소: {장소}\n3. 대상: {대상}\n4. 준비물: {준비물}\n5. 문의: {문의처}\n\n{오늘}\n\n{학교 이름}장'),
  seed(10, '문서 양식', '회의록', '회의록\n\n- 일시: {오늘} {시간}\n- 장소: {장소}\n- 참석자: {참석자}\n- 안건: {안건}\n\n1. 협의 내용\n  가. \n2. 결정 사항\n  가. \n3. 다음 할 일 (담당 / 기한)\n  가. '),
  seed(11, '문서 양식', '운영 계획 개요', '{학년도} {사업명} 운영 계획\n\nⅠ. 목적\n  1. \n\nⅡ. 방침\n  1. \n\nⅢ. 세부 추진 계획\n  1. 기간: {기간}\n  2. 대상: {대상}\n  3. 내용: \n\nⅣ. 예산\n\nⅤ. 기대 효과\n  1. '),
  seed(12, '문서 양식', '결과 보고', '{학년도} {행사명} 결과 보고\n\n1. 개요\n  가. 일시: {날짜}\n  나. 장소: {장소}\n  다. 대상: {대상}\n2. 운영 결과\n  가. \n3. 잘된 점과 고칠 점\n  가. \n4. 다음 해 제안\n  가. '),
];

// 문구 파일 판. 2: 예전 '담임 양식'(출결 공문 등)은 모두 공문 양식이라 '공문 양식'으로 옮기고,
// '담임 양식'에는 학급 관리 기본 양식을 그 자리에 더한다. 한 번만 하고 판을 올려 저장한다.
const VERSION = 2;
function upgrade(items, version) {
  if (version >= 2) return null;
  const moved = items.map((i) => (i.group === '담임 양식' ? { ...i, group: '공문 양식' } : i));
  const have = new Set(moved.map((i) => i.id));
  const added = DEFAULTS.filter((d) => d.group === '담임 양식' && !have.has(d.id)).map(({ seed: _s, ...d }) => d);
  const after = moved.findLastIndex((i) => i.group === '공문 양식');
  moved.splice(after >= 0 ? after + 1 : moved.length, 0, ...added);
  return moved.slice(0, MAX_ITEMS);
}

const clean = (s, max = 100) => Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, max).join('');

function createSnippets(root, writeAtomic) {
  const file = path.join(path.resolve(root), FILE);
  let queue = Promise.resolve();
  const serial = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };

  async function load() {
    let raw;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return DEFAULTS.map((d) => ({ ...d }));
      throw err;
    }
    let data;
    try {
      data = JSON.parse(raw.replace(/^﻿/, ''));
    } catch {
      throw new Error('문구 파일을 읽을 수 없습니다. 저장 폴더의 _앱데이터를 확인해 주세요.');
    }
    const items = (Array.isArray(data?.items) ? data.items : []).filter((i) => i && typeof i.id === 'string' && typeof i.name === 'string');
    const upgraded = upgrade(items, Number(data?.version) || 1);
    if (!upgraded) return items;
    try {
      await save(upgraded);
    } catch (err) {
      console.error('[snippets] upgrade', err); // 저장하지 못해도 이번에는 옮긴 대로 보여 주고, 다음에 다시 한다.
    }
    return upgraded;
  }

  const save = (items) => writeAtomic(file, JSON.stringify({ version: VERSION, items: items.map(({ seed: _s, ...rest }) => rest) }, null, 2));

  // 고친 값 검사. 한글 양식 파일은 file, 글 양식은 body
  async function check({ name, group, body, file: target }) {
    const item = { name: clean(name), group: clean(group, 20) || '쿨메신저' };
    if (typeof target === 'string' && target.trim()) {
      const p = path.win32.normalize(target.trim().replace(/^"(.*)"$/, '$1'));
      if (!path.win32.isAbsolute(p)) throw new Error('양식 파일의 전체 경로가 필요합니다. ‘파일 고르기’를 써 주세요.');
      if (!TEMPLATE_EXT.has(path.win32.extname(p).toLowerCase())) throw new Error('한글·워드·엑셀·파워포인트 파일만 양식으로 넣을 수 있습니다.');
      try {
        if (!(await fs.stat(p)).isFile()) throw new Error('not file');
      } catch {
        throw new Error('그 양식 파일을 찾을 수 없습니다.');
      }
      return { ...item, name: item.name || path.win32.basename(p).replace(/\.[^.]+$/, ''), file: p, body: '' };
    }
    const text = String(body ?? '').replace(/\r\n?/g, '\n');
    if (!text.trim()) throw new Error('문구 내용을 적어 주세요.');
    if (text.length > MAX_BODY) throw new Error(`문구가 너무 깁니다. ${MAX_BODY.toLocaleString('ko-KR')}자까지 됩니다.`);
    return { ...item, name: item.name || clean(text.split('\n')[0], 30), body: text };
  }

  const list = () => serial(load);

  function put(input) {
    return serial(async () => {
      const items = await load();
      const value = await check(input ?? {});
      const i = items.findIndex((x) => x.id === input?.id);
      if (i >= 0) {
        const { file: _f, ...old } = items[i];
        items[i] = { ...old, ...value, seed: undefined, updatedAt: new Date().toISOString() };
        await save(items);
        return items[i];
      }
      if (items.length >= MAX_ITEMS) throw new Error(`문구는 ${MAX_ITEMS}개까지 넣을 수 있습니다.`);
      const item = { id: typeof input?.id === 'string' && UUID_RE.test(input.id) ? input.id : crypto.randomUUID(), ...value, createdAt: input?.createdAt || new Date().toISOString() };
      const at = Number.isInteger(input?.index) ? Math.max(0, Math.min(input.index, items.length)) : items.length;
      items.splice(at, 0, item);
      await save(items);
      return item;
    });
  }

  function remove(id) {
    return serial(async () => {
      const items = await load();
      const index = items.findIndex((x) => x.id === id);
      if (index < 0) throw new Error('문구를 찾을 수 없습니다.');
      const [item] = items.splice(index, 1);
      await save(items);
      return { ...item, index };
    });
  }

  async function get(id) {
    const item = (await list()).find((x) => x.id === id);
    if (!item) throw new Error('문구를 찾을 수 없습니다.');
    return item;
  }

  return { list, put, remove, get };
}

// 한글 양식의 사본 이름: 2026-11-29 가정통신문.hwp (이미 있으면 (2), (3)…)
async function copyName(dir, date, name, ext) {
  const base = `${date} ${String(name).replace(/[\\/:*?"<>|]/g, '_').trim() || '양식'}`;
  for (let n = 1; n < 1000; n++) {
    const candidate = path.join(dir, `${base}${n > 1 ? ` (${n})` : ''}${ext}`);
    try {
      await fs.access(candidate);
    } catch {
      return candidate;
    }
  }
  throw new Error('사본 이름을 정하지 못했습니다.');
}

module.exports = { createSnippets, copyName, DEFAULTS, GROUPS, TEMPLATE_EXT };
