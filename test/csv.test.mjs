import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toCsv, tidyRows, numberOf, columnTotals } from '../src/csv.mjs';

test('따옴표·쉼표·줄바꿈이 든 칸과 BOM을 읽고, 같은 모양으로 다시 쓴다', () => {
  const text = '﻿날짜,내용,품의액\r\n2026. 12. 1.,"복사용지, A4",48000\r\n2026. 12. 2.,"줄바꿈\n있는 ""메모""", \r\n';
  const rows = parseCsv(text);
  assert.deepEqual(rows, [['날짜', '내용', '품의액'], ['2026. 12. 1.', '복사용지, A4', '48000'], ['2026. 12. 2.', '줄바꿈\n있는 "메모"', ' ']]);
  const back = toCsv(rows);
  assert.ok(back.startsWith('﻿'));
  assert.ok(back.endsWith('\r\n'));
  assert.deepEqual(parseCsv(back), rows);
});

test('줄 끝 줄바꿈이 없어도, 빈 파일이어도 읽는다', () => {
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('﻿'), []);
});

test('칸 수를 맞추고 너무 큰 표는 자른다', () => {
  assert.deepEqual(tidyRows([['a', 'b', 'c'], ['1']]), [['a', 'b', 'c'], ['1', '', '']]);
  assert.deepEqual(tidyRows('엉뚱한 값'), []);
  assert.equal(tidyRows([Array(80).fill('x')])[0].length, 50);
});

test('금액은 쉼표·원을 빼고 읽고, 숫자 열만 더한다', () => {
  assert.equal(numberOf('48,000원'), 48000);
  assert.equal(numberOf('₩ 1,200'), 1200);
  assert.equal(numberOf('-500'), -500);
  assert.equal(numberOf('사만원'), null);
  const rows = [['날짜', '내용', '품의액', '지출액', '메모'], ['12. 1.', '복사용지', '48,000', '47,500', ''], ['12. 2.', '토너', '120000원', '', '정산 전'], ['', '', '', '', '']];
  assert.deepEqual(columnTotals(rows), [null, null, 168000, 47500, null]);
});
