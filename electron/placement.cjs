// 창의 위치와 크기를 픽셀이 아니라 '화면에서 차지하는 비율'로 다룬다.
// 해상도, 배율, 모니터가 바뀌어도 같은 비율로 다시 맞추기 위해서다.
const MIN = { width: 640, height: 460 };

const LAYOUTS = {
  'left-half': { x: 0, y: 0, w: 0.5, h: 1 },
  'left-wide': { x: 0, y: 0, w: 0.75, h: 1 },
  full: { x: 0, y: 0, w: 1, h: 1 },
  'right-wide': { x: 0.25, y: 0, w: 0.75, h: 1 },
  'right-half': { x: 0.5, y: 0, w: 0.5, h: 1 },
};

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

// 창이 화면보다 크면 줄이고, 화면 밖으로 나가 있으면 안으로 들인다.
function fit(b, area, min = MIN) {
  const width = Math.round(clamp(b.width, Math.min(min.width, area.width), area.width));
  const height = Math.round(clamp(b.height, Math.min(min.height, area.height), area.height));
  return {
    x: Math.round(clamp(b.x, area.x, area.x + area.width - width)),
    y: Math.round(clamp(b.y, area.y, area.y + area.height - height)),
    width,
    height,
  };
}

function toRatio(b, area) {
  return {
    x: (b.x - area.x) / area.width,
    y: (b.y - area.y) / area.height,
    w: b.width / area.width,
    h: b.height / area.height,
  };
}

function fromRatio(r, area, min = MIN) {
  return fit({ x: area.x + r.x * area.width, y: area.y + r.y * area.height, width: r.w * area.width, height: r.h * area.height }, area, min);
}

function isRatio(r) {
  return Boolean(r) && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(r[k]) && Math.abs(r[k]) <= 4) && r.w > 0 && r.h > 0;
}

// 사용자가 창을 끌어 놓은 뒤의 비율. 같은 크기로 옮기기만 했으면 크기 비율은 그대로 둔다.
// 다른 화면으로 옮겼으면 새 화면에서도 같은 비율의 크기가 되게 한다.
function afterMove({ ratio, lastSize, bounds, area, sameDisplay }) {
  const sameSize = Math.abs(bounds.width - lastSize.width) <= 6 && Math.abs(bounds.height - lastSize.height) <= 6;
  if (!sameDisplay || sameSize) {
    const placed = fit({ x: bounds.x, y: bounds.y, width: ratio.w * area.width, height: ratio.h * area.height }, area);
    return { ...toRatio(placed, area), w: Math.min(ratio.w, 1), h: Math.min(ratio.h, 1) };
  }
  return toRatio(fit(bounds, area), area); // 화면 가장자리에 붙이기 등으로 크기가 바뀐 경우
}

// 창 안쪽의 손잡이를 끌었을 때의 새 크기. edge는 n, s, e, w의 조합.
function resize(start, edge, dx, dy, area, min = MIN) {
  const minW = Math.min(min.width, area.width);
  const minH = Math.min(min.height, area.height);
  let { x, y, width, height } = start;
  if (edge.includes('e')) width = clamp(start.width + dx, minW, area.x + area.width - start.x);
  if (edge.includes('s')) height = clamp(start.height + dy, minH, area.y + area.height - start.y);
  if (edge.includes('w')) {
    const right = start.x + start.width;
    x = clamp(start.x + dx, area.x, right - minW);
    width = right - x;
  }
  if (edge.includes('n')) {
    const bottom = start.y + start.height;
    y = clamp(start.y + dy, area.y, bottom - minH);
    height = bottom - y;
  }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

// 떼어 둔 창이 담벼락의 왼쪽 가장자리에 걸쳐 있으면 다시 붙이려는 것으로 본다.
function nearDock(b, main, reach = 40) {
  const beside = Math.min(b.y + b.height, main.y + main.height) - Math.max(b.y, main.y);
  return beside >= 40 && b.x <= main.x + reach && b.x + b.width >= main.x - reach;
}

module.exports = { MIN, LAYOUTS, fit, toRatio, fromRatio, isRatio, afterMove, resize, nearDock };
