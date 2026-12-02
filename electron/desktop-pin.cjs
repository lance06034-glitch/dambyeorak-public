// 창을 다른 창들 맨 아래(바탕화면 바로 위)에 붙여 두는 부분. 윈도우 전용.
const WM_WINDOWPOSCHANGING = 0x0046;
const HWND_TOP = 0n;
const HWND_BOTTOM = 1n;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const GWLP_HWNDPARENT = -8;
const INSERT_AFTER_OFFSET = 8n; // WINDOWPOS.hwndInsertAfter (64비트)

let api = null;
let loadError = null;
let calling = false; // 창이 여러 개여도 koffi 호출이 겹치지 않도록 함께 쓴다.

function loadApi() {
  if (api || loadError) return api;
  try {
    if (process.platform !== 'win32') throw new Error('윈도우에서만 쓸 수 있습니다.');
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    api = {
      SetWindowPos: user32.func('int __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int cx, int cy, uint32_t flags)'),
      FindWindowW: user32.func('intptr_t __stdcall FindWindowW(str16 cls, str16 name)'),
      SetWindowLongPtrW: user32.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t hwnd, int index, intptr_t value)'),
      WriteMemory: kernel32.func('void __stdcall RtlMoveMemory(uintptr_t dst, const void *src, size_t size)'),
    };
  } catch (err) {
    loadError = err;
  }
  return api;
}

// attachDesktop: 바탕화면의 소유로 둘지. quiet: 앞으로 나올 때 포커스를 가져오지 않을지.
// groupFocused: 함께 움직이는 창 가운데 하나라도 쓰고 있는지.
function createDesktopPin(win, { attachDesktop = true, quiet = false, groupFocused = () => win.isFocused() } = {}) {
  const lib = loadApi();
  if (!lib) {
    return { available: false, error: loadError, setPinned() {}, raise() { if (quiet) win.showInactive(); else { win.show(); win.focus(); } }, sink() {}, isRaised: () => false };
  }

  const hwnd = win.getNativeWindowHandle().readBigInt64LE(0);
  const bottom = Buffer.alloc(8);
  bottom.writeBigInt64LE(HWND_BOTTOM);

  let pinned = false;
  let raised = false;

  // koffi는 호출마다 같은 스택을 쓴다. SetWindowPos가 끝나기 전에 윈도우 메시지를 받아
  // 또 koffi를 부르면 앞선 호출의 메모리(WINDOWPOS)가 깨지므로, 절대 겹쳐 부르지 않는다.
  function native(fn) {
    if (calling || win.isDestroyed()) return;
    calling = true;
    try {
      fn();
    } finally {
      calling = false;
    }
  }

  function place(after) {
    if (calling) {
      setImmediate(() => {
        if (after !== HWND_BOTTOM || (pinned && !raised)) place(after);
      });
      return;
    }
    native(() => lib.SetWindowPos(hwnd, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE));
  }

  // 클릭해서 활성화돼도 위로 올라오지 않게, 위치가 바뀌기 직전에 '맨 아래'로 바꿔 쓴다.
  // 직접 부른 SetWindowPos 안에서는 이미 원하는 위치를 주었으므로 건너뛴다.
  win.hookWindowMessage(WM_WINDOWPOSCHANGING, (_wParam, lParam) => {
    if (!pinned || raised || calling) return;
    const address = lParam.readBigUInt64LE(0);
    if (address !== 0n) native(() => lib.WriteMemory(address + INSERT_AFTER_OFFSET, bottom, 8));
  });

  // 바탕화면 창의 소유로 두면 '바탕화면 보기(Win+D)'를 눌러도 사라지지 않는다.
  function attach(on) {
    if (!attachDesktop) return;
    native(() => {
      const progman = on ? lib.FindWindowW('Progman', null) : 0;
      lib.SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, progman);
    });
  }

  function sink() {
    if (!pinned) return;
    raised = false;
    place(HWND_BOTTOM);
  }

  function raise() {
    raised = true;
    if (!win.isVisible()) {
      if (quiet) win.showInactive();
      else win.show();
    }
    place(HWND_TOP);
    if (!quiet) win.focus();
  }

  function setPinned(value) {
    if (pinned === value) return;
    pinned = value;
    raised = false;
    attach(value);
    if (attachDesktop) win.setSkipTaskbar(value);
    if (value) place(HWND_BOTTOM);
    else raise();
  }

  // 앞으로 꺼낸 직후에 이전 blur가 늦게 도착하기도 해서, 정말 포커스를 잃었을 때만 내린다.
  win.on('blur', () => {
    setTimeout(() => {
      if (!win.isDestroyed() && !groupFocused()) sink();
    }, 60);
  });

  return { available: true, error: null, setPinned, raise, sink, isRaised: () => raised };
}

module.exports = { createDesktopPin };
