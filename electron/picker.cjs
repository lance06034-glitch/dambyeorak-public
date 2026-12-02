// 문구 상자 창: 어느 프로그램에서든 단축키를 누르면 뜨고, 고르면 쓰던 곳에 붙여 넣고 사라진다.
const { BrowserWindow, screen } = require('electron');
const { releaseWhenIdle } = require('./idle.cjs');
const input = require('./win-input.cjs');

const SIZE = { width: 460, height: 440 };

function createPicker({ page, preload, icon, background, zoom, isQuitting = () => false }) {
  let win = null;
  let target = 0; // 문구 창을 열기 전에 앞에 있던 창

  function make() {
    win = new BrowserWindow({
      ...SIZE,
      minWidth: 340,
      minHeight: 300,
      show: false,
      frame: false,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: '담벼락 문구 상자',
      icon,
      backgroundColor: background,
      webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(zoom()));
    win.on('close', (e) => {
      if (win.forceClose || isQuitting()) return;
      e.preventDefault();
      win.hide();
    });
    win.on('blur', () => { if (win && !win.isDestroyed() && win.isVisible()) win.hide(); }); // 다른 곳을 누르면 닫는다.
    const made = win;
    win.on('closed', () => { if (win === made) win = null; });
    releaseWhenIdle(made, () => { made.forceClose = true; made.destroy(); }); // 10분 넘게 숨어 있으면 없앤다
    win.loadFile(page, { hash: 'snippets' });
    return win;
  }

  // fill: 문구 숫자 키로 열 때 바로 채우기 칸을 띄울 문구
  function open(fill = null) {
    const w = win && !win.isDestroyed() ? win : make();
    if (!w.isVisible()) target = input.foreground();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const { width, height } = w.getBounds();
    w.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 3), width, height });
    const show = () => {
      w.show();
      w.focus();
      w.webContents.send('snippets-open', { canPaste: input.available() && Boolean(target), fill: typeof fill === 'string' ? fill : null });
    };
    if (w.webContents.isLoading()) w.webContents.once('did-finish-load', show);
    else show();
  }

  function hide() {
    if (win && !win.isDestroyed()) win.hide();
  }

  function toggle() {
    if (win && !win.isDestroyed() && win.isVisible()) hide();
    else open();
  }

  // 창을 숨기고 기억해 둔 창에 붙여 넣는다. 붙여 넣을 곳이 없으면 false(클립보드에는 들어 있다).
  async function pasteBack() {
    hide();
    const to = target;
    target = 0;
    return input.pasteInto(to);
  }

  function destroy() {
    if (!win || win.isDestroyed()) return;
    win.forceClose = true;
    win.destroy();
  }

  return { open: () => open(), openFill: (id) => open(id), hide, toggle, pasteBack, destroy, window: () => win };
}

module.exports = { createPicker };
