const fs = require('node:fs');
const path = require('node:path');
const { isRatio } = require('./placement.cjs');
const { cleanOptions } = require('./reminders.cjs');

const ZOOMS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];

// 담벼락 안에서 쓰는 단축키(src/keys.mjs의 APP_KEYS와 같은 이름). 바꾼 것만 appKeys에 둔다.
const APP_KEY_IDS = ['write', 'event', 'original', 'edit', 'save', 'remove', 'search', 'files', 'today', 'addLink', 'drawer', 'quit', 'hide', 'maximize', 'nextDisplay', 'pin', 'settings', 'help'];
const APP_ACCEL_RE = /^(?:(?:Control|Alt|Shift)\+){0,3}(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Delete|[,./;[\]])$/;
// 문구 숫자 키에 함께 누르는 키
const PHRASE_MODS = ['Control+Alt', 'Control+Shift', 'Alt+Shift', 'Shift'];
const isAppKey = (id, accel) => APP_KEY_IDS.includes(id) && typeof accel === 'string' && APP_ACCEL_RE.test(accel);

const isRect = (b) => Boolean(b) && ['x', 'y', 'width', 'height'].every((k) => Number.isInteger(b[k])) && b.width > 0 && b.height > 0;

function createSettings(file, defaults) {
  let data = { ...defaults };
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved && typeof saved === 'object') {
      if (typeof saved.root === 'string' && path.isAbsolute(saved.root)) data.root = saved.root;
      for (const key of ['pinned', 'maximized', 'drawer', 'floating', 'quickPaste', 'quickMemo', 'snippetKey', 'phraseOn', 'trimMemory', 'backupDiskOk', 'updateCheck', 'launcherAsked']) if (typeof saved[key] === 'boolean') data[key] = saved[key];
      if (isRect(saved.floatBounds)) data.floatBounds = saved.floatBounds;
      if (saved.keys && typeof saved.keys === 'object') {
        data.keys = {};
        for (const [action, accel] of Object.entries(saved.keys)) {
          if (['toggle', 'quickSave', 'quickPaste', 'quickMemo', 'snippets'].includes(action) && typeof accel === 'string' && /^(?:(?:Control|Alt|Shift|Super)\+){1,3}(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4]))$/.test(accel)) data.keys[action] = accel;
        }
      }
      if (saved.phraseKeys && typeof saved.phraseKeys === 'object') {
        data.phraseKeys = {};
        for (const [n, id] of Object.entries(saved.phraseKeys)) if (/^[0-9]$/.test(n) && typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)) data.phraseKeys[n] = id;
      }
      if (PHRASE_MODS.includes(saved.phraseMod)) data.phraseMod = saved.phraseMod;
      if (typeof saved.updateSkip === 'string' && /^\d+\.\d+\.\d+$/.test(saved.updateSkip)) data.updateSkip = saved.updateSkip; // '이 버전 건너뛰기'
      if (['굴림체', '굴림', '바탕체', '돋움체', '맑은 고딕', '함초롬바탕', 'none'].includes(saved.pasteFont)) data.pasteFont = saved.pasteFont; // src/snippet-fill.mjs의 PASTE_FONTS
      if (saved.appKeys && typeof saved.appKeys === 'object') {
        data.appKeys = {};
        for (const [id, accel] of Object.entries(saved.appKeys)) if (isAppKey(id, accel)) data.appKeys[id] = accel;
      }
      if (Number.isFinite(saved.drawerWidth) && saved.drawerWidth >= 180 && saved.drawerWidth <= 480) data.drawerWidth = Math.round(saved.drawerWidth);
      if (saved.panels && typeof saved.panels === 'object') {
        data.panels = {};
        for (const name of ['snippets', 'files', 'search']) {
          const v = saved.panels[name];
          if (!v || typeof v !== 'object') continue;
          const e = v.edge;
          data.panels[name] = {
            floating: v.floating === true,
            bounds: isRect(v.bounds) ? v.bounds : null,
            edge: e && ['left', 'right'].includes(e.edge) && Number.isFinite(e.displayId) ? { edge: e.edge, displayId: e.displayId, width: Number.isFinite(e.width) ? e.width : null, auto: e.auto === true } : null,
          };
        }
      }
      const fe = saved.floatEdge;
      if (fe && ['left', 'right'].includes(fe.edge) && Number.isFinite(fe.displayId)) data.floatEdge = { edge: fe.edge, displayId: fe.displayId, width: Number.isFinite(fe.width) ? fe.width : null, auto: fe.auto === true };
      if (ZOOMS.includes(saved.zoom)) data.zoom = saved.zoom;
      data.reminders = cleanOptions(saved.reminders);
      if (saved.backup && typeof saved.backup === 'object') {
        data.backup = {
          on: typeof saved.backup.on === 'boolean' ? saved.backup.on : data.backup.on,
          dir: typeof saved.backup.dir === 'string' && path.isAbsolute(saved.backup.dir) ? saved.backup.dir : null,
        };
      }
      if (saved.messenger && typeof saved.messenger.box === 'string' && typeof saved.messenger.path === 'string') data.messenger = { box: saved.messenger.box, path: saved.messenger.path };
      const last = saved.backupLast;
      if (last && Number.isFinite(Date.parse(last.at)) && typeof last.root === 'string' && typeof last.folder === 'string') data.backupLast = last;
      if (saved.place && isRatio(saved.place.ratio)) {
        data.place = {
          displayId: Number.isFinite(saved.place.displayId) ? saved.place.displayId : null,
          area: isRect(saved.place.area) ? saved.place.area : null,
          ratio: saved.place.ratio,
        };
      } else if (isRect(saved.bounds)) {
        data.oldBounds = saved.bounds; // 예전 버전이 저장한 픽셀 위치
      }
    }
  } catch {
    // 처음 실행하거나 설정 파일이 깨졌으면 기본값으로 시작한다.
  }

  return {
    get: () => ({ ...data }),
    set(patch) {
      data = { ...data, ...patch };
      const { oldBounds, ...rest } = data;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(rest, null, 2), 'utf8');
      fs.renameSync(`${file}.tmp`, file);
    },
  };
}

module.exports = { createSettings, ZOOMS, APP_KEY_IDS, isAppKey, PHRASE_MODS };
