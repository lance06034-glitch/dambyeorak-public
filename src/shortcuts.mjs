// 담벼락 안에서 누른 키를 기능으로 바꾼다. 바꿀 수 있는 키는 keys.mjs의 APP_KEYS(설정에서 바꾸면 keymap으로 받는다),
// 여기 FIXED_KEYS는 바꿀 수 없는 키다. 한/영 상태와 상관없이 먹도록 글자가 아니라 키 위치(code)로 판단한다.
import { DEFAULT_APP_KEYMAP, eventAccel } from './keys.mjs';

// 설정의 단축키 화면에 '바꿀 수 없음'으로 함께 보이는 것
export const FIXED_KEYS = [
  { group: '기록과 일정', keys: 'Ctrl + V', label: '복사한 글을 고른 날짜에 저장 (날짜를 안 골랐으면 오늘)' },
  { group: '달력', keys: '← ↑ ↓ →', label: '날짜 옮기기' },
  { group: '달력', keys: 'Page Up / Page Down', label: '이전 달 / 다음 달' },
  { group: '즐겨찾기', keys: 'Ctrl + 1 ~ 9', label: '즐겨찾기 1번 ~ 9번 열기' },
  { group: '화면', keys: 'Esc', label: '뒤로 가기, 닫기' },
  { group: '화면', keys: 'Ctrl + Shift + ← →', label: '화면 왼쪽 / 오른쪽 절반에 붙이기' },
  { group: '화면', keys: 'Ctrl + + / -', label: '글자 크게 / 작게' },
  { group: '화면', keys: 'Ctrl + 0', label: '글자 크기 처음으로' },
];

export const MOUSE_KEYS = [
  { keys: '일정·글', label: '달력의 다른 날짜에 놓으면 그 날짜로 옮기기 (‹ › 위에 잠시 두면 달 넘기기)' },
  { keys: '일정·글 → 아래 치우기 칸', label: '끄는 동안 아래에 뜨는 칸에 놓으면 글은 보관함으로, 일정은 지우기' },
  { keys: '즐겨찾기', label: '위아래로 끌어 순서 바꾸기' },
  { keys: '즐겨찾기 윗줄·책등 라벨', label: '끌면 따로 떼어 두기, 담벼락 왼쪽 가장자리에 놓으면 다시 붙이기' },
  { keys: '파일함의 파일', label: '다른 파일함 이름 위에 놓으면 옮기기' },
  { keys: '탐색기의 파일·폴더', label: '즐겨찾기 칸에 놓으면 바로 가기, 그 밖에 놓으면 파일함에 넣기' },
  { keys: '다른 프로그램의 글', label: '쿨메신저 쪽지 등에서 글을 긁어 달력 날짜에 놓으면 그날 기록으로 저장' },
];

const PLAIN = { ArrowLeft: ['moveDay', -1], ArrowRight: ['moveDay', 1], ArrowUp: ['moveDay', -7], ArrowDown: ['moveDay', 7], PageUp: ['moveMonth', -1], PageDown: ['moveMonth', 1], Escape: ['back'] };
const CTRL_VALUE = { Equal: ['zoom', 1], NumpadAdd: ['zoom', 1], Minus: ['zoom', -1], NumpadSubtract: ['zoom', -1], Digit0: ['zoom', 0], Numpad0: ['zoom', 0] };
const CTRL_SHIFT = { ArrowLeft: ['layout', 'left-half'], ArrowRight: ['layout', 'right-half'], Equal: ['zoom', 1] };
const REPEATABLE = new Set(['moveDay', 'moveMonth', 'zoom']);

// 눌린 키를 [기능, 값]으로 바꾼다. 해당 없으면 null. keymap은 buildAppKeymap(설정의 appKeys)
export function actionFor(e, typing, keymap = DEFAULT_APP_KEYMAP) {
  if (e.isComposing || e.metaKey) return null;
  let action = null;
  const accel = eventAccel(e);
  if (accel && keymap.has(accel)) {
    // Ctrl·Alt 없이 누르는 키(Delete 등)는 글을 쓰는 중에는 글자를 지워야 한다. F키는 늘 먹는다.
    const plain = !e.ctrlKey && !e.altKey;
    if (!plain || !typing || /^F\d+$/.test(e.code)) action = [keymap.get(accel)];
  }
  if (!action && !e.altKey) {
    if (e.shiftKey) {
      // 글을 쓰는 중의 Ctrl + Shift + 방향키는 단어 선택이라 건드리지 않는다.
      if (e.ctrlKey && Object.hasOwn(CTRL_SHIFT, e.code) && !(typing && e.code.startsWith('Arrow'))) action = CTRL_SHIFT[e.code];
    } else if (e.ctrlKey) {
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (digit) action = ['openLink', Number(digit[1]) - 1];
      else if (Object.hasOwn(CTRL_VALUE, e.code)) action = CTRL_VALUE[e.code];
    } else if (Object.hasOwn(PLAIN, e.code)) {
      // 글을 쓰는 중에는 방향키가 글자 사이를 움직여야 한다.
      if (!typing || e.code === 'Escape') action = PLAIN[e.code];
    }
  }
  if (!action || (e.repeat && !REPEATABLE.has(action[0]))) return null;
  return action;
}
