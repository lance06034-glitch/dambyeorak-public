const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAutoStart } = require('../electron/auto-start.cjs');

// 바로 가기를 JSON 파일로 흉내 낸다.
const shell = {
  readShortcutLink: (file) => JSON.parse(fs.readFileSync(file, 'utf8')),
  writeShortcutLink: (file, op, options) => {
    if (op === 'create' && fs.existsSync(file)) return false;
    fs.writeFileSync(file, JSON.stringify(options));
    return true;
  },
};

function setup(t, extra = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const appDir = path.join(base, '클로드 폴더', '담벼락');
  const dir = path.join(base, 'Startup');
  return { base, dir, appDir, auto: createAutoStart({ dir, shell, appDir, target: path.join(appDir, 'electron.exe'), platform: 'win32', ...extra }) };
}

test('켜면 바로 가기가 생기고 끄면 없어진다', (t) => {
  const { auto, appDir } = setup(t);
  assert.equal(auto.isOn(), false);
  auto.set(false); // 이미 꺼져 있으면 아무 일도 없다.
  auto.set(true);
  assert.equal(auto.isOn(), true);
  const link = shell.readShortcutLink(auto.file);
  assert.equal(link.args, `"${appDir}"`); // 빈칸이 있는 폴더 이름도 하나로 넘어가야 한다.
  assert.equal(link.cwd, appDir);
  auto.set(true);
  auto.set(false);
  assert.equal(auto.isOn(), false);
  assert.ok(!fs.existsSync(auto.file));
});

test('폴더를 옮기면 꺼진 것으로 보이고, 다시 켜면 새 위치로 바뀐다', (t) => {
  const { base, dir, auto } = setup(t);
  auto.set(true);
  const moved = path.join(base, '새 폴더', '담벼락');
  const later = createAutoStart({ dir, shell, appDir: moved, target: path.join(moved, 'electron.exe'), platform: 'win32' });
  assert.equal(later.isOn(), false);
  later.set(false); // 옮기기 전 것은 건드리지 않는다.
  assert.ok(fs.existsSync(later.file));
  later.set(true);
  assert.equal(later.isOn(), true);
  assert.equal(auto.isOn(), false);
});

test('이름이 같은 다른 바로 가기는 덮어쓰거나 지우지 않는다', (t) => {
  const { dir, auto } = setup(t);
  fs.mkdirSync(dir, { recursive: true });
  const other = JSON.stringify({ target: 'C:\\다른 것\\app.exe', description: '' });
  fs.writeFileSync(auto.file, other);
  assert.equal(auto.isOn(), false);
  assert.throws(() => auto.set(true), /다른 바로 가기/);
  auto.set(false);
  assert.equal(fs.readFileSync(auto.file, 'utf8'), other);
});

test('이름이 비슷한 폴더는 이 담벼락으로 보지 않는다', (t) => {
  const { dir, auto, appDir } = setup(t);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(auto.file, JSON.stringify({ target: path.join(`${appDir}-old`, 'electron.exe') }));
  assert.equal(auto.isOn(), false);
});

test('윈도우가 아니면 쓰지 않는다', (t) => {
  const { auto } = setup(t, { platform: 'linux' });
  assert.equal(auto.available, false);
  assert.throws(() => auto.set(true));
});

test('묶어 낸 담벼락.exe: exe가 든 폴더가 앱 폴더이고, 앱 폴더를 따로 넘기지 않는다', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const home = path.join(base, '다운로드', '담벼락');
  const auto = createAutoStart({ dir: path.join(base, 'Startup'), shell, appDir: home, target: path.join(home, '담벼락.exe'), passHome: false, platform: 'win32' });
  auto.set(true);
  assert.equal(auto.isOn(), true);
  const link = shell.readShortcutLink(auto.file);
  assert.equal(link.target, path.join(home, '담벼락.exe'));
  assert.equal(link.args, '');
  assert.equal(link.cwd, home);
});
