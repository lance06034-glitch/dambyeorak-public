// 바탕화면·시작 메뉴에 담벼락 바로 가기 만들기. 이름이 같은 남의 바로 가기는 덮어쓰지 않는다.
const fs = require('node:fs');
const path = require('node:path');

const FILE = '담벼락.lnk';
const MARK = '담벼락 - 교사용 바탕화면 달력·기록'; // 이 앱이 만든 바로 가기라는 표시
const NAMES = { desktop: '바탕화면', startMenu: '시작 메뉴' };

// places: { desktop: 폴더, startMenu: 폴더 }, target·appDir·passHome은 자동 시작(auto-start.cjs)과 같은 뜻
function createLaunchers({ shell, target, appDir, passHome = true, icon = null, places, platform = process.platform }) {
  const available = platform === 'win32';
  const home = path.resolve(appDir);

  const fileOf = (where) => {
    if (!Object.hasOwn(NAMES, where) || !places[where]) throw new Error('알 수 없는 곳입니다.');
    return path.join(places[where], FILE);
  };
  const read = (file) => {
    try {
      return shell.readShortcutLink(file);
    } catch {
      return null;
    }
  };
  // 지금 이 폴더의 담벼락을 켜는 바로 가기인지(폴더를 옮겼으면 아님)
  const startsThis = (link) => Boolean(link?.target) && path.resolve(link.target).toLowerCase().startsWith((home + path.sep).toLowerCase());
  const has = (where) => available && startsThis(read(fileOf(where)));

  function status() {
    return { available, desktop: has('desktop'), startMenu: has('startMenu') };
  }

  // 'made' 새로 만듦, 'moved' 옮긴 폴더로 고침, 'same' 이미 있음
  function make(where) {
    if (!available) throw new Error('이 PC에서는 바로 가기를 만들 수 없습니다.');
    const file = fileOf(where);
    const link = read(file);
    if (startsThis(link)) return 'same';
    const taken = fs.existsSync(file);
    if (taken && link?.description !== MARK) throw new Error(`${NAMES[where]}에 이름이 같은 다른 바로 가기(담벼락)가 있어 만들지 않았습니다. 그것을 지우고 다시 눌러 주세요.`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const options = { target, args: passHome ? `"${home}"` : '', cwd: home, description: MARK };
    if (icon && fs.existsSync(icon)) Object.assign(options, { icon, iconIndex: 0 });
    const done = shell.writeShortcutLink(file, taken ? 'replace' : 'create', options);
    if (!done || !startsThis(read(file))) throw new Error(`${NAMES[where]}에 바로 가기를 만들지 못했습니다.`);
    return taken ? 'moved' : 'made';
  }

  return { available, status, make, fileOf };
}

module.exports = { createLaunchers, MARK, NAMES };
