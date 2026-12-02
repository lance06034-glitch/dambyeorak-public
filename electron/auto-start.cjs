// 윈도우를 켜면 담벼락도 켜지게 하는 부분. '시작프로그램' 폴더에 바로 가기를 둔다.
// 다른 프로그램의 바로 가기는 덮어쓰거나 지우지 않는다.
const fs = require('node:fs');
const path = require('node:path');

const FILE = '담벼락.lnk';
const MARK = '담벼락 자동 시작'; // 이 앱이 만든 바로 가기라는 표시

// appDir: 앱이 든 폴더(바로 가기의 대상이 이 안에 있으면 '이 앱'으로 본다), passHome: 대상 뒤에 앱 폴더를 넘길지
// 개발용(electron.exe + 앱 폴더)은 passHome = true, 묶어 낸 담벼락.exe는 false(앱이 exe 옆 resources\app에 들어 있음)
function createAutoStart({ dir, shell, target, appDir, args = [], passHome = true, platform = process.platform }) {
  const file = path.join(dir, FILE);
  const home = path.resolve(appDir);
  const available = platform === 'win32';

  function read() {
    try {
      return shell.readShortcutLink(file);
    } catch {
      return null;
    }
  }

  // 지금 이 폴더의 담벼락을 켜는 바로 가기인지
  const startsThis = (link) => Boolean(link?.target) && path.resolve(link.target).toLowerCase().startsWith((home + path.sep).toLowerCase());
  const isOn = () => available && startsThis(read());

  function set(value) {
    if (!available) throw new Error('이 PC에서는 자동 시작을 쓸 수 없습니다.');
    const link = read();
    if (value === startsThis(link)) return;
    if (!value) {
      fs.unlinkSync(file); // 바로 가기만 없앤다. 앱과 기록은 그대로다.
      return;
    }
    const taken = fs.existsSync(file);
    // 폴더를 옮기기 전에 만든 것이면 새 위치로 바꾼다.
    if (taken && link?.description !== MARK) throw new Error('시작프로그램 폴더에 이름이 같은 다른 바로 가기가 있어 켜지 못했습니다.');
    fs.mkdirSync(dir, { recursive: true });
    const made = shell.writeShortcutLink(file, taken ? 'replace' : 'create', {
      target,
      args: [...(passHome ? [`"${home}"`] : []), ...args].join(' '),
      cwd: home,
      description: MARK,
    });
    if (!made || !isOn()) throw new Error('자동 시작을 켜지 못했습니다.');
  }

  return { available, file, isOn, set };
}

module.exports = { createAutoStart };
