const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLaunchers, MARK } = require('../electron/launchers.cjs');

// 바로 가기를 JSON 파일로 흉내 낸다.
const shell = {
  readShortcutLink: (file) => JSON.parse(fs.readFileSync(file, 'utf8')),
  writeShortcutLink: (file, op, options) => {
    if (op === 'create' && fs.existsSync(file)) return false;
    if (op === 'replace' && !fs.existsSync(file)) return false;
    fs.writeFileSync(file, JSON.stringify(options));
    return true;
  },
};

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '바로가기 '));
  const home = path.join(dir, '담벼락');
  fs.mkdirSync(home);
  const places = { desktop: path.join(dir, 'desktop'), startMenu: path.join(dir, 'start', 'Programs') };
  fs.mkdirSync(places.desktop);
  const icon = path.join(home, 'icon.ico');
  fs.writeFileSync(icon, 'ico');
  const make = (appDir = home, passHome = false) => createLaunchers({ shell, target: path.join(appDir, '담벼락.exe'), appDir, passHome, icon, places, platform: 'win32' });
  return { dir, home, places, icon, make };
}

test('makes desktop and start menu shortcuts to this folder', () => {
  const { home, places, icon, make } = setup();
  const l = make();
  assert.deepEqual(l.status(), { available: true, desktop: false, startMenu: false });
  assert.equal(l.make('desktop'), 'made');
  assert.equal(l.make('startMenu'), 'made'); // 시작 메뉴 폴더가 없어도 만든다
  assert.deepEqual(l.status(), { available: true, desktop: true, startMenu: true });
  const link = JSON.parse(fs.readFileSync(path.join(places.desktop, '담벼락.lnk'), 'utf8'));
  assert.equal(link.target, path.join(home, '담벼락.exe'));
  assert.equal(link.args, '');
  assert.equal(link.cwd, home);
  assert.equal(link.description, MARK);
  assert.equal(link.icon, icon);
  assert.equal(l.make('desktop'), 'same');
});

test('dev app passes the app folder like auto start', () => {
  const { home, places, make } = setup();
  make(home, true).make('desktop');
  assert.equal(JSON.parse(fs.readFileSync(path.join(places.desktop, '담벼락.lnk'), 'utf8')).args, `"${home}"`);
});

test('moved folder: our old shortcut is fixed, someone else\'s is kept', () => {
  const { dir, places, make } = setup();
  make().make('desktop');
  const moved = path.join(dir, '옮긴 곳', '담벼락');
  fs.mkdirSync(moved, { recursive: true });
  const l2 = make(moved);
  assert.equal(l2.status().desktop, false);
  assert.equal(l2.make('desktop'), 'moved');
  assert.equal(l2.status().desktop, true);

  const other = path.join(places.startMenu, '담벼락.lnk');
  fs.mkdirSync(places.startMenu, { recursive: true });
  fs.writeFileSync(other, JSON.stringify({ target: 'C:\\다른\\프로그램.exe', description: '남의 것' }));
  assert.throws(() => l2.make('startMenu'), /이름이 같은 다른 바로 가기/);
  assert.equal(JSON.parse(fs.readFileSync(other, 'utf8')).description, '남의 것');
});

test('unknown place and other systems', () => {
  const { make, home, places } = setup();
  assert.throws(() => make().make('../../x'), /알 수 없는 곳/);
  const mac = createLaunchers({ shell, target: '/x', appDir: home, places, platform: 'darwin' });
  assert.deepEqual(mac.status(), { available: false, desktop: false, startMenu: false });
  assert.throws(() => mac.make('desktop'), /만들 수 없습니다/);
});
