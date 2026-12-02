// 즐겨찾기만 따로 떼어 둔 작은 창. 담벼락 왼쪽 가장자리에 놓으면 다시 붙고,
// 어느 모니터든 왼쪽·오른쪽 끝에 놓으면 그 끝에 위아래로 꽉 차게 붙는다.
// 끝에 붙인 뒤 '숨기기'를 켜면 평소에는 얇은 띠만 남고, 마우스를 대면 다른 창들 위로 나온다.
const { BrowserWindow, screen } = require('electron');
const { fit, nearDock } = require('./placement.cjs');
const { createDesktopPin } = require('./desktop-pin.cjs');

const MIN = { width: 180, height: 160 };
const SIZE = { width: 240, height: 420 };
const SNAP = 32; // 창이 화면 끝에서 이만큼 안쪽까지 오거나 끝을 넘으면 붙인다.
const SNAP_CURSOR = 16; // 끄는 마우스가 화면 끝에서 이만큼 안이면 붙인다.
const STRIP = 6; // 숨겨 두었을 때 화면에 보이는 띠의 너비
const OS_MIN = 32; // 윈도우가 허락하는 가장 좁은 창 너비. 나머지는 화면 밖으로 내보낸다.
const EDGE_WIDTH = { min: 180, max: 420 };
const HIDE_AFTER = 700; // 마우스가 떠난 뒤 숨기기까지(ms)
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const overlaps = (r, d) => d.x < r.x + r.width && d.x + d.width > r.x && d.y < r.y + r.height && d.y + d.height > r.y;

// 놓은 자리가 어느 화면의 왼쪽·오른쪽 끝인지. 마우스가 끝에 닿았거나, 창이 끝 가까이 오거나 끝을 넘었으면 그 끝. 아니면 null
function edgeAt(b, c = null) {
  if (c) {
    const d = screen.getDisplayNearestPoint(c);
    const a = d.workArea;
    if (c.y >= a.y && c.y < a.y + a.height) {
      if (c.x - a.x <= SNAP_CURSOR) return { edge: 'left', display: d };
      if (a.x + a.width - 1 - c.x <= SNAP_CURSOR) return { edge: 'right', display: d };
    }
  }
  const display = screen.getDisplayMatching(b);
  const a = display.workArea;
  if (b.x <= a.x + SNAP) return { edge: 'left', display };
  if (b.x + b.width >= a.x + a.width - SNAP) return { edge: 'right', display };
  return null;
}

// 화면 끝에 붙었을 때의 자리. 그 화면이 없어졌으면 지금 자리에 맞는 화면을 쓴다.
// strip은 숨겨 둔 띠: 창은 32px보다 좁아지지 않으므로 화면 밖으로 내보내 6px만 보이게 한다.
// 바깥에 다른 모니터나 작업 표시줄이 있어 내보낼 수 없으면 안쪽에 둔다. bar: 띠가 창의 어느 쪽에 보이는지
function edgeBounds({ edge, displayId, width }, fallback) {
  const display = screen.getAllDisplays().find((d) => d.id === displayId) ?? screen.getDisplayMatching(fallback);
  const a = display.workArea;
  const w = Math.round(clamp(width ?? SIZE.width, EDGE_WIDTH.min, Math.min(EDGE_WIDTH.max, a.width)));
  const out = OS_MIN - STRIP;
  const spill = edge === 'left' ? { x: a.x - out, y: a.y, width: out, height: a.height } : { x: a.x + a.width, y: a.y, width: out, height: a.height };
  const blocked = screen.getAllDisplays().some((d) => overlaps(spill, d.bounds));
  const strip = blocked
    ? { x: edge === 'left' ? a.x : a.x + a.width - OS_MIN, y: a.y, width: OS_MIN, height: a.height, bar: edge }
    : { x: edge === 'left' ? a.x - out : a.x + a.width - STRIP, y: a.y, width: OS_MIN, height: a.height, bar: edge === 'left' ? 'right' : 'left' };
  return {
    displayId: display.id,
    full: { x: edge === 'left' ? a.x : a.x + a.width - w, y: a.y, width: w, height: a.height },
    strip,
    // 마우스를 대면 펼칠 곳: 화면 안에 보이는 띠
    zone: { x: edge === 'left' ? a.x : a.x + a.width - STRIP, y: a.y, width: STRIP, height: a.height },
  };
}

// hash·title·size: 즐겨찾기 말고 다른 기능(문구, 파일함 등)을 떼어 둘 때도 같은 창을 쓴다.
function createFloat({ parent, bounds, edge: startEdge = null, hash = 'bookmarks', title = '담벼락 즐겨찾기', size = SIZE, page, preload, icon, background, zoom, pinned, groupFocused, onDock, onSave, onSaveEdge = () => {}, onHint, isQuitting }) {
  const onScreen = (b) => fit(b, screen.getDisplayMatching(b).workArea, MIN);
  let free = onScreen({ ...size, ...bounds }); // 끝에 붙기 전의 크기와 자리
  let edge = startEdge && ['left', 'right'].includes(startEdge.edge) ? { ...startEdge, auto: startEdge.auto === true } : null; // { edge, displayId, width, auto }
  let collapsed = false;
  const win = new BrowserWindow({
    ...(edge ? edgeBounds(edge, free).full : free),
    parent, // 담벼락과 겹쳐도 항상 그 위에 보이고, 함께 앞뒤로 움직인다.
    minWidth: MIN.width,
    minHeight: MIN.height,
    frame: false,
    show: false,
    fullscreenable: false,
    maximizable: false, // 끌다가 화면 가장자리에 붙어 커지지 않게
    minimizable: false,
    skipTaskbar: true,
    title,
    icon,
    backgroundColor: background,
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  const pin = createDesktopPin(win, { attachDesktop: false, quiet: true, groupFocused });
  const alive = () => !win.isDestroyed();
  let dragging = false;
  let follow = null;
  let refitTimer = null;
  let poll = null;
  let outSince = 0;
  let busy = false; // 즐겨찾기 창에서 추가·고치기 칸이 열려 있음

  const near = () => alive() && !parent.isDestroyed() && nearDock(win.getBounds(), parent.getBounds());
  const send = (channel, value) => { if (alive()) win.webContents.send(channel, value); };
  let bar = 'left'; // 숨겨 둔 띠가 창의 어느 쪽에 보이는지
  const sendState = () => send('edge-state', { edge: edge?.edge ?? null, auto: Boolean(edge?.auto), collapsed, bar });
  const hint = () => {
    const toMain = near();
    onHint(toMain);
    send('edge-hint', toMain ? null : edgeAt(win.getBounds(), screen.getCursorScreenPoint())?.edge ?? null);
  };
  const saveEdge = () => onSaveEdge(edge ? { edge: edge.edge, displayId: edge.displayId, width: edge.width, auto: edge.auto } : null);

  // 화면 끝 자리로 옮긴다. 숨겨 둔 때는 띠만 남긴다.
  function applyEdge() {
    if (!alive() || !edge) return;
    const place = edgeBounds(edge, win.getBounds());
    edge.displayId = place.displayId;
    edge.width = place.full.width;
    if (collapsed) {
      const { bar: side, ...rect } = place.strip;
      bar = side;
      win.setMinimumSize(1, MIN.height);
      win.setBounds(rect);
      win.setIgnoreMouseEvents(true); // 숨긴 띠는 클릭을 가로채지 않는다(아래 프로그램이 그대로 눌린다).
    } else {
      win.setIgnoreMouseEvents(false);
      win.setBounds(place.full);
      win.setMinimumSize(MIN.width, MIN.height);
    }
    sendState();
  }

  // 숨기기를 켜면 바탕화면 고정에서 빼고 다른 창들 위에 둔다(띠와 펼친 창이 가려지지 않게).
  // 담벼락에 딸린 창으로 두면 바탕화면에 고정된 담벼락이 맨 아래로 갈 때 함께 끌려가 '늘 위'가 풀린다. 그동안은 따로 둔다.
  function startAuto() {
    pin.setPinned(false);
    if (win.getParentWindow()) win.setParentWindow(null);
    win.setAlwaysOnTop(true, 'floating');
    collapsed = true;
    applyEdge();
    if (!poll) poll = setInterval(tick, 120);
  }
  function stopAuto() {
    if (poll) clearInterval(poll);
    poll = null;
    outSince = 0;
    collapsed = false;
    if (alive()) {
      win.setIgnoreMouseEvents(false);
      win.setAlwaysOnTop(false);
      if (!parent.isDestroyed() && !win.getParentWindow()) win.setParentWindow(parent);
    }
  }

  // 마우스가 띠에 닿으면 펼치고, 떠난 뒤 잠시 지나면 다시 숨긴다.
  // 즐겨찾기를 추가하거나 고치는 중(busy)에는 숨기지 않는다. 숨길 때 포커스를 쥐고 있으면 돌려준다.
  function tick() {
    if (!alive() || !edge?.auto || dragging || !win.isVisible()) return;
    const c = screen.getCursorScreenPoint();
    const b = win.getBounds();
    if (collapsed) {
      const z = edgeBounds(edge, b).zone;
      if (c.x >= z.x - 1 && c.x <= z.x + z.width && c.y >= z.y && c.y < z.y + z.height) {
        collapsed = false;
        outSince = 0;
        applyEdge();
        win.showInactive();
      }
      return;
    }
    const inside = c.x >= b.x - 1 && c.x <= b.x + b.width && c.y >= b.y && c.y < b.y + b.height;
    if (inside || busy) {
      outSince = 0;
      return;
    }
    if (!outSince) outSince = Date.now();
    else if (Date.now() - outSince > HIDE_AFTER) {
      collapsed = true;
      outSince = 0;
      if (win.isFocused()) win.blur();
      applyEdge();
    }
  }

  // 화면 끝에 붙인다. side가 없으면 지금 자리에서 가까운 쪽
  function snap(side, display = screen.getDisplayMatching(win.getBounds())) {
    const b = win.getBounds();
    if (!edge) free = b;
    const a = display.workArea;
    const at = side ?? (b.x + b.width / 2 < a.x + a.width / 2 ? 'left' : 'right');
    edge = { edge: at, displayId: display.id, width: edge?.width ?? b.width, auto: edge?.auto ?? false };
    collapsed = false;
    applyEdge();
    if (edge.auto) startAuto();
    saveEdge();
    onSave(free);
  }

  // 끝에서 뗀다. at이 있으면 그 자리에, 없으면 붙이기 전 자리에 원래 크기로 둔다.
  function release(at = null) {
    if (!edge || !alive()) return;
    const wasAuto = edge.auto;
    stopAuto();
    edge = null;
    win.setMinimumSize(MIN.width, MIN.height);
    free = onScreen({ ...free, ...(at ? { x: at.x, y: at.y } : {}) });
    win.setBounds(free);
    if (wasAuto) pin.setPinned(pinned());
    saveEdge();
    onSave(free);
    sendState();
  }

  function setAuto(on) {
    if (!edge || !alive()) return;
    edge.auto = Boolean(on);
    if (edge.auto) startAuto();
    else {
      stopAuto();
      applyEdge();
      pin.setPinned(pinned());
    }
    saveEdge();
  }

  // 윈도우가 이 창의 이동·닫기를 처리하는 도중에 창을 없애면 앱이 죽는다. 처리가 끝난 뒤에 붙인다.
  function dockSoon() {
    setImmediate(() => { if (alive()) onDock(); });
  }

  // 사용자가 놓은 자리에서 담벼락에 붙일지, 화면 끝에 붙일지, 그 자리에 둘지 정한다.
  function drop() {
    dragging = false;
    if (follow) clearInterval(follow.timer);
    follow = null;
    onHint(false);
    send('edge-hint', null);
    if (!alive()) return;
    if (near()) {
      dockSoon();
      return;
    }
    const b = win.getBounds();
    const at = edgeAt(b, screen.getCursorScreenPoint());
    if (at) snap(at.edge, at.display);
    else if (edge) release(b);
    else {
      free = b;
      onSave(b);
    }
  }

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('did-finish-load', () => {
    win.webContents.setZoomFactor(zoom());
    sendState();
  });
  win.on('will-move', () => { dragging = true; });
  win.on('move', () => { if (dragging) hint(); });
  win.on('moved', drop);
  win.on('resized', () => {
    if (!edge) {
      free = win.getBounds();
      onSave(free);
      return;
    }
    // 끝에 붙은 채 너비만 바꿀 수 있다. 위아래와 끝은 다시 맞춘다.
    if (!collapsed) edge.width = win.getBounds().width;
    applyEdge();
    saveEdge();
  });
  win.on('close', (e) => {
    if (isQuitting() || parent.isDestroyed()) return;
    e.preventDefault(); // 닫으면 없어지지 않고 담벼락에 붙는다.
    dockSoon();
  });
  const refit = () => {
    clearTimeout(refitTimer);
    refitTimer = setTimeout(() => {
      if (!alive()) return;
      if (edge) applyEdge();
      else win.setBounds(onScreen(win.getBounds()));
    }, 700);
  };
  screen.on('display-metrics-changed', refit);
  screen.on('display-removed', refit);
  screen.on('display-added', refit);
  win.on('closed', () => {
    clearTimeout(refitTimer);
    if (follow) clearInterval(follow.timer);
    if (poll) clearInterval(poll);
    screen.off('display-metrics-changed', refit);
    screen.off('display-removed', refit);
    screen.off('display-added', refit);
  });
  win.once('ready-to-show', () => {
    if (parent.isDestroyed() || !parent.isVisible()) return;
    win.showInactive();
    if (edge?.auto) startAuto();
    else pin.setPinned(pinned());
  });
  win.loadFile(page, { hash });

  return {
    win,
    pin,
    drop,
    // 떼어 내면서 잡고 있는 동안 마우스를 따라간다. 떼는 신호를 놓쳐도 멈추도록 시간 제한을 둔다.
    follow() {
      const from = screen.getCursorScreenPoint();
      const b = win.getBounds();
      const began = Date.now();
      follow = {
        timer: setInterval(() => {
          if (!alive() || Date.now() - began > 60000) {
            drop();
            return;
          }
          const now = screen.getCursorScreenPoint();
          win.setBounds({ ...b, x: b.x + now.x - from.x, y: b.y + now.y - from.y });
          hint();
        }, 16),
      };
    },
    // 화면 끝: 'state'(지금 상태만) | 'snap' | 'snap-left' | 'snap-right' | 'release' | 'auto-on' | 'auto-off'
    setEdge(action) {
      if (action === 'snap') snap();
      else if (action === 'snap-left') snap('left');
      else if (action === 'snap-right') snap('right');
      else if (action === 'release') release();
      else if (action === 'auto-on') setAuto(true);
      else if (action === 'auto-off') setAuto(false);
      else if (action === 'busy') busy = true;
      else if (action === 'idle') busy = false;
    },
    edgeState: () => ({ edge: edge?.edge ?? null, auto: Boolean(edge?.auto), collapsed, bar }),
    // 숨기기를 켠 동안은 바탕화면 고정·앞으로·뒤로를 따르지 않는다(맨 아래로 가면 띠가 가려진다).
    setPinned(value) { if (!edge?.auto) pin.setPinned(value); },
    raise() { if (!edge?.auto) pin.raise(); },
    sink() { if (!edge?.auto) pin.sink(); },
    // 담벼락이 다시 보일 때 함께 보인다.
    show() {
      if (!alive() || win.isVisible()) return;
      win.showInactive();
      if (!edge?.auto) pin.setPinned(pinned());
    },
    destroy() {
      if (follow) clearInterval(follow.timer);
      follow = null;
      if (poll) clearInterval(poll);
      poll = null;
      if (alive()) win.destroy();
    },
  };
}

module.exports = { createFloat, SIZE, edgeAt, edgeBounds };
