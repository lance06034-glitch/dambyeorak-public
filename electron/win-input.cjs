// 문구 상자에서 고른 글을 쓰던 프로그램에 바로 붙여 넣는 부분(윈도우 전용).
// 문구 창을 열기 전에 앞에 있던 창을 기억해 두었다가, 고르면 그 창을 다시 앞으로 하고 Ctrl + V를 보낸다.
let api = null;
let loadError = null;

function load() {
  if (api || loadError) return api;
  try {
    if (process.platform !== 'win32') throw new Error('윈도우에서만 됩니다.');
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    api = {
      GetForegroundWindow: user32.func('intptr_t __stdcall GetForegroundWindow()'),
      SetForegroundWindow: user32.func('int __stdcall SetForegroundWindow(intptr_t hwnd)'),
      IsWindow: user32.func('int __stdcall IsWindow(intptr_t hwnd)'),
      keybd_event: user32.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)'),
    };
  } catch (err) {
    loadError = err;
  }
  return api;
}

const VK_CONTROL = 0x11;
const VK_SHIFT = 0x10;
const VK_MENU = 0x12;
const VK_V = 0x56;
const KEYUP = 0x0002;

const available = () => Boolean(load());

// 지금 앞에 있는 창(없으면 0)
function foreground() {
  const lib = load();
  return lib ? Number(lib.GetForegroundWindow()) : 0;
}

// 기억해 둔 창을 앞으로 하고 Ctrl + V를 보낸다. 창이 없어졌으면 false
async function pasteInto(hwnd, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const lib = load();
  if (!lib || !hwnd || !lib.IsWindow(hwnd)) return false;
  lib.SetForegroundWindow(hwnd);
  await wait(120);
  // 단축키를 누르던 Alt·Shift가 남아 있으면 다른 동작이 되므로 먼저 뗀다.
  for (const vk of [VK_MENU, VK_SHIFT]) lib.keybd_event(vk, 0, KEYUP, 0);
  lib.keybd_event(VK_CONTROL, 0, 0, 0);
  lib.keybd_event(VK_V, 0, 0, 0);
  lib.keybd_event(VK_V, 0, KEYUP, 0);
  lib.keybd_event(VK_CONTROL, 0, KEYUP, 0);
  return true;
}

module.exports = { available, foreground, pasteInto };
