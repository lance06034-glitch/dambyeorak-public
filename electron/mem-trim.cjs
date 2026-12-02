// 담벼락을 한동안 쓰지 않으면, 켤 때 한 번 쓰고 붙잡고만 있는 메모리를 윈도우에 돌려준다(윈도우 전용).
// 작업 관리자의 '메모리'(개인 작업 집합)가 줄고, 그만큼 다른 프로그램이 쓸 수 있다. 다시 쓰면 필요한 쪽만 곧바로 돌아온다.
// (시험: 켜 두고 가만히 둔 담벼락 약 120MB → 35~40MB, 돌려준 뒤 설정 열기 0.06초)
// 시험할 때는 WALL_TRIM_MS로 기다리는 시간을 줄인다.
const WAIT_MS = Number(process.env.WALL_TRIM_MS) > 0 ? Number(process.env.WALL_TRIM_MS) : 2 * 60 * 1000;
const GAP_MS = Number(process.env.WALL_TRIM_MS) > 0 ? Number(process.env.WALL_TRIM_MS) : 5 * 60 * 1000; // 너무 자주 하지 않는다
const PROCESS_SET_QUOTA = 0x0100;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

let api = null;
let loadError = null;

function load() {
  if (api || loadError) return api;
  try {
    if (process.platform !== 'win32') throw new Error('윈도우에서만 됩니다.');
    const koffi = require('koffi');
    const kernel32 = koffi.load('kernel32.dll');
    api = {
      OpenProcess: kernel32.func('intptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
      EmptyWorkingSet: kernel32.func('int __stdcall K32EmptyWorkingSet(intptr_t process)'),
      CloseHandle: kernel32.func('int __stdcall CloseHandle(intptr_t handle)'),
    };
  } catch (err) {
    loadError = err;
  }
  return api;
}

// 주어진 프로세스들(담벼락 것만)의 작업 집합을 비운다. 비운 개수를 돌려준다.
function emptyWorkingSets(pids) {
  const lib = load();
  if (!lib) return 0;
  let done = 0;
  for (const pid of pids) {
    const handle = lib.OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
    if (!handle) continue;
    try {
      if (lib.EmptyWorkingSet(handle)) done++;
    } finally {
      lib.CloseHandle(handle);
    }
  }
  return done;
}

// pids: 담벼락 프로세스 번호들. busy: 지금 쓰는 중인지(담벼락 창에 포커스가 있고 키보드·마우스를 만지는 중인지).
// soon(): 정한 시간 뒤에 돌려주기로 한다(다시 부르면 처음부터 센다). 그때 쓰는 중이면 같은 시간 뒤에 다시 본다.
function createTrimmer({ pids, busy = () => false, wait = WAIT_MS, gap = GAP_MS, trim = emptyWorkingSets, now = Date.now } = {}) {
  let on = true;
  let timer = null;
  let last = -Infinity;
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  function fire() {
    timer = null;
    if (!on) return;
    if (busy()) {
      timer = setTimeout(fire, wait); // 창을 띄워 둔 채 자리를 비우면 떠나는 일이 없으므로 다시 본다
      return;
    }
    last = now();
    try {
      trim(pids());
    } catch (err) {
      console.error('[trim]', err);
    }
  }
  function soon(ms = wait) {
    cancel();
    if (!on) return;
    timer = setTimeout(fire, Math.max(ms, last + gap - now()));
  }
  return {
    soon,
    cancel,
    setOn(value) {
      on = Boolean(value);
      if (!on) cancel();
    },
    get available() {
      return Boolean(load());
    },
  };
}

module.exports = { createTrimmer, emptyWorkingSets, WAIT_MS };
