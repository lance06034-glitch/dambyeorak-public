// 단축키를 보여 주고, 새 키를 받고, 바꾼 키를 기억하는 도구.
// 키 이름은 Electron 꼴('Control+Alt+M')로 주고받고, 화면에는 'Ctrl + Alt + M'으로 보인다.
// 한/영 상태와 상관없도록 글자가 아니라 키 위치(e.code)로 읽는다.

// ---- 1. 다른 프로그램을 쓰는 중에도 먹는 키(전역 단축키). main.cjs의 isAccel과 같은 규칙을 쓴다.
export const KEY_DEFAULTS = {
  toggle: 'Control+Alt+D',
  quickSave: 'Control+Alt+Q',
  quickPaste: 'Control+Alt+V',
  quickMemo: 'Control+Alt+N',
  snippets: 'Control+Alt+M',
};
export const KEY_ORDER = Object.keys(KEY_DEFAULTS);

export const prettyKey = (accel) => String(accel ?? '').replace('Control', 'Ctrl').replace('Super', 'Win').split('+').join(' + ');

// 지금 쓰는 키 글자. 설정 상태를 아직 못 받았으면 처음 키
export const keyText = (state, action) => prettyKey(state?.shortcuts?.[action]?.accel ?? KEY_DEFAULTS[action]);

const MOD_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph', 'HangulMode', 'HanjaMode']);
const isModOnly = (e) => MOD_KEYS.has(e.key) || /^(?:Control|Alt|Shift|Meta|OS)(?:Left|Right)$/.test(e.code);
const PUNCT = { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', BracketLeft: '[', BracketRight: ']' };

// 키 위치 → 키 이름. wide면 담벼락 안 단축키에 쓰는 Delete와 몇 가지 문장 부호도 받는다.
function keyOf(code, wide = false) {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return digit[1];
  if (/^F(?:[1-9]|1\d|2[0-4])$/.test(code)) return code;
  if (wide && code === 'Delete') return 'Delete';
  if (wide && Object.hasOwn(PUNCT, code)) return PUNCT[code];
  return null;
}
const codeOf = (key) => (/^[A-Z]$/.test(key) ? `Key${key}` : /^\d$/.test(key) ? `Digit${key}` : Object.keys(PUNCT).find((c) => PUNCT[c] === key) ?? key);

// 쓸 수 없는 전역 키면 그 까닭, 쓸 수 있으면 null
export function accelProblem(accel) {
  const parts = String(accel ?? '').split('+');
  const key = parts.pop();
  if (!keyOf(codeOf(key))) return '글자·숫자·F1~F24 키만 쓸 수 있습니다.';
  if (new Set(parts).size !== parts.length || parts.some((m) => !['Control', 'Alt', 'Shift', 'Super'].includes(m))) return '키 이름이 올바르지 않습니다.';
  if (!parts.some((m) => m !== 'Shift')) return 'Ctrl이나 Alt를 함께 눌러 주세요.';
  if (!/^F\d+$/.test(key) && parts.length < 2) return 'Ctrl·Alt·Shift 가운데 두 개 이상을 함께 눌러 주세요. 하나만 쓰면 복사(Ctrl + C) 같은 다른 프로그램의 키와 겹칩니다.';
  if (key === 'F4' && parts.includes('Alt')) return 'Alt + F4는 창 닫기 키라 쓸 수 없습니다.';
  return null;
}

// 키보드 이벤트 → { accel } | { wait: true }(Ctrl·Alt 같은 꾸밈키만 누름) | { error }
export function accelFromEvent(e) {
  if (isModOnly(e)) return { wait: true };
  const key = keyOf(e.code);
  if (!key) return { error: '글자·숫자·F1~F24 키만 쓸 수 있습니다.' };
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
  const accel = [...mods, key].join('+');
  const why = accelProblem(accel);
  return why ? { error: why } : { accel };
}

// ---- 2. 담벼락 안에서 쓰는 키. 바꾼 것만 설정 appKeys에 { 기능: 'Control+K' }로 둔다.
// 순서와 묶음은 설정의 단축키 화면에 보이는 그대로다. (electron/settings.cjs의 APP_KEY_IDS와 같아야 한다.)
export const APP_KEYS = [
  { id: 'write', group: '기록과 일정', label: '글 쓰기', def: 'Control+N' },
  { id: 'event', group: '기록과 일정', label: '일정 추가', def: 'Control+E' },
  { id: 'original', group: '기록과 일정', label: '원문 보기', def: 'Control+O' },
  { id: 'edit', group: '기록과 일정', label: '보고 있는 원문이나 고른 일정 고치기', def: 'Control+R' },
  { id: 'save', group: '기록과 일정', label: '쓰던 글이나 고친 내용 저장', def: 'Control+S' },
  { id: 'remove', group: '기록과 일정', label: '보고 있는 원문·누른 글을 보관함으로 치우기, 누른 일정 지우기 (되돌리기 가능)', def: 'Delete' },
  { id: 'search', group: '기록과 일정', label: '글과 일정에서 찾기', def: 'Control+F' },
  { id: 'files', group: '기록과 일정', label: '파일함 열기 / 닫기', def: 'Control+Shift+F' },
  { id: 'today', group: '달력', label: '오늘로 가기', def: 'Control+T' },
  { id: 'addLink', group: '즐겨찾기', label: '즐겨찾기 추가', def: 'Control+B' },
  { id: 'drawer', group: '즐겨찾기', label: '즐겨찾기 칸 펼치기 / 접기 (떼어 둔 것은 붙이기)', def: 'Control+Shift+B' },
  { id: 'quit', group: '화면', label: '담벼락 닫기', def: 'Control+Q' },
  { id: 'hide', group: '화면', label: '숨기기', def: 'Control+H' },
  { id: 'maximize', group: '화면', label: '화면에 꽉 채우기 / 원래 크기', def: 'Control+M' },
  { id: 'nextDisplay', group: '화면', label: '다른 모니터로 옮기기', def: 'Control+D' },
  { id: 'pin', group: '화면', label: '바탕화면 고정(위치·크기 잠금) 켜기 / 끄기', def: 'Control+P' },
  { id: 'settings', group: '화면', label: '설정 열기', def: 'Control+,' },
  { id: 'help', group: '화면', label: '단축키 보기 (설정의 단축키 칸)', def: 'F1' },
];
export const APP_KEY_GROUPS = [...new Set(APP_KEYS.map((k) => k.group))];
const APP_DEF = Object.fromEntries(APP_KEYS.map((k) => [k.id, k.def]));

// 다른 프로그램과 함께 쓰는 키나, 담벼락이 따로 쓰는 키라서 고를 수 없는 것
const RESERVED = {
  'Control+C': '복사', 'Control+V': '붙여넣기', 'Control+X': '잘라내기', 'Control+A': '모두 선택', 'Control+Z': '되돌리기', 'Control+Y': '다시 하기',
  'Control+Shift+Z': '다시 하기', 'Control+Shift+V': '서식 없이 붙여넣기', 'Alt+F4': '창 닫기',
};

// 키보드 이벤트 → 키 이름(검사 없이). Win 키나 받지 않는 키면 null
export function eventAccel(e) {
  if (e.metaKey) return null;
  const key = keyOf(e.code, true);
  if (!key) return null;
  return [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
}

// 담벼락 안 키로 쓸 수 없으면 그 까닭
export function appKeyProblem(accel) {
  const parts = String(accel ?? '').split('+');
  const key = parts.pop();
  if (!keyOf(codeOf(key), true)) return '글자·숫자·F키·Delete·몇 가지 문장 부호(, . / ; [ ])만 쓸 수 있습니다.';
  if (new Set(parts).size !== parts.length || parts.some((m) => !['Control', 'Alt', 'Shift'].includes(m))) return '키 이름이 올바르지 않습니다.';
  const plain = !parts.includes('Control') && !parts.includes('Alt');
  if (plain && !/^F\d+$/.test(key) && key !== 'Delete') return '글자·숫자는 Ctrl이나 Alt와 함께 눌러 주세요. 그냥 누르는 키는 글을 쓸 때 겹칩니다.';
  if (RESERVED[accel]) return `${prettyKey(accel)}는 ‘${RESERVED[accel]}’ 키라 쓸 수 없습니다.`;
  if (parts.length === 1 && parts[0] === 'Control' && /^\d$/.test(key)) return 'Ctrl + 숫자는 즐겨찾기 열기와 글자 크기에 쓰는 키라 쓸 수 없습니다.';
  return null;
}

export function appAccelFromEvent(e) {
  if (isModOnly(e)) return { wait: true };
  if (e.metaKey) return { error: 'Win 키는 담벼락 안 단축키에 쓸 수 없습니다.' };
  const accel = eventAccel(e);
  if (!accel) return { error: '글자·숫자·F키·Delete·몇 가지 문장 부호(, . / ; [ ])만 쓸 수 있습니다.' };
  const why = appKeyProblem(accel);
  return why ? { error: why } : { accel };
}

// 바꾼 것(설정 appKeys)을 처음 키에 덮어 { 기능: 키 } 전체를 만든다.
export function effectiveAppKeys(overrides) {
  const out = { ...APP_DEF };
  for (const [id, accel] of Object.entries(overrides ?? {})) if (Object.hasOwn(out, id) && typeof accel === 'string') out[id] = accel;
  return out;
}

// 키 → 기능 찾아보기 표
export const buildAppKeymap = (overrides) => new Map(Object.entries(effectiveAppKeys(overrides)).map(([id, accel]) => [accel, id]));
export const DEFAULT_APP_KEYMAP = buildAppKeymap();

// 화면 곳곳의 '(Ctrl + S)' 같은 안내 글자가 바꾼 키를 따라가도록, 담벼락 화면은 상태를 받을 때마다 setAppKeys를 부른다.
let current = effectiveAppKeys();
export function setAppKeys(overrides) {
  current = effectiveAppKeys(overrides);
}
export const appKey = (id) => prettyKey(current[id] ?? APP_DEF[id]);
