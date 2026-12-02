import test from 'node:test';
import assert from 'node:assert/strict';
import { blanks, fill, formOnly, forPaste, officialDate, pasteHtml, PASTE_FONTS } from '../src/snippet-fill.mjs';

const sunday = new Date(2026, 10, 29);

test('빈칸은 나온 차례대로 한 번씩, 미리 채운 값과 함께', () => {
  assert.deepEqual(blanks('[{부서}] {회의} {장소=도서실} {오늘} {부서}', sunday), [{ name: '부서', value: '' }, { name: '회의', value: '' }, { name: '장소', value: '도서실' }]);
});

test('날짜 낱말은 공문 표기로 저절로 채운다', () => {
  assert.equal(officialDate(sunday), '2026. 11. 29.(일)');
  assert.equal(fill('{오늘}|{내일}|{이번 주 금요일}|{다음 주 월요일}|{다음 주 금요일}|{학년도}|{이번달}', {}, sunday), '2026. 11. 29.(일)|2026. 11. 30.(월)|2026. 12. 4.(금)|2026. 11. 30.(월)|2026. 12. 4.(금)|2026학년도|11월');
  assert.equal(fill('{이번 주 금요일}', {}, new Date(2026, 10, 27)), '2026. 11. 27.(금)');
  assert.equal(fill('{학년도}', {}, new Date(2027, 1, 10)), '2026학년도');
});

test('채운 값, 없으면 기본값, 그것도 없으면 빈칸 이름을 남긴다', () => {
  assert.equal(fill('{회의} {장소=도서실} {내용}', { 회의: '교과협의회' }, sunday), '교과협의회 도서실 {내용}');
  assert.equal(fill('{장소=도서실}', { 장소: '강당' }, sunday), '강당');
});

test('공문 양식은 관련·일시·장소·대상·사유 빈칸을 묻는다', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { DEFAULTS } = require('../electron/snippets.cjs');
  const general = DEFAULTS.find((d) => d.name === '일반 공문');
  const names = blanks(general.body, sunday).map((b) => b.name);
  for (const want of ['관련 공문', '일시', '장소', '대상', '사유']) assert.ok(names.includes(want), want);
  // 출결 양식도 공문 형식이고, 학생 학번·이름은 붙임(명단)으로 돌린다.
  const absence = DEFAULTS.find((d) => d.name === '출결 공문');
  const filled = fill(absence.body, { '결석 구분': '인정결석', '결석 기간': '2026. 12. 1.~12. 2.(2일)', 사유: '경조사' }, sunday);
  assert.match(filled, /^1\. 관련: 학업성적관리규정$/m);
  assert.match(filled, /^ {2}가\. 대상: 붙임 참조$/m);
  assert.match(filled, /^ {2}나\. 결석 구분: 인정결석$/m);
  assert.match(filled, /^ {2}다\. 결석 기간: 2026\. 12\. 1\.~12\. 2\.\(2일\)$/m);
  assert.match(filled, /붙임 {2}1\. 대상 학생 명단\(학번·성명\) 1부\./);
  assert.ok(!blanks(absence.body).some((b) => /학년|반|번호|이름/.test(b.name)), '본문에 학번·이름 빈칸이 없다');
});

test('붙여 넣을 HTML: 굴림체, 한 줄씩 문단, 앞 공백·두 칸 공백·빈 줄 지키기, 글자는 이스케이프', () => {
  const html = pasteHtml('1. 관련: <규정> & "공문"\n  가. 일시: \n\n붙임  1부.  끝.');
  assert.match(html, /^<div style="font-family:'굴림체', 'GulimChe'">/);
  assert.equal((html.match(/<p style="margin:0">/g) ?? []).length, 4);
  assert.match(html, /<p style="margin:0">1\. 관련: &lt;규정&gt; &amp; &quot;공문&quot;<\/p>/);
  assert.match(html, /<p style="margin:0">&nbsp;&nbsp;가\. 일시: <\/p>/);
  assert.match(html, /<p style="margin:0">&nbsp;<\/p><p style="margin:0">붙임&nbsp; 1부\.&nbsp; 끝\.<\/p>/);
  assert.match(pasteHtml('가', '바탕체'), /font-family:'바탕체', 'BatangChe'/);
  assert.match(pasteHtml('가\u00A0나'), /가 나/);
  assert.ok(PASTE_FONTS.includes('굴림체') && PASTE_FONTS.includes('none'));
});

test('붙여 넣을 글: 윈도우 줄바꿈, 빈 줄은 지워지지 않게 보이지 않는 공백', async () => {
  assert.equal(forPaste('가\n\n붙임'), '가' + '\r\n\u00A0\r\n붙임');
  assert.equal(forPaste('가\r\n  \r\n나'), '가\r\n\u00A0\r\n나');
  assert.equal(forPaste('한 줄'), '한 줄');
  const { createRequire } = await import('node:module');
  const { DEFAULTS } = createRequire(import.meta.url)('../electron/snippets.cjs');
  for (const name of ['일반 공문', '품의', '출결 공문']) {
    const pasted = forPaste(formOnly(DEFAULTS.find((d) => d.name === name).body, sunday));
    assert.match(pasted, /\r\n\u00A0\r\n붙임 {2}/, `${name}: 붙임 앞 한 줄 띄움`);
    assert.doesNotMatch(pasted, /[^\r]\n/, `${name}: 줄바꿈은 모두 \\r\\n`);
  }
});

test('양식만 넣기: 날짜는 채우고, {이름=값}은 그 값, 나머지 빈칸은 비운다', async () => {
  assert.equal(formOnly('{오늘} | 장소: {장소} | {제목=○○○} | {붙임=계획서} 1부', sunday), '2026. 11. 29.(일) | 장소:  | ○○○ | 계획서 1부');
  assert.equal(formOnly('빈칸 없는 글'), '빈칸 없는 글');
  const { createRequire } = await import('node:module');
  const { DEFAULTS } = createRequire(import.meta.url)('../electron/snippets.cjs');
  const general = formOnly(DEFAULTS.find((d) => d.name === '일반 공문').body, sunday);
  assert.equal(general.split('\n')[0], '1. 관련: ');
  assert.match(general, /^2\. ○○○을\(를\) 다음과 같이 실시하고자 합니다\.$/m);
  assert.match(general, /^ {2}가\. 일시: $/m);
  assert.doesNotMatch(general, /[{}]/);
  const plan = formOnly(DEFAULTS.find((d) => d.name === '품의').body, sunday);
  // 품의는 소요 예산·상세 내역·예산 과목만(일시·장소·대상·사유 없음), 그다음 한 줄 띄우고 붙임
  assert.match(plan, /^ {2}가\. 소요 예산: 금○○○원\n {2}나\. 상세 내역: \n {2}다\. 예산 과목: \n\n붙임 {2}산출 기초 조사서 1부\. {2}끝\.$/m);
  assert.doesNotMatch(plan, /일시|장소|대상|사유/);
  // 출결 공문 하나: 결석 구분에서 인정결석/기타결석을 고르고, 학번·성명은 붙임으로
  const absence = formOnly(DEFAULTS.find((d) => d.name === '출결 공문').body, sunday);
  assert.match(absence, /^2\. 다음 학생의 결석을 처리하고자 합니다\.$/m);
  assert.match(absence, /^ {2}가\. 대상: 붙임 참조$/m);
  assert.match(absence, /^ {2}나\. 결석 구분: 인정결석 \/ 기타결석$/m);
  assert.match(absence, /^ {2}다\. 결석 기간: $/m);
  assert.match(absence, /\n\n붙임 {2}1\. 대상 학생 명단\(학번·성명\) 1부\.\n {6}2\. 결석신고서 및 증빙 서류 각 1부\. {2}끝\.$/);
  for (const d of DEFAULTS) assert.doesNotMatch(formOnly(d.body ?? '', sunday), /[{}]/, d.name);
});
