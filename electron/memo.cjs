// 빠른 메모 창: 다른 프로그램을 쓰다가 단축키를 누르면 작은 입력 칸만 뜬다.
// 적고 Ctrl + Enter를 누르면 기록으로 저장하고 숨는다. Esc로 닫으면 쓰던 글은 다음에 열 때 그대로 있다.
const { BrowserWindow, screen } = require('electron');
const { releaseWhenIdle } = require('./idle.cjs');

const SIZE = { width: 440, height: 300 };

function createMemo({ page, preload, icon, background, zoom, isQuitting = () => false }) {
  let win = null;

  function make() {
    win = new BrowserWindow({
      ...SIZE,
      minWidth: 320,
      minHeight: 220,
      show: false,
      frame: false,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: '담벼락 빠른 메모',
      icon,
      backgroundColor: background,
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(zoom()));
    // 닫기(Alt + F4 등)를 눌러도 없애지 않고 숨긴다. 쓰던 글이 남는다.
    win.on('close', (e) => {
      if (win.forceClose || isQuitting()) return;
      e.preventDefault();
      win.hide();
    });
    const made = win;
    win.on('closed', () => { if (win === made) win = null; });
    releaseWhenIdle(made, () => { made.forceClose = true; made.destroy(); }); // 10분 넘게 숨어 있으면 없앤다
    win.loadFile(page, { hash: 'memo' });
    return win;
  }

  // 마우스가 있는 화면 가운데쯤에 띄우고, 바로 적을 수 있게 포커스를 준다.
  function open() {
    const w = win && !win.isDestroyed() ? win : make();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const { width, height } = w.getBounds();
    w.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 3), width, height });
    const show = () => {
      w.show();
      w.focus();
      w.webContents.send('memo-open');
    };
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', show);
    else show();
  }

  function hide() {
    if (win && !win.isDestroyed()) win.hide();
  }

  function toggle() {
    if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) hide();
    else open();
  }

  function destroy() {
    if (!win || win.isDestroyed()) return;
    win.forceClose = true;
    win.destroy();
  }

  return { open, hide, toggle, destroy, window: () => win };
}

module.exports = { createMemo };
