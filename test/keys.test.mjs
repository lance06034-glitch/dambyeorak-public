import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { APP_KEYS, KEY_DEFAULTS, accelFromEvent, accelProblem, appAccelFromEvent, appKey, appKeyProblem, effectiveAppKeys, keyText, prettyKey, setAppKeys } from '../src/keys.mjs';

const require = createRequire(import.meta.url);
const { createSettings, APP_KEY_IDS, isAppKey, PHRASE_MODS } = require('../electron/settings.cjs');

const ev = (code, mods = {}, key = 'x') => ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

test('키 이름을 화면 글자로 바꾼다', () => {
  assert.equal(prettyKey('Control+Alt+M'), 'Ctrl + Alt + M');
  assert.equal(prettyKey('Control+Super+F9'), 'Ctrl + Win + F9');
  assert.equal(keyText(null, 'snippets'), 'Ctrl + Alt + M');
  assert.equal(keyText({ shortcuts: { snippets: { accel: 'Control+Shift+1' } } }, 'snippets'), 'Ctrl + Shift + 1');
  assert.equal(Object.keys(KEY_DEFAULTS).length, 5);
});

test('누른 키를 위치(code)로 읽어 한/영 상태와 상관없다', () => {
  assert.deepEqual(accelFromEvent(ev('KeyK', { ctrlKey: true, altKey: true }, 'ㅏ')), { accel: 'Control+Alt+K' });
  assert.deepEqual(accelFromEvent(ev('Digit3', { ctrlKey: true, shiftKey: true }, '#')), { accel: 'Control+Shift+3' });
  assert.deepEqual(accelFromEvent(ev('F9', { altKey: true }, 'F9')), { accel: 'Alt+F9' });
  assert.deepEqual(accelFromEvent(ev('KeyM', { ctrlKey: true, altKey: true, shiftKey: true })), { accel: 'Control+Alt+Shift+M' });
});

test('꾸밈키만 누르면 기다리고, 위험한 키는 까닭을 알린다', () => {
  assert.deepEqual(accelFromEvent(ev('ControlLeft', { ctrlKey: true }, 'Control')), { wait: true });
  assert.deepEqual(accelFromEvent(ev('AltLeft', { ctrlKey: true, altKey: true }, 'Alt')), { wait: true });
  assert.match(accelFromEvent(ev('KeyC', { ctrlKey: true })).error, /두 개 이상/);
  assert.match(accelFromEvent(ev('KeyA', { shiftKey: true })).error, /Ctrl이나 Alt/);
  assert.match(accelFromEvent(ev('F4', { altKey: true }, 'F4')).error, /창 닫기/);
  assert.match(accelFromEvent(ev('Space', { ctrlKey: true, altKey: true }, ' ')).error, /글자·숫자/);
  assert.match(accelFromEvent(ev('KeyM')).error, /Ctrl이나 Alt/);
});

test('규칙: 글자·숫자는 꾸밈키 둘 이상, F키는 Ctrl·Alt·Win 하나 이상', () => {
  for (const ok of ['Control+Alt+M', 'Control+Shift+1', 'Alt+Shift+Q', 'Control+F12', 'Alt+F9', 'Super+F2', 'Control+Alt+Shift+F24']) assert.equal(accelProblem(ok), null, ok);
  for (const bad of ['Control+C', 'Alt+M', 'Shift+F5', 'Alt+F4', 'Control+Control+M', 'Control+Alt+Space', 'Hyper+Alt+M', 'Control+Alt+F25']) assert.ok(accelProblem(bad), bad);
});

test('담벼락 안 키: 받는 키와 거절하는 키', () => {
  assert.deepEqual(appAccelFromEvent(ev('KeyJ', { ctrlKey: true }, 'ㅓ')), { accel: 'Control+J' });
  assert.deepEqual(appAccelFromEvent(ev('F2', {}, 'F2')), { accel: 'F2' });
  assert.deepEqual(appAccelFromEvent(ev('Delete', { shiftKey: true }, 'Delete')), { accel: 'Shift+Delete' });
  assert.deepEqual(appAccelFromEvent(ev('Comma', { ctrlKey: true }, ',')), { accel: 'Control+,' });
  assert.deepEqual(appAccelFromEvent(ev('KeyK', { altKey: true }, 'ㅏ')), { accel: 'Alt+K' });
  assert.deepEqual(appAccelFromEvent(ev('ShiftLeft', { shiftKey: true }, 'Shift')), { wait: true });
  assert.match(appAccelFromEvent(ev('KeyJ', {}, 'ㅓ')).error, /Ctrl이나 Alt/);
  assert.match(appAccelFromEvent(ev('KeyJ', { shiftKey: true }, 'ㅓ')).error, /Ctrl이나 Alt/);
  assert.match(appAccelFromEvent(ev('KeyC', { ctrlKey: true })).error, /복사/);
  assert.match(appAccelFromEvent(ev('KeyV', { ctrlKey: true, shiftKey: true })).error, /붙여넣기/);
  assert.match(appAccelFromEvent(ev('Digit3', { ctrlKey: true })).error, /즐겨찾기/);
  assert.match(appAccelFromEvent(ev('F4', { altKey: true }, 'F4')).error, /창 닫기/);
  assert.match(appAccelFromEvent(ev('Space', { ctrlKey: true }, ' ')).error, /쓸 수 있습니다/);
  assert.match(appAccelFromEvent(ev('KeyK', { metaKey: true })).error, /Win/);
  assert.equal(appKeyProblem('Control+Shift+3'), null);
});

test('바꾼 키를 처음 키에 덮어 쓰고, 화면 안내 글자도 따라간다', () => {
  assert.equal(effectiveAppKeys({ write: 'Control+J', nope: 'Control+K' }).write, 'Control+J');
  assert.equal(effectiveAppKeys({}).write, 'Control+N');
  assert.equal(Object.keys(effectiveAppKeys({ nope: 'x' })).length, APP_KEYS.length);
  setAppKeys({ save: 'Alt+S' });
  assert.equal(appKey('save'), 'Alt + S');
  assert.equal(appKey('settings'), 'Ctrl + ,');
  setAppKeys(null);
  assert.equal(appKey('save'), 'Ctrl + S');
});

test('설정 파일의 담벼락 안 키 이름이 화면과 같고, 틀린 것은 버린다', () => {
  assert.deepEqual(APP_KEY_IDS, APP_KEYS.map((k) => k.id));
  for (const k of APP_KEYS) assert.ok(isAppKey(k.id, k.def), k.def);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'appkeys-'));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ appKeys: { write: 'Control+J', settings: 'Control+.', remove: 'Shift+Delete', help: 'F2', save: 'Control+Space', nope: 'Control+K', edit: 7 } }));
  const s = createSettings(file, { appKeys: {} });
  assert.deepEqual(s.get().appKeys, { write: 'Control+J', settings: 'Control+.', remove: 'Shift+Delete', help: 'F2' });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('문구 숫자 키 설정: 번호 0~9와 문구 id만, 함께 누를 키는 정한 것만', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phrase-'));
  const file = path.join(dir, 'settings.json');
  const id = '00000000-0000-4000-a000-000000000006';
  fs.writeFileSync(file, JSON.stringify({ phraseOn: false, phraseMod: 'Control+Shift', phraseKeys: { 1: id, 0: id, 10: id, a: id, 2: 'x', 3: 5 } }));
  let s = createSettings(file, { phraseOn: true, phraseMod: 'Control+Alt', phraseKeys: {} });
  assert.deepEqual(s.get().phraseKeys, { 1: id, 0: id });
  assert.equal(s.get().phraseMod, 'Control+Shift');
  assert.equal(s.get().phraseOn, false);
  fs.writeFileSync(file, JSON.stringify({ phraseMod: 'Win+Shift' }));
  s = createSettings(file, { phraseMod: 'Control+Alt' });
  assert.equal(s.get().phraseMod, 'Control+Alt');
  assert.deepEqual(PHRASE_MODS, ['Control+Alt', 'Control+Shift', 'Alt+Shift', 'Shift']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('설정 파일에서 바꾼 키를 읽고, 모양이 틀린 것은 버린다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keys-'));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ keys: { snippets: 'Control+Shift+1', quickMemo: 'Control+Alt+F9', toggle: 'Control+Alt+Space', nope: 'Control+Alt+K', quickSave: 3 } }));
  const s = createSettings(file, { keys: {} });
  assert.deepEqual(s.get().keys, { snippets: 'Control+Shift+1', quickMemo: 'Control+Alt+F9' });
  fs.rmSync(dir, { recursive: true, force: true });
});
