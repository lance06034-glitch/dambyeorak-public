// 숨겨 둔 창을 한동안 쓰지 않으면 없애 메모리를 돌려준다. 다음에 열 때 새로 만든다.
// (숨긴 창도 화면 하나만큼, 약 25~30MB를 계속 쓴다.) 시험할 때는 WALL_IDLE_MS로 기다리는 시간을 줄인다.
const IDLE_MS = Number(process.env.WALL_IDLE_MS) > 0 ? Number(process.env.WALL_IDLE_MS) : 10 * 60 * 1000;

function releaseWhenIdle(win, release, ms = IDLE_MS) {
  let timer = null;
  const stop = () => {
    clearTimeout(timer);
    timer = null;
  };
  win.on('hide', () => {
    stop();
    timer = setTimeout(() => {
      timer = null;
      if (!win.isDestroyed() && !win.isVisible()) release();
    }, ms);
  });
  win.on('show', stop);
  win.on('closed', stop);
}

module.exports = { releaseWhenIdle, IDLE_MS };
