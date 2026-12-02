// 창을 화면 비율에 맞춰 놓고, 옮기기·크기 조절·해상도 변경을 따라가는 부분.
const { screen } = require('electron');
const { LAYOUTS, MIN, fit, toRatio, fromRatio, afterMove, resize } = require('./placement.cjs');

const SETTLE = 400;
const LOCKED = '위치와 크기가 고정되어 있습니다. 고정을 끄면 바꿀 수 있습니다.';
const near = (a, b) => ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 4);
const sameArea = (a, b) => ['x', 'y', 'width', 'height'].every((k) => a[k] === b[k]);

function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// 저장해 둔 위치로 처음 놓을 화면과 비율을 정한다.
function initialPlace(saved, oldBounds) {
  const displays = screen.getAllDisplays();
  if (saved) {
    const byId = displays.find((d) => d.id === saved.displayId);
    const byArea = saved.area && displays.map((d) => [overlap(d.workArea, saved.area), d]).sort((a, b) => b[0] - a[0])[0];
    const display = byId || (byArea && byArea[0] > 0 ? byArea[1] : screen.getPrimaryDisplay());
    return { display, ratio: saved.ratio };
  }
  if (oldBounds) {
    const display = screen.getDisplayMatching(oldBounds);
    return { display, ratio: toRatio(fit(oldBounds, display.workArea), display.workArea) };
  }
  return { display: screen.getPrimaryDisplay(), ratio: LAYOUTS['right-wide'] };
}

// drawer: 왼쪽으로 더 늘려 보여 줄 너비. 화면 왼쪽에 자리가 있는 만큼만 늘린다.
function createPlacer(win, start, save, drawer = 0) {
  let displayId = start.display.id;
  let area = start.display.workArea;
  let ratio = start.ratio;
  let lastSize = fromRatio(ratio, area);
  let dragging = false;
  let applySeq = 0;
  let applying = false;
  let settleTimer = null;
  let grip = null;
  let locked = false; // 고정하면 사용자가 옮기거나 크기를 바꿀 수 없다.
  let lockedMax = false;
  let grown = 0; // 지금 왼쪽으로 늘어나 있는 너비. 저장하는 비율에는 넣지 않는다.

  const alive = () => !win.isDestroyed();
  const isFree = () => alive() && !win.isMaximized() && !win.isMinimized() && !win.isFullScreen();
  const currentDisplay = () => screen.getAllDisplays().find((d) => d.id === displayId);

  function expand(base) {
    const by = Math.round(Math.max(0, Math.min(drawer, base.x - area.x)));
    return { ...base, x: base.x - by, width: base.width + by };
  }
  const baseOf = (b) => ({ ...b, x: b.x + grown, width: b.width - grown });

  function remember() {
    save({ displayId, area, ratio });
  }

  // 배율이 다른 화면으로 옮기면 윈도우가 크기를 한 번 더 바꾸므로, 맞을 때까지 다시 놓는다.
  function apply(base) {
    const mine = ++applySeq;
    const target = expand(base);
    applying = true;
    grown = base.x - target.x;
    lastSize = { width: base.width, height: base.height };
    win.setBounds(target);
    let tries = 0;
    const check = () => {
      if (!alive() || mine !== applySeq) return;
      if (!near(win.getBounds(), target) && isFree() && tries++ < 4) {
        win.setBounds(target);
        setTimeout(check, 120);
      } else {
        const b = baseOf(win.getBounds());
        lastSize = { width: b.width, height: b.height };
        setTimeout(() => { if (mine === applySeq) applying = false; }, SETTLE + 200);
      }
    };
    setTimeout(check, 80);
  }

  function place(nextDisplay, nextRatio) {
    displayId = nextDisplay.id;
    area = nextDisplay.workArea;
    ratio = nextRatio;
    remember();
    if (win.isMaximized()) win.unmaximize();
    apply(fromRatio(ratio, area));
  }

  // 사용자가 옮기거나 크기를 바꾼 뒤 조용해지면 비율을 새로 적는다.
  function settle() {
    if (!isFree() || dragging || grip || applying) return;
    if (locked) {
      // 단축키나 다른 프로그램이 움직였으면 고정한 자리로 되돌린다.
      const here = currentDisplay();
      if (!here || !sameArea(here.workArea, area)) refit();
      else if (!near(win.getBounds(), expand(fromRatio(ratio, area)))) apply(fromRatio(ratio, area));
      return;
    }
    const b = baseOf(win.getBounds());
    const display = screen.getDisplayMatching(win.getBounds());
    if (display.id === displayId && !sameArea(display.workArea, area)) {
      refit(); // 해상도나 배율이 바뀌면서 윈도우가 창을 움직인 경우
      return;
    }
    const next = afterMove({ ratio, lastSize, bounds: b, area: display.workArea, sameDisplay: display.id === displayId });
    displayId = display.id;
    area = display.workArea;
    ratio = next;
    remember();
    const target = fromRatio(ratio, area);
    if (!near(win.getBounds(), expand(target))) apply(target);
    else lastSize = { width: b.width, height: b.height };
  }

  function soon() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, SETTLE);
  }

  // 해상도·배율·모니터 구성이 바뀌었을 때 같은 비율로 다시 놓는다.
  let refitTimer = null;
  function refit() {
    clearTimeout(refitTimer);
    refitTimer = setTimeout(() => {
      if (!alive()) return;
      const display = currentDisplay() || screen.getPrimaryDisplay();
      if (display.id === displayId && sameArea(display.workArea, area) && overlap(win.getBounds(), area) > 0) return;
      displayId = display.id;
      area = display.workArea;
      remember();
      if (isFree()) apply(fromRatio(ratio, area));
    }, 500);
  }

  // 사용자가 직접 잡으면 진행 중이던 자동 배치는 그만둔다.
  const grab = (e) => {
    if (locked) {
      e.preventDefault();
      return;
    }
    dragging = true;
    applySeq++;
    applying = false;
  };
  win.on('will-move', grab);
  win.on('will-resize', grab);
  win.on('moved', () => { dragging = false; soon(); });
  win.on('resized', () => { dragging = false; soon(); });
  win.on('move', soon);
  win.on('resize', soon);
  // 고정한 동안 최대화 상태가 바뀌면 되돌린다.
  const keepMax = () => {
    setImmediate(() => {
      if (!locked || !alive() || win.isMinimized() || win.isMaximized() === lockedMax) return;
      if (lockedMax) win.maximize();
      else win.unmaximize();
    });
  };
  win.on('maximize', keepMax);
  win.on('unmaximize', keepMax);
  screen.on('display-metrics-changed', refit);
  screen.on('display-removed', refit);
  win.on('closed', () => {
    clearTimeout(settleTimer);
    clearTimeout(refitTimer);
    clearInterval(grip?.timer);
    screen.off('display-metrics-changed', refit);
    screen.off('display-removed', refit);
  });

  function assertUnlocked() {
    if (locked) throw new Error(LOCKED);
  }

  return {
    first: () => apply(fromRatio(ratio, area)),
    assertUnlocked,
    setLocked(value) {
      if (locked === value || !alive()) return;
      if (value) {
        // 방금 옮긴 자리를 먼저 적어 두고 그 자리에서 잠근다.
        this.gripEnd();
        clearTimeout(settleTimer);
        settle();
        lockedMax = win.isMaximized();
      }
      locked = value;
      win.setMaximizable(!value); // 화면 가장자리에 붙이기(Win + 화살표)도 함께 막는다.
    },
    setDrawer(width) {
      if (drawer === width || !alive()) return;
      if (!locked) {
        clearTimeout(settleTimer);
        settle(); // 방금 옮긴 자리를 먼저 적는다.
      }
      drawer = width;
      if (isFree()) apply(fromRatio(ratio, area));
    },
    layout(name) {
      assertUnlocked();
      if (!Object.hasOwn(LAYOUTS, name)) throw new Error('창 배치가 올바르지 않습니다.');
      place(currentDisplay() || screen.getPrimaryDisplay(), LAYOUTS[name]);
    },
    nextDisplay() {
      assertUnlocked();
      const displays = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
      if (displays.length < 2) throw new Error('연결된 화면이 하나뿐입니다.');
      const here = win.isMaximized() ? screen.getDisplayMatching(win.getBounds()).id : displayId;
      const maximized = win.isMaximized();
      place(displays[(displays.findIndex((d) => d.id === here) + 1) % displays.length], ratio);
      if (maximized) setTimeout(() => alive() && win.maximize(), 700);
    },
    currentLayout() {
      const hit = Object.entries(LAYOUTS).find(([, r]) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(r[k] - ratio[k]) < 0.01));
      return hit ? hit[0] : null;
    },
    // 창 안쪽 손잡이로 크기 조절: 마우스를 떼는 신호를 놓쳐도 멈추도록 시간 제한을 둔다.
    gripStart(edge) {
      if (!/^(n|s)?(e|w)?$/.test(edge) || !edge || locked || !isFree()) return;
      clearInterval(grip?.timer);
      const b = win.getBounds();
      const display = screen.getDisplayMatching(b);
      const from = screen.getCursorScreenPoint();
      const began = Date.now();
      applySeq++;
      applying = false;
      grip = {
        timer: setInterval(() => {
          if (!isFree() || Date.now() - began > 60000) {
            this.gripEnd();
            return;
          }
          const now = screen.getCursorScreenPoint();
          const next = resize(b, edge, now.x - from.x, now.y - from.y, display.workArea);
          if (!grip.last || !sameArea(grip.last, next)) {
            grip.last = next;
            win.setBounds(next);
          }
        }, 16),
      };
    },
    gripEnd() {
      if (!grip) return;
      clearInterval(grip.timer);
      const last = grip.last;
      grip = null;
      if (!last || !alive()) return;
      const display = screen.getDisplayMatching(last);
      displayId = display.id;
      area = display.workArea;
      const base = fit(baseOf(last), area);
      ratio = toRatio(base, area);
      lastSize = { width: base.width, height: base.height };
      remember();
    },
  };
}

module.exports = { createPlacer, initialPlace, MIN };
