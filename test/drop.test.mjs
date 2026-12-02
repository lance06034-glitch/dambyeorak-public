import test from 'node:test';
import assert from 'node:assert/strict';
import { textFromDrop } from '../src/drag.mjs';

test('끌고 온 보통 글은 그대로 쓰고 줄바꿈만 맞춘다', () => {
  assert.equal(textFromDrop('회의 안내\r\n12월 3일 15시\r\n', '<b>무시</b>'), '회의 안내\n12월 3일 15시\n');
});

test('보통 글이 없으면 HTML에서 글만 꺼낸다', () => {
  const html = '<!--StartFragment--><div>회의 안내</div><p>12월 3일&nbsp;15시<br>장소: 도서실 &amp; 회의실</p><ul><li>준비물 &lt;필기구&gt;</li></ul><style>p{}</style><!--EndFragment-->';
  assert.equal(textFromDrop('', html), '회의 안내\n12월 3일 15시\n장소: 도서실 & 회의실\n준비물 <필기구>');
});

test('빈 글과 빈 HTML은 빈 글', () => {
  assert.equal(textFromDrop('   ', ''), '');
  assert.equal(textFromDrop(undefined, undefined), '');
});
