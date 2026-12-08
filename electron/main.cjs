const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, screen, globalShortcut, clipboard, nativeTheme, powerMonitor, safeStorage, session, ClipboardItem } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { createStore, writeAtomic } = require('./store.cjs');
const { createSettings, ZOOMS, isAppKey, PHRASE_MODS } = require('./settings.cjs');
const winInput = require('./win-input.cjs');
const { formOnly, forPaste, pasteHtml, PASTE_FONTS } = require('../src/snippet-fill.mjs');
const { parseCsv, toCsv, tidyRows } = require('../src/csv.mjs');
const { createDesktopPin } = require('./desktop-pin.cjs');
const { createPlacer, initialPlace, MIN } = require('./window-place.cjs');
const { createFloat, SIZE: FLOAT_SIZE } = require('./float.cjs');
const { createMemo } = require('./memo.cjs');
const { createPicker } = require('./picker.cjs');
const { createSnippets, copyName, DEFAULTS: SNIPPET_DEFAULTS } = require('./snippets.cjs');
const { createCalendars } = require('./calendars.cjs');
const { buildIcs } = require('./ics.cjs');
const { nearDock } = require('./placement.cjs');
const { isRunnable } = require('./files.cjs');
const { createBoxes, tryOut } = require('./boxes.cjs');
const { createKeyStore } = require('./key-store.cjs');
const { createAutoStart } = require('./auto-start.cjs');
const { createReminders, cleanOptions, DEFAULTS: REMINDERS } = require('./reminders.cjs');
const { runBackup, folderFor, isBackup, assertApart, inside, BASE: BACKUP_NAME } = require('./backup.cjs');
const { matchAttachments } = require('./attach.cjs');
const { parseRoster } = require('./depts.cjs');
const { summarizeText, checkKey } = require('./ai.cjs');
const { createTrimmer } = require('./mem-trim.cjs');
const { expandEvents, addDays } = require('../src/recur.mjs');
const { createTimetable } = require('./timetable.cjs');
const { createLaunchers } = require('./launchers.cjs');
const updater = require('./updater.cjs');
const { lessonsToAlert } = require('../src/timetable.mjs');
const { holidaysOf } = require('../src/holidays.mjs');
// 가끔 쓰는 기능(발표 자료·엑셀 양식·학사일정·당번·문서 읽기)의 모듈은 처음 쓸 때 불러온다. 시작이 빨라지고 메모리를 덜 쓴다.
const lazy = (load) => { let mod = null; return () => (mod ??= load()); };
const slidesLib = lazy(() => require('./slides.cjs'));
const xlsxLib = lazy(() => require('./xlsx.cjs'));
const schoolLib = lazy(() => require('../src/school-year.mjs'));
const dutyLib = lazy(() => require('../src/duty.mjs'));
const docLib = lazy(() => require('./doc-text.cjs'));
const monthLib = lazy(() => require('../src/month-export.mjs'));
const plainDeck = (...a) => slidesLib().plainDeck(...a);
const aiDeck = (...a) => slidesLib().aiDeck(...a);
const deckHtml = (...a) => slidesLib().deckHtml(...a);
const writeXlsx = (...a) => xlsxLib().writeXlsx(...a);
const readXlsx = (...a) => xlsxLib().readXlsx(...a);
const schoolYearBook = (...a) => schoolLib().schoolYearBook(...a);
const parseSchoolYear = (...a) => schoolLib().parseSchoolYear(...a);
const dutyFormBook = (...a) => dutyLib().dutyFormBook(...a);
const readDutyForm = (...a) => dutyLib().readDutyForm(...a);
const assignDuties = (...a) => dutyLib().assignDuties(...a);
const rosterBook = (...a) => dutyLib().rosterBook(...a);
const readRoster = (...a) => dutyLib().readRoster(...a);
const periodLabel = (...a) => dutyLib().periodLabel(...a);
const extractText = (...a) => docLib().extractText(...a);
const docKinds = () => docLib().SUPPORTED;

const INDEX = path.join(__dirname, '..', 'dist', 'index.html');
const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
// 다른 프로그램을 쓰는 중에도 먹는 단축키
const AI_KEY_PAGE = 'https://aistudio.google.com/apikey';
const DRAWER_GAP = 6; // 즐겨찾기 칸 오른쪽의 너비 조절 손잡이. styles.css의 '.drawer + .splitter'와 같아야 한다.
const DRAWER_WIDTHS = [180, 480]; // 즐겨찾기 칸 너비(처음 220)

let win = null;
let pin = null;
let placer = null;
let float = null; // 따로 떼어 둔 즐겨찾기 창
let memo = null; // 빠른 메모 창
let picker = null; // 문구 상자 창
let snippets = null; // 문구·양식
let calendars = null; // 다른 캘린더 읽어 오기
let trimmer = null; // 쓰지 않을 때 메모리 돌려주기
let dirty = false; // 화면에서 고치던 원문이 저장되지 않았는지
let tray = null;
let settings = null;
let store = null;
let keys = null;
let autoStart = null;
let reminders = null; // 일정 알림
let onBalloon = null; // 마지막으로 띄운 윈도우 알림을 눌렀을 때 할 일
let backingUp = false;
let backupError = null;
let boxes = null; // 파일함들
let timetable = null; // 내 시간표(저장 폴더의 _앱데이터 안 시간표.json)
let ttWin = null; // 시간표 창
let launchers = null; // 바탕화면·시작 메뉴 바로 가기
let sessionEnding = false; // 윈도우를 끄는 중(이때는 새 버전으로 바꾸지 않는다)
let boxWatchers = [];
const pickedFolders = new Set(); // 사용자가 창에서 직접 고른 폴더만 파일함에 연결할 수 있다.
const summarizing = new Set();
let watcher = null;
let quitting = false;
const globalKeys = { toggle: false, quickSave: false, quickPaste: null, quickMemo: null, snippets: null }; // false: 다른 프로그램이 씀, null: 설정에서 꺼 둠
let lastQuick = null;

// 맞춤법 검사는 쓰지 않는다. 세션이 생기자마자 꺼야 Electron이 켤 때마다 구글 서버에서 한국어 사전(약 11MB)을 받지 않는다.
// (준비된 뒤에 끄면 이미 받기 시작한 뒤다.) 받을 곳도 없는 주소로 바꿔 두어 혹시 켜지더라도 밖으로 나가지 않게 한다.
app.on('session-created', (ses) => {
  ses.setSpellCheckerEnabled(false);
  ses.setSpellCheckerDictionaryDownloadURL('https://spellcheck.invalid/');
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showApp());
  app.on('before-quit', () => {
    quitting = true;
    memo?.destroy(); // 숨겨 둔 메모 창이 끄기를 막지 않게
    picker?.destroy();
  });
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    calendars?.stop();
    if (pendingUpdate && !sessionEnding) launchUpdateHelper();
  });
  app.on('window-all-closed', () => {
    // 탐색기가 다시 시작되면 바탕화면에 붙은 창이 함께 닫힐 수 있어 다시 연다.
    if (!quitting) setTimeout(() => { if (!quitting) createWindow(); }, 1500);
  });
  app.whenReady().then(start);
}

// 담벼락 화면은 카메라·마이크·위치·알림 같은 브라우저 권한을 쓰지 않는다. 묻는 요청은 모두 거절한다.
// 맞춤법 검사도 쓰지 않는다(켜 두면 Electron이 구글 서버에서 사전을 내려받는다).
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write']);
function lockSession() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
  ses.setSpellCheckerEnabled(false);
}

function start() {
  Menu.setApplicationMenu(null);
  lockSession();
  settings = createSettings(path.join(app.getPath('userData'), 'settings.json'), {
    root: path.join(app.getPath('documents'), '담벼락기록'),
    pinned: true,
    maximized: false,
    drawer: false,
    floating: false,
    floatBounds: null,
    floatEdge: null, // 떼어 둔 즐겨찾기를 붙인 화면 끝 { edge, displayId, width, auto }
    panels: {}, // 떼어 둔 다른 기능 { 이름: { floating, bounds, edge } }
    zoom: 1,
    drawerWidth: 220, // 즐겨찾기 칸 너비(끌어서 조절)
    place: null,
    reminders: REMINDERS,
    backup: { on: true, dir: null }, // dir이 null이면 문서 폴더의 담벼락백업
    backupLast: null,
    messenger: { box: null, path: null }, // 쿨메신저 받은 파일 폴더를 연결한 파일함
    quickPaste: true, // 둘째 바로 저장 키(처음은 Ctrl + Alt + V) 켜기
    quickMemo: true, // 빠른 메모 창 키(처음은 Ctrl + Alt + N) 켜기
    snippetKey: true, // 문구 상자 키(처음은 Ctrl + Alt + M) 켜기
    trimMemory: true, // 한동안 쓰지 않으면 메모리를 윈도우에 돌려주기
    backupDiskOk: false, // 백업이 기록과 같은 디스크여도 괜찮다고 했는지(위쪽 안내를 다시 띄우지 않음)
    updateCheck: true, // 새 버전이 나오면 알려 주기
    updateSkip: '', // '이 버전 건너뛰기'를 누른 버전
    launcherAsked: false, // 바로 가기 만들기 안내에 답했는지
    keys: {}, // 바꾼 단축키 { 기능: 'Control+Alt+K' }
    appKeys: {}, // 바꾼 담벼락 안 단축키 { 기능: 'Control+K' }
    phraseOn: true, // 문구 숫자 키
    phraseMod: 'Control+Alt',
    pasteFont: '굴림체', // 문구를 붙여 넣을 때 쓸 글꼴('none'이면 받는 곳 글꼴)
    phraseKeys: Object.fromEntries(Object.entries(PHRASE_DEFAULTS).map(([k, n]) => [k, `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`])),
  });
  keys = createKeyStore(path.join(app.getPath('userData'), 'gemini-key'), safeStorage);
  autoStart = createAutoStart({
    dir: path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'),
    shell,
    target: process.execPath,
    // 묶어 낸 담벼락.exe는 exe가 든 폴더가 앱 폴더(앱 코드는 resources\app), 개발용은 이 저장소 폴더
    appDir: app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..'),
    passHome: !app.isPackaged,
  });
  launchers = createLaunchers({
    shell,
    target: process.execPath,
    appDir: app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..'),
    passHome: !app.isPackaged,
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    places: { desktop: app.getPath('desktop'), startMenu: path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs') },
  });
  // 새 버전으로 바꾸고 다시 켠 것이면 그 결과를 읽고, 받아 두었던 임시 파일은 지운다.
  updateDone = updater.readResult(updateResultFile(), app.getVersion());
  // 도우미(임시 폴더의 새 담벼락.exe)가 아직 끝나는 중일 수 있어 조금 뒤에 지운다.
  setTimeout(() => { if (!pendingUpdate && install.phase === 'idle') fs.rm(updateStage(), { recursive: true, force: true }, () => {}); }, 30000).unref?.();
  reminders = createReminders(path.join(app.getPath('userData'), 'reminders.json'));
  openRoot(settings.get().root);
  registerIpc();
  createWindow();
  createTray();
  startDaily();
  calendars = createCalendars({
    file: path.join(app.getPath('userData'), 'calendars.json'),
    cacheFile: path.join(app.getPath('userData'), 'calendars-cache.json'),
    safeStorage,
    onChange: () => { for (const w of windows()) w.webContents.send('calendars-changed'); },
  });
  calendars.start();
  memo = createMemo({ page: INDEX, preload: path.join(__dirname, 'preload.cjs'), icon: ICON, background: nativeTheme.shouldUseDarkColors ? '#222622' : '#e1e5dd', zoom: () => settings.get().zoom, isQuitting: () => quitting });
  picker = createPicker({ page: INDEX, preload: path.join(__dirname, 'preload.cjs'), icon: ICON, background: nativeTheme.shouldUseDarkColors ? '#222622' : '#e1e5dd', zoom: () => settings.get().zoom, isQuitting: () => quitting });
  // 담벼락 창에 포커스가 있어도 90초 넘게 키보드·마우스를 만지지 않았으면 쉬는 것으로 본다.
  trimmer = createTrimmer({ pids: () => app.getAppMetrics().map((p) => p.pid), busy: () => ourWindowFocused() && powerMonitor.getSystemIdleTime() < 90 });
  trimmer.setOn(settings.get().trimMemory !== false);
  trimmer.soon(); // 켤 때 쓴 몫이 가장 크다
  applyKeys();
  applyPhrases();
  app.on('browser-window-focus', () => { phraseGen++; releasePhrases(); trimmer.soon(); }); // 쓰는 동안은 busy로 미룬다
  app.on('browser-window-blur', () => setTimeout(() => {
    if (ourWindowFocused()) return;
    applyPhrases();
    trimmer.soon(); // 다 쓰고 떠나면 잠시 뒤 메모리를 돌려준다
  }, 60));
  quickLog(`start: ${Object.keys(KEY_ACTIONS).map((a) => `${keyFor(a)}=${globalKeys[a]}`).join(' ')}`);
  screen.on('display-added', notifyChanged);
  screen.on('display-removed', notifyChanged);
}

function openRoot(root) {
  store = createStore(root);
  boxes = createBoxes(root, writeAtomic);
  snippets = createSnippets(root, writeAtomic);
  timetable = createTimetable(root, writeAtomic);
  timetable.load().then((r) => { if (r.changed) notifyChanged(); });
  if (watcher) watcher.close();
  watcher = null;
  try {
    fs.mkdirSync(root, { recursive: true });
    let timer = null;
    watcher = fs.watch(root, { recursive: true }, () => {
      clearTimeout(timer);
      // 다른 PC가 시간표를 바꿨을 수도 있어 다시 읽어 둔다(바뀌지 않았으면 파일 시각만 본다).
      timer = setTimeout(() => { timetable.load().catch(() => {}).finally(notifyChanged); }, 250);
    });
    watcher.on('error', () => notifyChanged());
    watchBoxes();
  } catch {
    // 폴더를 열 수 없으면 화면에서 기록을 읽을 때 안내한다.
  }
}

// 저장 폴더 밖에 연결한 폴더가 바뀌어도 목록을 새로 고친다.
async function watchBoxes() {
  for (const w of boxWatchers) w.close();
  boxWatchers = [];
  const list = await boxes.list().catch(() => []);
  let timer = null;
  for (const b of list.filter((x) => x.outside)) {
    try {
      const w = fs.watch(b.path, { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(notifyChanged, 400);
      });
      w.on('error', () => w.close());
      boxWatchers.push(w);
    } catch {
      // 빠진 드라이브 등은 다시 열 때 읽는다.
    }
  }
}

async function changeBoxes(work) {
  const value = await work;
  await watchBoxes();
  notifyChanged();
  return value;
}

// ---- 학사일정 양식(엑셀) 도우미
const schoolUndo = new Map(); // 되돌리기 표 → { addedIds, before }
const schoolDir = () => path.join(store.root, '학사일정');
const schoolSource = (year) => `학사일정 ${year}`;
function schoolYearOf(value) {
  const y = Number(value);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error('학년도가 올바르지 않습니다.');
  return y;
}
async function readSchoolForm(file) {
  if (!/\.xlsx$/i.test(file)) throw new Error('엑셀 파일(.xlsx)만 넣을 수 있습니다. .xls·한글 파일이면 .xlsx로 저장해 주세요.');
  let buf;
  try {
    const { size } = await fs.promises.stat(file);
    if (size > 20 * 1024 * 1024) throw new Error('파일이 너무 큽니다.');
    buf = await fs.promises.readFile(file);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') throw new Error('엑셀에서 파일을 저장하고 닫은 뒤 다시 넣어 주세요.');
    throw err;
  }
  const parsed = parseSchoolYear(readXlsx(buf), { fileName: path.basename(file) });
  if (!parsed.months.length || !parsed.year) throw new Error('학사일정 양식을 찾지 못했습니다. 담벼락에서 만든 양식에 적어 주세요.');
  return { name: path.basename(file), year: parsed.year, months: parsed.months.length, events: parsed.events, ...(await importInfo(schoolSource(parsed.year))) };
}

// 가져온 일정 묶음의 지금 상태(미리 보기에서 '전에 넣은 n건, 직접 고친 n건, 지운 n건')
async function importInfo(source) {
  const st = await store.importStatus(source);
  return { replacing: st.total, edited: st.edited, dismissed: st.dismissed, heldKeys: st.heldKeys.slice(0, 3000) };
}

// 엑셀 파일 읽기(크기 제한, 엑셀이 쥐고 있으면 알려 줌)
async function readSheets(file) {
  if (!/\.xlsx$/i.test(file)) throw new Error('엑셀 파일(.xlsx)만 넣을 수 있습니다. .xls·한글 파일이면 .xlsx로 저장해 주세요.');
  let buf;
  try {
    const { size } = await fs.promises.stat(file);
    if (size > 20 * 1024 * 1024) throw new Error('파일이 너무 큽니다.');
    buf = await fs.promises.readFile(file);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') throw new Error('엑셀에서 파일을 저장하고 닫은 뒤 다시 넣어 주세요.');
    throw err;
  }
  return readXlsx(buf);
}
// 같은 이름이 있으면 _2, _3 … (이미 있는 파일은 덮어쓰지 않는다)
async function writeNew(dir, base, data, ext = '.xlsx') {
  await fs.promises.mkdir(dir, { recursive: true });
  for (let n = 1; n < 100; n++) {
    const name = n === 1 ? `${base}${ext}` : `${base}_${n}${ext}`;
    const file = path.join(dir, name);
    try {
      await fs.promises.writeFile(file, data, { flag: 'wx' });
      return { name, path: file };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('같은 이름의 파일이 너무 많습니다. 폴더를 정리해 주세요.');
}
async function pickXlsx(title, dir) {
  const owner = BrowserWindow.getFocusedWindow() ?? win;
  const picked = await dialog.showOpenDialog(owner, { title, defaultPath: fs.existsSync(dir) ? dir : store.root, filters: [{ name: '엑셀 파일', extensions: ['xlsx'] }], properties: ['openFile'] });
  return picked.canceled || !picked.filePaths[0] ? null : picked.filePaths[0];
}
const dutyDir = () => path.join(store.root, '당번');
const exportDir = () => path.join(app.getPath('documents'), '담벼락 내보내기');
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function notifyChanged() {
  for (const w of windows()) w.webContents.send('changed');
}

function windows() {
  return [win, float?.win, ttWin, ...panelWindows().map((p) => p.win)].filter((w) => w && !w.isDestroyed());
}

function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 윈도우 알림. 누르면 click을 하고, 없으면 담벼락을 앞으로 가져온다.
function showBalloon(title, content, { sound = false, click = null } = {}) {
  if (!tray) return;
  onBalloon = click;
  tray.displayBalloon({ title, content, iconType: 'none', noSound: !sound });
}

// ---- 일정 알림과 자동 백업
function startDaily() {
  setTimeout(checkReminders, 8000);
  setInterval(checkReminders, 20000);
  setInterval(checkClasses, 20000);
  setTimeout(dailyBackup, 120000); // 켜자마자는 바쁘므로 조금 뒤에
  setInterval(dailyBackup, 600000);
  for (const name of ['resume', 'unlock-screen']) powerMonitor.on(name, () => setTimeout(checkReminders, 3000));
  setTimeout(checkUpdate, 90000); // 새 버전 확인: 켜고 잠시 뒤, 그다음 하루에 한 번
  setInterval(checkUpdate, 86400000);
}

// ---- 새 버전 알림: 공개 저장소의 최신 Releases 버전과 견준다(보내는 것은 없고 읽기만, 실패하면 조용히 넘어감)
// 먼저 최신 릴리스의 latest.json을 읽고(횟수 제한 없음), 없거나 읽지 못하면 GitHub API로 본다.
// 시험할 때만 WALL_UPDATE_API로 127.0.0.1의 가짜 서버를 쓸 수 있다(그때만 그 서버에서 받는 것을 허용).
const LOCAL_UPDATE = /^http:\/\/127\.0\.0\.1:\d+\//.test(process.env.WALL_UPDATE_API ?? '');
const RELEASES_API = LOCAL_UPDATE ? process.env.WALL_UPDATE_API : 'https://api.github.com/repos/lance06034-glitch/dambyeorak-public/releases/latest';
const LATEST_JSON = LOCAL_UPDATE ? new URL('latest.json', process.env.WALL_UPDATE_API).href : updater.LATEST_URL;
const DOWNLOAD_BASE = LOCAL_UPDATE ? new URL('download/', process.env.WALL_UPDATE_API).href : updater.DOWNLOAD_PREFIX;
const RELEASES_PAGE = 'https://github.com/lance06034-glitch/dambyeorak-public/releases/latest';
let updateInfo = null; // { version, url, asset: { name, url, size, sha256 } | null, app: { …, electron } | null }
function newerVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}
async function latestRelease() {
  try {
    const res = await fetch(LATEST_JSON, { redirect: 'follow', headers: { 'user-agent': 'dambyeorak' }, signal: AbortSignal.timeout(15000) });
    if (res.ok && updater.okFinalUrl(res.url || LATEST_JSON, LOCAL_UPDATE)) {
      const text = await res.text();
      const info = text.length < 65536 ? updater.parseLatest(JSON.parse(text), { base: DOWNLOAD_BASE }) : null;
      if (info) return info;
    }
  } catch {
    // latest.json이 없는 옛 릴리스이거나 못 읽으면 API로 본다.
  }
  const res = await fetch(RELEASES_API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'dambyeorak' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) return null;
  const release = await res.json();
  const version = String(release?.tag_name ?? '').replace(/^v/, '');
  return /^\d+\.\d+\.\d+$/.test(version) ? { version, asset: updater.pickAsset(release, version, { allowLocal: LOCAL_UPDATE }), app: null } : null;
}
async function checkUpdate({ force = false } = {}) {
  if (!force && settings.get().updateCheck === false) return updateInfo;
  try {
    const latest = await latestRelease();
    if (!latest) return updateInfo;
    const next = newerVersion(latest.version, app.getVersion()) ? { version: latest.version, url: RELEASES_PAGE, asset: latest.asset, app: latest.app } : null;
    if (JSON.stringify(next) !== JSON.stringify(updateInfo)) { updateInfo = next; notifyChanged(); }
  } catch {
    // 인터넷이 없거나 학교망에서 막혀도 그냥 넘어간다.
  }
  return updateInfo;
}

// ---- 새 버전 자동 설치: 받기 → 풀기·확인 → 담벼락을 끄면 도우미가 파일을 바꾸고 다시 켠다.
let install = { phase: 'idle', percent: 0, message: '' }; // idle | download | extract | ready | error
let pendingUpdate = null; // { src, keep, version, relaunch, appOnly } 끌 때 바꿀 것
let updateDone = null; // 다시 켠 뒤 보여 줄 결과 { ok, version, message }
let folderWritable = null;
const updateStage = () => path.join(app.getPath('temp'), 'dambyeorak-update');
const updateResultFile = () => path.join(app.getPath('userData'), 'update-result.json');
function setInstall(next) {
  install = next;
  notifyChanged();
}
// 받는 중 몇 %인지는 화면 전체를 다시 읽지 않고 그 값만 보낸다.
function sendInstallProgress() {
  for (const w of windows()) w.webContents.send('install-progress', { ...install, why: null });
}
// 자동으로 바꿀 수 없는 까닭(없으면 null)
function installWhy() {
  if (process.platform !== 'win32') return '윈도우에서만 자동으로 바꿀 수 있습니다.';
  if (!app.isPackaged) return '개발용으로 켠 담벼락이라 자동으로 바꾸지 않습니다.';
  if (path.basename(process.execPath).toLowerCase() !== updater.EXE.toLowerCase()) return '실행 파일 이름이 바뀌어 있어 자동으로 바꿀 수 없습니다.';
  folderWritable ??= updater.writable(path.dirname(process.execPath));
  if (!folderWritable) return '담벼락 폴더가 Program Files처럼 쓸 수 없는 곳에 있어 자동으로 바꿀 수 없습니다.';
  if (updateInfo && !updater.packagesFor(updateInfo, process.versions.electron).length) return '이 버전에는 받을 zip 파일이 없습니다.';
  return null;
}
async function installUpdate() {
  if (install.phase === 'download' || install.phase === 'extract') return state();
  if (install.phase === 'ready' && pendingUpdate) {
    await quitForUpdate();
    return state();
  }
  const info = updateInfo;
  if (!info) throw new Error('받을 새 버전이 없습니다. ‘지금 확인’을 먼저 눌러 주세요.');
  const why = installWhy();
  if (why) throw new Error(why);
  const stage = updateStage();
  // Electron이 같으면 앱 부분만(몇 MB) 받고, 없거나 실패하면 전체(약 140MB)를 받는다.
  const picks = updater.packagesFor(info, process.versions.electron);
  setInstall({ phase: 'download', percent: 0, message: '' });
  try {
    let lastErr = null;
    for (const pick of picks) {
      try {
        await fs.promises.rm(stage, { recursive: true, force: true });
        await fs.promises.mkdir(stage, { recursive: true });
        const zip = path.join(stage, pick.name);
        let shown = 0;
        install = { phase: 'download', percent: 0, message: '' };
        sendInstallProgress();
        await updater.download({
          url: pick.url,
          size: pick.size,
          sha256: pick.sha256,
          file: zip,
          allowLocal: LOCAL_UPDATE,
          onProgress: (p) => {
            const pc = Math.floor(p * 100);
            if (pc >= shown + 2) { shown = pc; install = { ...install, percent: pc }; sendInstallProgress(); }
          },
        });
        setInstall({ phase: 'extract', percent: 100, message: '' });
        await updater.extract(zip, path.join(stage, '새 버전'));
        const src = updater.checkExtracted(path.join(stage, '새 버전'), info.version, { appOnly: pick.appOnly });
        await fs.promises.rm(zip, { force: true });
        pendingUpdate = { src, keep: path.join(stage, '이전'), version: info.version, relaunch: false, appOnly: pick.appOnly };
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        console.error('[update]', pick.name, err?.message);
      }
    }
    if (lastErr) throw lastErr;
    setInstall({ phase: 'ready', percent: 100, message: '' });
  } catch (err) {
    pendingUpdate = null;
    fs.rm(stage, { recursive: true, force: true }, () => {});
    setInstall({ phase: 'error', percent: 0, message: friendly(err) });
    throw err;
  }
  await quitForUpdate();
  return state();
}
// 고치던 원문이 있으면 먼저 묻고, 끄기로 하면 끈 뒤 바꾸고 다시 켠다.
async function quitForUpdate() {
  pendingUpdate.relaunch = true;
  if (!(await requestQuit())) pendingUpdate.relaunch = false;
}
function launchUpdateHelper() {
  const p = pendingUpdate;
  pendingUpdate = null;
  try {
    updater.launchHelper(
      { pid: process.pid, src: p.src, dst: path.dirname(process.execPath), keep: p.keep, result: updateResultFile(), version: p.version, from: app.getVersion(), relaunch: p.relaunch, args: process.argv.slice(1), appOnly: p.appOnly },
      // 앱 부분만 받았으면 새 exe가 없으므로 지금 담벼락.exe로 도우미를 돌린다.
      { runner: p.appOnly ? process.execPath : path.join(p.src, updater.EXE), stage: updateStage(), log: path.join(app.getPath('userData'), 'update-log.txt') },
    );
  } catch (err) {
    console.error('[update]', err);
  }
}

// ---- 바로 가기 상태는 잠깐 기억해 둔다(state()를 자주 부르므로)
let launcherCache = null;
function launcherState() {
  if (!launcherCache || Date.now() - launcherCache.at > 30000) launcherCache = { at: Date.now(), value: launchers.status() };
  return launcherCache.value;
}

// ---- 수업 시작 전 알림(시간표 창에서 켬). 20초마다 보고, 같은 수업은 한 번만 알린다.
const classAlerted = new Set();
const holidayYears = new Map();
function holidaysFor(day) {
  const y = Number(day.slice(0, 4));
  if (!holidayYears.has(y)) holidayYears.set(y, holidaysOf(y));
  return holidayYears.get(y);
}
function checkClasses() {
  const tt = timetable?.get();
  if (!tt?.alert || quitting) return;
  const d = new Date();
  const day = localDate(d);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  for (const l of lessonsToAlert(tt, day, time, holidaysFor(day))) {
    if (classAlerted.has(l.key)) continue;
    classAlerted.add(l.key);
    showBalloon(`${tt.alertBefore}분 뒤 ${l.no}교시`, `${l.text} (${l.start}~${l.end})`, { sound: settings.get().reminders?.sound, click: () => openTimetable() });
  }
  if (classAlerted.size > 50) classAlerted.clear();
}

let checking = false;
async function checkReminders() {
  if (checking || quitting) return;
  checking = true;
  try {
    const options = settings.get().reminders;
    // 반복 일정은 오늘 앞뒤 사흘을 날마다 펼쳐서 본다(놓친 알림은 이틀 전까지).
    const today = localDate();
    const message = reminders.check(expandEvents(await store.listEvents(), addDays(today, -3), addDays(today, 3)), options);
    if (!message) return;
    showBalloon(message.title, message.body, { sound: options.sound, click: () => openDate(message.target) });
    notifyChanged();
  } catch (err) {
    console.error('[reminders]', err); // 일정 파일을 읽지 못하면 다음번에 다시 본다.
  } finally {
    checking = false;
  }
}

// open: 그 글을 바로 연다.
// ---- CSV 표 창(예산 장부 등). 즐겨찾기의 .csv 바로 가기를 누르면 담벼락 안 표로 연다.
// 창은 즐겨찾기 id로만 파일을 찾는다(화면이 아무 경로나 읽고 쓰지 못하게).
const tableWins = new Map(); // 즐겨찾기 id → 창
const TABLE_MAX_BYTES = 2 * 1024 * 1024;
const isCsv = (p) => typeof p === 'string' && /\.csv$/i.test(p);

function openTable(id, name) {
  const old = tableWins.get(id);
  if (old && !old.isDestroyed()) {
    if (old.isMinimized()) old.restore();
    old.show();
    old.focus();
    return;
  }
  const w = new BrowserWindow({
    width: 980,
    height: 620,
    minWidth: 520,
    minHeight: 320,
    show: false,
    title: `${name} - 담벼락`,
    icon: ICON,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e1b' : '#eceeea',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('did-finish-load', () => w.webContents.setZoomFactor(settings.get().zoom));
  w.once('ready-to-show', () => w.show());
  // 닫을 때 화면에 남은 고친 내용을 먼저 저장하게 한다(1.5초 안에 답이 없으면 그냥 닫는다).
  w.on('close', (e) => {
    if (w.saved || quitting) return;
    e.preventDefault();
    w.webContents.send('table-flush');
    setTimeout(() => { if (!w.isDestroyed()) { w.saved = true; w.close(); } }, 1500);
  });
  w.on('closed', () => { if (tableWins.get(id) === w) tableWins.delete(id); });
  tableWins.set(id, w);
  w.loadFile(INDEX, { hash: `table/${id}` });
}

// ---- 내 시간표 창(#timetable). 고친 것은 창에서 잠시 뒤 저절로 저장하고, 닫기 전에 한 번 더 저장하게 한다.
function openTimetable() {
  if (ttWin && !ttWin.isDestroyed()) {
    if (ttWin.isMinimized()) ttWin.restore();
    ttWin.show();
    ttWin.focus();
    return;
  }
  const w = new BrowserWindow({
    width: 780,
    height: 500,
    minWidth: 520,
    minHeight: 340,
    show: false,
    title: '내 시간표 - 담벼락',
    icon: ICON,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e1b' : '#eceeea',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('did-finish-load', () => w.webContents.setZoomFactor(settings.get().zoom));
  w.once('ready-to-show', () => w.show());
  w.on('close', (e) => {
    if (w.saved || quitting) return;
    e.preventDefault();
    w.webContents.send('table-flush');
    setTimeout(() => { if (!w.isDestroyed()) { w.saved = true; w.close(); } }, 1500);
  });
  w.on('closed', () => { if (ttWin === w) ttWin = null; });
  ttWin = w;
  w.loadFile(INDEX, { hash: 'timetable' });
}

// 책등의 '예산 장부'는 저장 폴더의 '예산 장부.csv'를 연다(없으면 열 이름만 넣어 만든다).
const LEDGER = 'ledger';
const LEDGER_HEADER = ['날짜', '사업명', '예산 과목', '내용', '품의액', '지출액', '메모'];
const ledgerPath = () => path.join(store.root, '예산 장부.csv');

async function tableFile(id) {
  if (String(id) === LEDGER) return { name: '예산 장부', path: ledgerPath() };
  const target = await store.linkTarget(String(id));
  if (!isCsv(target.path)) throw new Error('CSV 파일 즐겨찾기가 아닙니다.');
  return target;
}

// 알림 풍선을 눌러도 위쪽 알림 줄은 남긴다(줄의 '보기'나 ✕로 치운다). 사용자 요청.
function openDate({ date, id, open = false }) {
  if (!win || win.isDestroyed()) return;
  showApp();
  win.webContents.send('show-date', { date, id, open });
  notifyChanged();
}

const backupDir = () => settings.get().backup.dir ?? path.join(app.getPath('documents'), BACKUP_NAME);

// 지금 저장 폴더를 지금 백업 폴더에 마지막으로 백업한 기록
function lastBackup() {
  const last = settings.get().backupLast;
  return last && path.resolve(last.root) === path.resolve(store.root) && inside(last.folder, backupDir()) ? last : null;
}

async function backupNow() {
  if (backingUp) throw new Error('지금 백업하고 있습니다.');
  backingUp = true;
  notifyChanged();
  try {
    settings.set({ backupLast: await runBackup({ root: store.root, dir: backupDir(), computer: os.hostname(), make: !settings.get().backup.dir }) });
    backupError = null;
  } catch (err) {
    console.error('[backup]', err);
    if (err.code === 'ENOSPC') backupError = '백업할 디스크에 남은 공간이 없습니다.';
    else backupError = err.code ? '백업 폴더에 쓰지 못했습니다. 백업 폴더를 확인해 주세요.' : err.message;
    throw new Error(backupError);
  } finally {
    backingUp = false;
    notifyChanged();
  }
}

// 하루에 한 번. 실패하면 10분마다 다시 해 본다.
async function dailyBackup() {
  const last = lastBackup();
  if (!settings.get().backup.on || backingUp || quitting || (last && localDate(new Date(last.at)) === localDate())) return;
  await backupNow().catch(() => {}); // 까닭은 backupError에 적혀 화면에 나온다.
}

// 온라인 드라이브(원드라이브·구글 드라이브·드롭박스·마이박스) 폴더면 PC가 고장 나도 남는다.
function onlineFolder(p) {
  const full = path.resolve(p).toLowerCase();
  const roots = [process.env.OneDrive, process.env.OneDriveCommercial, process.env.OneDriveConsumer].filter(Boolean).map((r) => path.resolve(r).toLowerCase());
  return roots.some((r) => full === r || full.startsWith(r + path.sep)) || /[\\/](onedrive|google drive|내 드라이브|my drive|dropbox|mybox)([\\/ -]|$)/i.test(full);
}

function backupState() {
  const { on, dir } = settings.get().backup;
  const last = lastBackup();
  const disk = (p) => path.parse(path.resolve(p)).root.toLowerCase();
  // 기록과 백업이 같은 디스크라 함께 잃을 수 있는지(어느 한쪽이 온라인 드라이브면 괜찮다)
  const sameDisk = disk(backupDir()) === disk(store.root) && !onlineFolder(backupDir()) && !onlineFolder(store.root);
  return {
    on,
    dir: backupDir(),
    isDefault: !dir,
    running: backingUp,
    error: on ? backupError : null,
    last: last && { at: last.at, total: last.total, failed: last.failed },
    sameDisk,
    drive: disk(store.root).replace(/[\\/]+$/, '').toUpperCase(),
    diskOk: settings.get().backupDiskOk === true, // '이대로 두기'를 눌렀음
    overdue: Boolean(on && backupError && (!last || Date.now() - Date.parse(last.at) > 3 * 86400000)),
  };
}

// ---- 쿨메신저
// 쿨메신저 자체는 건드리지 않는다. 받은 파일 폴더만 파일함으로 연결해 읽는다.
const messengerDefault = () => path.join(app.getPath('documents'), 'CoolMessenger Files', 'Received Files');

function messengerState() {
  const { box, path: linked } = settings.get().messenger;
  const found = messengerDefault();
  return { box, path: linked, detected: !box && fs.existsSync(found) ? found : null };
}

async function linkMessenger(folder) {
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error('폴더를 찾을 수 없습니다.');
  const list = await boxes.list();
  let id = list.find((b) => path.resolve(b.path).toLowerCase() === path.resolve(folder).toLowerCase())?.id;
  if (!id) {
    const names = new Set(list.map((b) => b.name));
    let name = '쿨메신저 받은 파일';
    for (let n = 2; names.has(name); n++) name = `쿨메신저 받은 파일 ${n}`;
    id = (await changeBoxes(boxes.create({ name, outside: folder, group: 'date' }))).id;
  }
  settings.set({ messenger: { box: id, path: folder } });
  return state();
}

// ---- 다른 프로그램을 쓰는 중에도 먹는 단축키. 키는 설정에서 바꿀 수 있다(settings.keys).
const KEY_ACTIONS = {
  toggle: { label: '담벼락 앞으로 꺼내기·뒤로 보내기', def: 'Control+Alt+D', run: () => toggleApp(), always: true },
  quickSave: { label: '복사한 글 오늘 날짜에 바로 저장', def: 'Control+Alt+Q', run: () => quickSave('quickSave'), always: true },
  quickPaste: { label: '복사한 글 바로 저장 (둘째 키)', def: 'Control+Alt+V', run: () => quickSave('quickPaste'), setting: 'quickPaste' },
  quickMemo: { label: '빠른 메모 창', def: 'Control+Alt+N', run: () => memo?.toggle(), setting: 'quickMemo' },
  snippets: { label: '문구 상자', def: 'Control+Alt+M', run: () => picker?.toggle(), setting: 'snippetKey' },
};
const ACCEL_RE = /^(?:(?:Control|Alt|Shift|Super)\+){1,3}(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4]))$/;
const registered = new Map(); // 기능 → 지금 잡고 있는 키
let keyPause = null; // 새 키를 받는 동안 잠시 놓아 둔 것을 되돌리는 타이머
const keyFor = (action) => settings.get().keys?.[action] || KEY_ACTIONS[action].def;
const keyOn = (action) => KEY_ACTIONS[action].always || settings.get()[KEY_ACTIONS[action].setting] !== false;
const prettyKey = (accel) => String(accel).replace('Control', 'Ctrl').replace('Super', 'Win').split('+').join(' + ');

// 키 모양이 맞는지(src/keys.mjs의 accelProblem과 같은 규칙):
// Ctrl·Alt·Win 가운데 하나는 꼭 있어야 하고(Shift만으로는 글자 입력과 겹친다),
// 글자·숫자는 꾸밈키 둘 이상(Ctrl + C처럼 하나면 다른 프로그램 키를 빼앗는다), Alt + F4는 안 된다.
function isAccel(accel) {
  if (!ACCEL_RE.test(accel)) return false;
  const mods = accel.split('+');
  const key = mods.pop();
  if (new Set(mods).size !== mods.length || !mods.some((m) => m !== 'Shift')) return false;
  if (!/^F\d+$/.test(key) && mods.length < 2) return false;
  return !(key === 'F4' && mods.includes('Alt'));
}

function releaseKeys() {
  for (const accel of registered.values()) globalShortcut.unregister(accel);
  registered.clear();
}

// 설정대로 모두 다시 잡는다. 잡지 못한 키(다른 프로그램이 쓰는 키)는 false, 꺼 둔 것은 null
function applyKeys() {
  clearTimeout(keyPause);
  releaseKeys();
  for (const [action, k] of Object.entries(KEY_ACTIONS)) {
    if (!keyOn(action)) {
      globalKeys[action] = null;
      continue;
    }
    const accel = keyFor(action);
    let ok = false;
    try {
      ok = globalShortcut.register(accel, () => { trimmer?.soon(); return k.run(); }); // 창을 열면 포커스를 받아 다시 멈춘다
    } catch {
      ok = false;
    }
    globalKeys[action] = ok;
    if (ok) registered.set(action, accel);
  }
  refreshTray();
}

// 예전 이름(설정 켜고 끄기에서 부른다)
const applySnippetKey = applyKeys;
const applyQuickMemo = applyKeys;
const applyQuickPaste = applyKeys;

// ---- 문구 숫자 키: (처음은) Ctrl + Alt + 1~0을 누르면 그 번호에 넣은 문구를 쓰던 칸에 바로 넣는다.
// 빈칸을 묻지 않고 양식만 넣는다({이름}은 비우고 {이름=값}은 그 값, 날짜는 채움). 내용은 붙인 뒤 공문에서 쓴다. 한글 양식 파일은 사본을 만들어 연다.
// 함께 누를 키를 Shift로 바꾸면 기호(! @ # …)를 칠 때 쓰는 키와 겹치므로, 문구를 넣은 번호만 잡고, 담벼락 창을 보고 있을 때는 잡지 않는다.
const PHRASE_NUMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const PHRASE_DEFAULTS = { 1: 6, 2: 7, 3: 8 }; // 1 일반 공문, 2 품의, 3 출결 공문(기본 문구 번호)
const phraseHeld = new Map(); // 번호 → 지금 잡고 있는 키
const phraseOk = {}; // 번호 → 마지막으로 잡아 본 결과(false면 다른 프로그램이 씀)
let phraseGen = 0;
let phraseLast = 0;
const phraseMod = () => settings.get().phraseMod ?? 'Control+Alt';
const phraseAccel = (n, mod = phraseMod()) => `${mod}+${n}`;
const ourWindowFocused = () => BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isFocused());

function releasePhrases() {
  for (const accel of phraseHeld.values()) globalShortcut.unregister(accel);
  phraseHeld.clear();
}

// 설정대로 다시 잡는다. 담벼락 창이 앞에 있거나 꺼 두었으면 놓기만 한다.
async function applyPhrases() {
  const gen = ++phraseGen;
  releasePhrases();
  const s = settings.get();
  if (s.phraseOn === false || ourWindowFocused()) return;
  let ids;
  try {
    ids = new Set((await snippets.list()).map((i) => i.id));
  } catch {
    return;
  }
  if (gen !== phraseGen || ourWindowFocused()) return;
  const taken = new Set([...registered.values()].map((a) => a.toLowerCase()));
  for (const [n, id] of Object.entries(s.phraseKeys ?? {})) {
    if (!PHRASE_NUMS.includes(n) || !ids.has(id)) continue; // 지운 문구의 번호는 잡지 않는다(기호를 그대로 칠 수 있게)
    const accel = phraseAccel(n);
    let ok = false;
    if (!taken.has(accel.toLowerCase())) {
      try {
        ok = globalShortcut.register(accel, () => { trimmer?.soon(); return usePhrase(n); });
      } catch {
        ok = false;
      }
    }
    phraseOk[n] = ok;
    if (ok) phraseHeld.set(n, accel);
  }
}

// 문구를 클립보드에 넣는다. 글자와 함께 글꼴(기본 굴림체)을 적은 HTML도 넣어, 붙인 곳의 글씨체가 바뀌지 않게 한다.
// Electron 45의 클립보드는 W3C 방식이다: write([new ClipboardItem({...})])와 writeText 모두 Promise라 끝날 때까지 기다린다.
// 다 넣은 뒤 정말 들어갔는지 읽어 보고, 아니면 멈춘다(예전 내용이 붙여 넣어지지 않게).
const sameText = (a, b) => String(a ?? '').replace(/[\r\u00A0]/g, '').replace(/\s+$/, '') === String(b ?? '').replace(/[\r\u00A0]/g, '').replace(/\s+$/, '');
async function putPhrase(text) {
  const font = settings.get().pasteFont ?? '굴림체';
  const plain = forPaste(text);
  if (font === 'none') await clipboard.writeText(plain);
  else {
    try {
      await clipboard.write([new ClipboardItem({ 'text/plain': plain, 'text/html': pasteHtml(text, font) })]);
    } catch (err) {
      console.error('[putPhrase] html', err);
      await clipboard.writeText(plain); // 글꼴을 못 넣어도 글자는 넣는다
    }
  }
  if (!sameText(await clipboard.readText(), plain)) throw new Error('클립보드에 문구를 넣지 못했습니다. 다시 눌러 주세요.');
}

async function usePhrase(n) {
  const now = Date.now();
  if (now - phraseLast < 600) return; // 꾹 누르고 있어도 한 번만
  phraseLast = now;
  let item;
  try {
    item = await snippets.get(settings.get().phraseKeys?.[n]);
  } catch {
    flash([`${prettyKey(phraseAccel(n))}에 넣은 문구를 찾을 수 없습니다`, '담벼락 문구 화면에서 다시 골라 주세요.'], true);
    return;
  }
  quickLog(`phrase ${n}`);
  try {
    if (item.file) {
      await ipcHandlers.openTemplateCopy(item.id);
      return;
    }
    const target = winInput.foreground();
    await putPhrase(formOnly(item.body));
    if (!(await winInput.pasteInto(target))) flash([`‘${item.name}’을(를) 복사했습니다`, '붙여 넣을 곳에서 Ctrl + V를 누르세요.']);
  } catch (err) {
    flash([`‘${item.name}’을(를) 넣지 못했습니다`, friendly(err)], true);
  }
}

// 바로 저장 단축키가 눌렸는지와 결과만 적는다(글 내용은 적지 않는다). 안 될 때 원인을 찾는 데 쓴다.
const QUICK_LOG_MAX = 100 * 1024;
function quickLog(line) {
  const file = path.join(app.getPath('userData'), 'quick-save.log');
  fs.stat(file, (err, stat) => {
    const write = () => fs.appendFile(file, `${new Date().toISOString()} ${line}\n`, () => {});
    if (!err && stat.size > QUICK_LOG_MAX) fs.rename(file, `${file}.old`, write);
    else write();
  });
}

// 윈도우 알림이 꺼져 있어도 보이도록, 화면 오른쪽 아래에 잠깐 뜨는 작은 표시. 누르거나 고를 수 없고 포커스도 가져가지 않는다.
// 사라질 때 창을 없앤다(다음에 다시 만든다).
let flashWin = null;
let flashTimer = null;
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function flash(lines, bad = false) {
  try {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const width = 380;
    const height = 34 + 22 * [].concat(lines).length;
    if (!flashWin || flashWin.isDestroyed()) {
      flashWin = new BrowserWindow({
        width, height, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
        title: '담벼락 바로 저장 알림', skipTaskbar: true, alwaysOnTop: true, focusable: false, backgroundColor: '#24323f',
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, spellcheck: false },
      });
      flashWin.setIgnoreMouseEvents(true);
      flashWin.setAlwaysOnTop(true, 'screen-saver');
    }
    flashWin.setBounds({ x: area.x + area.width - width - 16, y: area.y + area.height - height - 16, width, height });
    const [head, ...rest] = [].concat(lines);
    const html = `<!doctype html><meta charset="utf-8"><title>담벼락 바로 저장 알림</title><body style="margin:0;height:100vh;box-sizing:border-box;padding:14px 18px;font:14px 'Malgun Gothic',sans-serif;color:#fff;background:${bad ? '#7a2a22' : '#24323f'};overflow:hidden"><b style="font-size:15px">${escapeHtml(head)}</b>${rest.map((r) => `<div style="margin-top:4px;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(r)}</div>`).join('')}</body>`;
    flashWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    flashWin.showInactive();
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      if (flashWin && !flashWin.isDestroyed()) flashWin.destroy();
      flashWin = null;
    }, 2800);
  } catch (err) {
    console.error('[flash]', err);
  }
}

// 창을 열지 않고 복사한 글을 오늘 날짜에 저장한다.
async function quickSave(key = '') {
  const balloon = (content) => showBalloon('담벼락', content);
  // Electron 45부터 clipboard.readText()는 바로 글이 아니라 Promise를 돌려준다. 기다려서 글로 바꾼다.
  let text = '';
  try {
    text = String((await clipboard.readText()) ?? '');
  } catch (err) {
    quickLog(`${key}: could not read clipboard (${err?.message ?? 'error'})`);
  }
  const date = localDate();
  const dayText = `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;
  if (!text.trim()) {
    quickLog(`${key}: nothing copied`);
    flash(['복사한 글이 없습니다', '글을 먼저 복사(Ctrl + C)한 뒤 눌러 주세요.'], true);
    return balloon('복사한 글이 없습니다. 글을 먼저 복사해 주세요.');
  }
  if (lastQuick && lastQuick.text === text && lastQuick.date === date) {
    quickLog(`${key}: same text again, not saved`);
    flash(['방금 저장한 글입니다', '같은 글은 다시 저장하지 않았습니다.']);
    return balloon('방금 저장한 글입니다. 다시 저장하지 않았습니다.');
  }
  // 저장이 끝나기 전에 한 번 더 눌러도 두 번 저장하지 않도록 먼저 적어 둔다.
  const mine = { text, date, id: null };
  lastQuick = mine;
  try {
    const note = await store.createNote({ date, text });
    mine.id = note.id;
    const found = await store.foundCount(note.id).catch(() => 0);
    quickLog(`${key}: saved to ${date}${found ? `, ${found} dates found` : ''}`);
    flash([`오늘(${dayText}) 기록에 저장했습니다`, note.summary, ...(found > 0 ? [`날짜 ${found}개를 찾았습니다. 담벼락에서 일정으로 넣을 수 있습니다.`] : [])]);
    if (found > 0) showBalloon('담벼락', `오늘 기록에 저장했습니다.\n${note.summary}\n날짜 ${found}개를 찾았습니다. 눌러서 일정이나 할 일로 넣으세요.`, { click: () => openDate({ date, id: note.id, open: true }) });
    else balloon(`오늘 기록에 저장했습니다.\n${note.summary}`);
    if (win && !win.isDestroyed()) win.webContents.send('quick-saved', { id: note.id, date });
  } catch (err) {
    if (lastQuick === mine) lastQuick = null;
    console.error('[quickSave]', err);
    quickLog(`${key}: failed (${err?.code ?? 'error'})`);
    flash(['저장하지 못했습니다', friendly(err)], true);
    balloon(friendly(err));
  }
}

// 누른 글 하나만 AI로 보내 요약하고, 글과 따로 저장한다. 원문은 바꾸지 않는다.
async function summarizeNote(id) {
  if (summarizing.has(id)) throw new Error('이미 요약하고 있습니다.');
  const apiKey = keys.get();
  const home = store; // 요약하는 사이에 저장 폴더를 바꿔도 읽은 곳에 저장한다.
  summarizing.add(id);
  try {
    const note = await home.readNote(id);
    const result = await summarizeText({ apiKey, date: note.date, text: note.text });
    return await home.saveAi(id, note.text, result);
  } finally {
    summarizing.delete(id);
  }
}

function drawerWidth() {
  const { drawer, floating, zoom, drawerWidth: width } = settings.get();
  return drawer && !floating ? Math.round(((width ?? 220) + DRAWER_GAP) * zoom) : 0;
}

const groupFocused = () => windows().some((w) => w.isFocused());

function sendHint(value) {
  for (const w of windows()) w.webContents.send('dock-hint', value);
}

function openFloat(bounds) {
  const made = createFloat({
    parent: win,
    bounds,
    page: INDEX,
    preload: path.join(__dirname, 'preload.cjs'),
    icon: ICON,
    background: nativeTheme.shouldUseDarkColors ? '#222622' : '#e1e5dd',
    zoom: () => settings.get().zoom,
    pinned: () => settings.get().pinned && pin.available,
    groupFocused,
    edge: settings.get().floatEdge, // 지난번에 붙여 둔 화면 끝
    onDock: dock,
    onSave: (value) => settings.set({ floatBounds: value }),
    onSaveEdge: (value) => settings.set({ floatEdge: value }),
    onHint: sendHint,
    isQuitting: () => quitting,
  });
  float = made;
  made.win.on('closed', () => { if (float === made) float = null; });
  // 떼어 둔 창에서 다른 프로그램으로 넘어가면 담벼락도 함께 뒤로 보낸다.
  made.win.on('blur', () => setTimeout(() => { if (!groupFocused() && win && !win.isDestroyed()) pin.sink(); }, 70));
}

// 즐겨찾기를 따로 떼어 낸다. bounds가 없으면 지난번 자리나 담벼락 옆에 둔다.
function detach(bounds) {
  if (float) return;
  // 담벼락에서 끌어 떼는 것은 새 자리에 두는 것이다. 단축키로 떼면 지난번처럼 화면 끝에 다시 붙는다.
  settings.set({ floating: true, drawer: true, ...(bounds ? { floatEdge: null } : {}) });
  placer.setDrawer(drawerWidth());
  openFloat(bounds ?? floatPlace());
  notifyChanged();
}

function floatPlace() {
  const main = win.getBounds();
  const { floatBounds } = settings.get();
  if (floatBounds && !nearDock(floatBounds, main)) return floatBounds;
  const { workArea } = screen.getDisplayMatching(main);
  const left = main.x - FLOAT_SIZE.width - 60;
  return { ...FLOAT_SIZE, x: left >= workArea.x ? left : main.x + 80, y: main.y + 60 };
}

// 떼어 둔 즐겨찾기를 담벼락 왼쪽에 붙이고 펼친다.
function dock() {
  if (!float) return;
  const old = float;
  float = null;
  settings.set({ floating: false, drawer: true });
  old.destroy();
  placer.setDrawer(drawerWidth());
  sendHint(false);
  notifyChanged();
}

// ---- 즐겨찾기처럼 떼어 둘 수 있는 다른 기능들(문구, 파일함, 찾기)
const PANELS = { snippets: '문구·양식', files: '파일함', search: '찾기' };
const PANEL_SIZE = { width: 380, height: 560 };
const panelFloats = new Map(); // 이름 → 떼어 둔 창
const panelConf = (name) => settings.get().panels?.[name] ?? {};
const savePanel = (name, patch) => settings.set({ panels: { ...settings.get().panels, [name]: { ...panelConf(name), ...patch } } });
const panelWindows = () => [...panelFloats.values()];

function panelPlace(name) {
  const main = win.getBounds();
  const { bounds } = panelConf(name);
  if (bounds && !nearDock(bounds, main)) return bounds;
  const { workArea } = screen.getDisplayMatching(main);
  const n = Object.keys(PANELS).indexOf(name);
  return { ...PANEL_SIZE, x: Math.max(workArea.x, main.x + 120 + n * 30), y: main.y + 80 + n * 30 };
}

function openPanelFloat(name, bounds) {
  const made = createFloat({
    parent: win,
    bounds,
    hash: `panel-${name}`,
    title: `담벼락 ${PANELS[name]}`,
    size: PANEL_SIZE,
    page: INDEX,
    preload: path.join(__dirname, 'preload.cjs'),
    icon: ICON,
    background: nativeTheme.shouldUseDarkColors ? '#222622' : '#e1e5dd',
    zoom: () => settings.get().zoom,
    pinned: () => settings.get().pinned && pin.available,
    groupFocused,
    edge: panelConf(name).edge ?? null,
    onDock: () => dockPanel(name),
    onSave: (value) => savePanel(name, { bounds: value }),
    onSaveEdge: (value) => savePanel(name, { edge: value }),
    onHint: sendHint,
    isQuitting: () => quitting,
  });
  panelFloats.set(name, made);
  made.win.on('closed', () => { if (panelFloats.get(name) === made) panelFloats.delete(name); });
  made.win.on('blur', () => setTimeout(() => { if (!groupFocused() && win && !win.isDestroyed()) pin.sink(); }, 70));
  return made;
}

// 떼어 낸다. 이미 떼어 두었으면 앞으로 꺼낸다. bounds가 있으면(끌어 뗄 때) 그 자리에 둔다.
function detachPanel(name, bounds) {
  if (!PANELS[name]) throw new Error('떼어 둘 수 없는 기능입니다.');
  const open = panelFloats.get(name);
  if (open) {
    open.raise();
    open.win.focus();
    return;
  }
  savePanel(name, { floating: true, ...(bounds ? { edge: null } : {}) });
  openPanelFloat(name, bounds ?? panelPlace(name));
  notifyChanged();
}

// 담벼락에 다시 붙이고 그 기능을 옆에 연다.
function dockPanel(name, { open = true } = {}) {
  const made = panelFloats.get(name);
  if (!made) return;
  panelFloats.delete(name);
  savePanel(name, { floating: false });
  made.destroy();
  sendHint(false);
  notifyChanged();
  if (open && win && !win.isDestroyed()) win.webContents.send('open-pane', name);
}

function createWindow() {
  const { place, oldBounds, pinned, maximized, zoom } = settings.get();
  const start = initialPlace(place, oldBounds);
  const area = start.display.workArea;
  dirty = false;
  win = new BrowserWindow({
    x: area.x,
    y: area.y,
    width: Math.min(MIN.width, area.width),
    height: Math.min(MIN.height, area.height),
    minWidth: MIN.width,
    minHeight: MIN.height,
    frame: false,
    show: false,
    fullscreenable: false,
    title: '담벼락',
    icon: ICON,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1e1b' : '#eceeea',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  const current = win;
  placer = createPlacer(current, start, (value) => settings.set({ place: value }), drawerWidth());
  placer.first();
  pin = createDesktopPin(current, { groupFocused });

  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  current.webContents.on('will-navigate', (e) => e.preventDefault());
  current.webContents.on('did-finish-load', () => {
    dirty = false;
    current.webContents.setZoomFactor(settings.get().zoom);
  });
  current.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    // 닫기를 막는 도중에 바로 끄면 창만 사라지고 프로그램이 남는다. 이 처리가 끝난 뒤에 끈다.
    setImmediate(requestQuit);
  });
  // 윈도우를 끌 때는 막지 않는다.
  current.on('query-session-end', () => { quitting = true; sessionEnding = true; });
  current.on('session-end', () => { quitting = true; sessionEnding = true; });
  for (const name of ['maximize', 'unmaximize']) {
    current.on(name, () => {
      if (settings.get().maximized !== current.isMaximized()) settings.set({ maximized: current.isMaximized() });
      notifyChanged();
    });
  }
  current.on('hide', () => { float?.win.hide(); for (const p of panelWindows()) if (!p.win.isDestroyed()) p.win.hide(); });
  current.on('show', () => { float?.show(); for (const p of panelWindows()) p.show(); });
  current.once('ready-to-show', () => {
    current.showInactive();
    if (maximized) current.maximize(); // 잠그기 전에 먼저 키운다.
    pin.setPinned(pinned && pin.available);
    placer.setLocked(pinned && pin.available);
    if (settings.get().floating) openFloat(floatPlace());
    for (const name of Object.keys(PANELS)) if (panelConf(name).floating) openPanelFloat(name, panelPlace(name)); // 지난번에 떼어 둔 기능
  });
  current.loadFile(INDEX);
}

// 끄기 전에, 고치던 원문이 있으면 먼저 물어본다.
let asking = false;
async function requestQuit(relaunch = false) {
  if (asking) return false;
  if (dirty && win && !win.isDestroyed()) {
    asking = true;
    showApp();
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      title: '담벼락',
      message: '고치던 원문이 아직 저장되지 않았습니다.',
      buttons: ['계속 고치기', '저장하지 않고 닫기'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    asking = false;
    if (response !== 1) return false;
  }
  // 새 버전이 준비돼 있으면 다시 켜는 것도 도우미가 한다(지금 것을 먼저 켜면 파일을 바꾸지 못한다).
  if (relaunch && pendingUpdate) pendingUpdate.relaunch = true;
  else if (relaunch) app.relaunch();
  app.quit();
  return true;
}

function minimizeApp() {
  // 바탕화면에 고정한 창은 작업 표시줄에 없어서, 숨기고 트레이에 남긴다.
  if (settings.get().pinned && pin.available) win.hide();
  else win.minimize();
}

function toggleMaximize() {
  placer.assertUnlocked();
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
}

function changeZoom(step) {
  const { zoom } = settings.get();
  const i = ZOOMS.indexOf(zoom);
  const next = step === 0 ? 1 : ZOOMS[Math.min(Math.max(i + Math.sign(step), 0), ZOOMS.length - 1)];
  settings.set({ zoom: next });
  for (const w of windows()) w.webContents.setZoomFactor(next);
  placer.setDrawer(drawerWidth());
}
function showApp() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  float?.raise();
  for (const p of panelWindows()) p.raise();
  pin.raise();
}

function toggleApp() {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible()) showApp();
  else if (settings.get().pinned && pin.available) {
    if (pin.isRaised()) {
      float?.sink();
      for (const p of panelWindows()) p.sink();
      pin.sink();
    } else showApp();
  } else if (win.isFocused()) win.hide();
  else showApp();
}

function setPinned(value) {
  settings.set({ pinned: value });
  pin.setPinned(value && pin.available);
  float?.setPinned(value && pin.available);
  for (const p of panelWindows()) p.setPinned(value && pin.available);
  placer.setLocked(value && pin.available);
  refreshTray();
}

function createTray() {
  tray = new Tray(ICON);
  tray.setToolTip('담벼락');
  tray.on('click', showApp);
  tray.on('balloon-click', () => {
    const run = onBalloon ?? showApp;
    onBalloon = null;
    run();
  });
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '앞으로 가져오기', click: showApp },
      { label: '숨기기', click: () => win && !win.isDestroyed() && win.hide() },
      { type: 'separator' },
      {
        label: '바탕화면에 고정',
        type: 'checkbox',
        checked: settings.get().pinned && pin.available,
        enabled: pin.available,
        click: (item) => {
          setPinned(item.checked);
          notifyChanged();
        },
      },
      { label: `빠른 메모 (${prettyKey(keyFor('quickMemo'))})`, click: () => memo?.open() },
      { label: `문구 상자 (${prettyKey(keyFor('snippets'))})`, click: () => picker?.open() },
      { label: `문구 숫자 키 (${prettyKey(phraseMod())} + 1~0)`, type: 'checkbox', checked: settings.get().phraseOn !== false, click: (mi) => { settings.set({ phraseOn: mi.checked }); applyPhrases(); refreshTray(); notifyChanged(); } },
      { label: '저장 폴더 열기', click: () => shell.openPath(store.root) },
      { type: 'separator' },
      {
        label: '다시 시작',
        click: () => requestQuit(true),
      },
      { label: '담벼락 닫기 (종료)', click: () => requestQuit() },
    ]),
  );
}

function state() {
  const s = settings.get();
  return {
    root: s.root,
    pinned: s.pinned && pin.available,
    pinAvailable: pin.available,
    layout: placer.currentLayout(),
    maximized: win.isMaximized(),
    drawer: s.drawer && !s.floating,
    drawerWidth: s.drawerWidth ?? 220,
    floating: s.floating,
    ai: { available: keys.available(), hasKey: keys.has() },
    autoStart: { available: autoStart.available, on: autoStart.isOn() },
    reminders: s.reminders,
    alerts: reminders.open(),
    backup: backupState(),
    messenger: messengerState(),
    zoom: s.zoom,
    displays: screen.getAllDisplays().length,
    globalKeys: { ...globalKeys },
    quickPaste: s.quickPaste !== false,
    shortcuts: Object.fromEntries(Object.entries(KEY_ACTIONS).map(([a, k]) => [a, { label: k.label, accel: keyFor(a), def: k.def, changed: Boolean(s.keys?.[a]), on: keyOn(a), ok: globalKeys[a] }])),
    appKeys: s.appKeys ?? {},
    phrases: { on: s.phraseOn !== false, mod: s.phraseMod ?? 'Control+Alt', mods: PHRASE_MODS, keys: { ...(s.phraseKeys ?? {}) }, ok: { ...phraseOk }, font: s.pasteFont ?? '굴림체', fonts: PASTE_FONTS },
    panels: Object.fromEntries(Object.keys(PANELS).map((name) => [name, panelFloats.has(name)])), // 지금 떼어 둔 기능
    quickMemo: s.quickMemo !== false,
    snippetKey: s.snippetKey !== false,
    trimMemory: s.trimMemory !== false,
    version: app.getVersion(),
    timetable: timetable?.get() ?? null,
    update: updateInfo && updateInfo.version !== s.updateSkip ? { version: updateInfo.version, url: updateInfo.url } : null,
    install: { ...install, why: installWhy() },
    updateDone,
    launchers: { ...launcherState(), asked: s.launcherAsked === true, packaged: app.isPackaged },
    updateCheck: s.updateCheck !== false,
    trimAvailable: Boolean(trimmer?.available),
  };
}

// AI 오류 기록: 무엇이 왜 안 됐는지(화면 알림은 짧고 곧 사라지므로). 키·보낸 글은 적지 않는다. 50KB가 넘으면 앞부분을 버린다.
const AI_CALLS = new Set(['makeSlides', 'summarizeNote', 'setAiKey']);
const aiLogPath = () => path.join(app.getPath('userData'), 'AI 오류 기록.txt');
function logAiError(name, err) {
  try {
    const line = `${new Date().toLocaleString('ko-KR')} [${name}] ${String(err?.message ?? err).slice(0, 300)}${err?.detail ? ` ${JSON.stringify(err.detail)}` : ''}\n`;
    const file = aiLogPath();
    let old = '';
    try { old = fs.readFileSync(file, 'utf8'); } catch { /* 처음 */ }
    fs.writeFileSync(file, (old.length > 50000 ? old.slice(-30000) : old) + line, 'utf8');
  } catch { /* 기록하지 못해도 하던 일은 계속 */ }
}

function friendly(err) {
  switch (err && err.code) {
    case 'ENOENT':
      return '파일을 찾을 수 없습니다. 다른 곳으로 옮겨졌을 수 있습니다.';
    case 'EACCES':
    case 'EPERM':
      return '저장 폴더에 쓸 수 없습니다. 폴더 권한을 확인해 주세요.';
    case 'EBUSY':
      return '다른 프로그램이 파일을 쓰고 있습니다. 잠시 뒤 다시 시도해 주세요.';
    case 'ENOSPC':
      return '디스크에 남은 공간이 없습니다.';
    default:
      return err && !err.code && err.message ? err.message : '작업을 끝내지 못했습니다. 저장 폴더를 확인해 주세요.';
  }
}

let ipcHandlers = null; // 단축키(문구 숫자 키)에서도 같은 처리를 쓰려고 둔다
function registerIpc() {
  const pageUrl = pathToFileURL(INDEX).href;
  const handlers = {
    getState: () => state(),
    listNotes: (months) => Promise.all(months.slice(0, 3).map(([y, m]) => store.listNotes(y, m))).then((r) => r.flat()),
    readNote: (id) => store.readNote(id),
    createNote: (input) => store.createNote(input),
    updateNote: (id, patch) => store.updateNote(id, patch),
    moveNote: async (id, date, as) => {
      if (summarizing.has(id)) throw new Error('요약하는 중에는 옮길 수 없습니다.');
      const moved = await store.moveNote(id, date, as ?? null);
      if (lastQuick && lastQuick.id === id) Object.assign(lastQuick, moved);
      return moved;
    },
    archiveNote: async (id) => {
      const moved = await store.archiveNote(id);
      if (lastQuick && lastQuick.id === id) lastQuick = null; // 취소한 글은 다시 저장할 수 있어야 한다.
      return moved;
    },
    restoreNote: (moved) => store.restoreNote(moved),
    listArchived: () => store.listArchived(),
    readArchived: (archived) => store.readArchived(archived),
    search: (query) => store.search(query),
    listEvents: () => store.listEvents(),
    // ---- 다른 캘린더: 내보내기(.ics)와 읽어 오기(iCal 주소)
    exportIcs: async (range) => {
      const today = localDate();
      const all = await store.listEvents();
      // 앞으로의 일정: 시작이 오늘 뒤이거나, 아직 끝나지 않은 여러 날·반복 일정
      const events = range === 'all' ? all : all.filter((e) => e.date >= today || (e.until && e.until >= today) || (e.repeat && (!e.repeat.until || e.repeat.until >= today)));
      if (events.length === 0) throw new Error(range === 'all' ? '내보낼 일정이 없습니다.' : '오늘부터 앞으로의 일정이 없습니다.');
      const owner = BrowserWindow.getFocusedWindow() ?? win;
      const picked = await dialog.showSaveDialog(owner, {
        title: '구글 캘린더 등에 넣을 일정 파일 저장',
        defaultPath: path.join(app.getPath('documents'), `담벼락 일정 ${today}.ics`),
        filters: [{ name: '캘린더 파일', extensions: ['ics'] }],
      });
      if (picked.canceled || !picked.filePath) return null;
      await fs.promises.writeFile(picked.filePath, buildIcs(events), 'utf8');
      return { path: picked.filePath, name: path.win32.basename(picked.filePath), count: events.length };
    },
    openGoogleImport: () => shell.openExternal('https://calendar.google.com/calendar/r/settings/export'),
    // ---- 학사일정: 엑셀 달력 양식 만들기 → 다 쓴 양식 읽어 미리 보기 → 달력에 넣기(같은 학년도는 통째로 바꿈)
    makeSchoolForm: async (year) => {
      const y = schoolYearOf(year);
      const dir = schoolDir();
      await fs.promises.mkdir(dir, { recursive: true });
      const data = writeXlsx(schoolYearBook(y));
      const base = `${y}학년도 학사일정`;
      for (let n = 1; n < 100; n++) {
        const name = n === 1 ? `${base}.xlsx` : `${base}_${n}.xlsx`;
        const file = path.join(dir, name);
        try {
          await fs.promises.writeFile(file, data, { flag: 'wx' }); // 이미 쓴 양식은 절대 덮어쓰지 않는다
        } catch (err) {
          if (err.code === 'EEXIST') continue;
          throw err;
        }
        const problem = await shell.openPath(file);
        return { name, path: file, opened: !problem };
      }
      throw new Error('같은 이름의 양식이 너무 많습니다. 학사일정 폴더를 정리해 주세요.');
    },
    pickSchoolForm: async () => {
      const owner = BrowserWindow.getFocusedWindow() ?? win;
      const dir = schoolDir();
      const picked = await dialog.showOpenDialog(owner, {
        title: '다 쓴 학사일정 양식 고르기',
        defaultPath: fs.existsSync(dir) ? dir : store.root,
        filters: [{ name: '엑셀 파일', extensions: ['xlsx'] }],
        properties: ['openFile'],
      });
      if (picked.canceled || !picked.filePaths[0]) return null;
      return readSchoolForm(picked.filePaths[0]);
    },
    applySchoolForm: async (year, events, keepEdits = true) => {
      const y = schoolYearOf(year);
      if (!Array.isArray(events)) throw new Error('일정 목록이 올바르지 않습니다.');
      const res = await store.replaceEventsFrom(schoolSource(y), events, { keepEdits: keepEdits !== false });
      const token = crypto.randomUUID();
      schoolUndo.set(token, { addedIds: res.after.map((e) => e.id), before: res.before, source: res.after[0]?.source ?? res.before[0]?.source, dismissed: res.dismissedBefore });
      while (schoolUndo.size > 5) schoolUndo.delete(schoolUndo.keys().next().value);
      notifyChanged();
      return { added: res.after.length, removed: res.before.length, kept: res.kept, skipped: res.skipped, token };
    },
    undoSchoolForm: async (token) => {
      const undo = schoolUndo.get(String(token));
      if (!undo) throw new Error('되돌릴 수 없습니다.');
      schoolUndo.delete(String(token));
      await store.undoReplaceEvents(undo.addedIds, undo.before, { source: undo.source, dismissed: undo.dismissed });
      notifyChanged();
      return true;
    },
    openSchoolFolder: async () => {
      const dir = schoolDir();
      await fs.promises.mkdir(dir, { recursive: true });
      await shell.openPath(dir);
      return true;
    },
    // ---- 당번: 양식 만들기 → 다 쓴 양식으로 배정(당번표 엑셀) → 당번표에서 내 이름만 달력에
    makeDutyForm: async (start, end) => {
      if (!isDay(start) || !isDay(end) || end < start) throw new Error('기간이 올바르지 않습니다.');
      if ((Date.parse(end) - Date.parse(start)) / 86400000 > 366) throw new Error('기간은 1년까지 정할 수 있습니다.');
      const notes = new Map();
      for (const e of await store.listEvents()) {
        if (!String(e.source ?? '').startsWith('학사일정') || e.date < start || e.date > end) continue;
        notes.set(e.date, [notes.get(e.date), e.title].filter(Boolean).join(' · '));
      }
      const made = await writeNew(dutyDir(), `${periodLabel(start, end).replace(/[\\/:*?"<>|~]/g, '-')} 당번 배정 양식`, writeXlsx(dutyFormBook({ start, end, notes })));
      const problem = await shell.openPath(made.path);
      return { ...made, opened: !problem };
    },
    assignDuty: async () => {
      const file = await pickXlsx('다 쓴 당번 배정 양식 고르기', dutyDir());
      if (!file) return null;
      const form = readDutyForm(await readSheets(file), { fileName: path.basename(file) });
      const stop = form.problems.find((p) => /비어 있습니다|근무 날짜가 없습니다/.test(p));
      if (stop) throw new Error(`${stop} 양식을 채워 저장한 뒤 다시 골라 주세요.`);
      const result = assignDuties(form, { seed: Date.now() });
      const book = rosterBook(form, result);
      const made = await writeNew(path.dirname(file), `${book.label.replace(/[\\/:*?"<>|~]/g, '-')} 당번표`, writeXlsx(book));
      const problem = await shell.openPath(made.path);
      return {
        ...made,
        opened: !problem,
        days: form.days.filter((d) => d.work).length,
        slots: result.slots.reduce((n, s) => n + s.need, 0),
        empty: result.empty.slice(0, 20),
        emptyCount: result.empty.reduce((n, e) => n + e.missing, 0),
        min: result.min,
        max: result.max,
        counts: result.counts.map(({ name, total, skip }) => ({ name, total, skip })),
        problems: form.problems.slice(0, 10),
      };
    },
    pickRoster: async (name) => {
      const me = String(name ?? '').replace(/\s+/g, '').slice(0, 20);
      if (!me) throw new Error('내 이름을 먼저 적어 주세요.');
      const file = await pickXlsx('당번표 고르기', dutyDir());
      if (!file) return null;
      const roster = readRoster(await readSheets(file), { name: me, fileName: path.basename(file) });
      if (!roster || roster.rows === 0) throw new Error('당번표를 찾지 못했습니다. ‘날짜’ 열과 당번 열이 있는 표여야 합니다.');
      const source = `당번 ${roster.title}`.slice(0, 100);
      return { name: path.basename(file), title: roster.title, source, me, events: roster.events, people: roster.people.slice(0, 60), ...(await importInfo(source)) };
    },
    applyRoster: async (source, events, keepEdits = true) => {
      const src = String(source ?? '');
      if (!src.startsWith('당번 ')) throw new Error('당번표가 아닙니다.');
      if (!Array.isArray(events)) throw new Error('일정 목록이 올바르지 않습니다.');
      const res = await store.replaceEventsFrom(src, events, { keepEdits: keepEdits !== false });
      const token = crypto.randomUUID();
      schoolUndo.set(token, { addedIds: res.after.map((e) => e.id), before: res.before, source: res.after[0]?.source ?? res.before[0]?.source, dismissed: res.dismissedBefore });
      while (schoolUndo.size > 5) schoolUndo.delete(schoolUndo.keys().next().value);
      notifyChanged();
      return { added: res.after.length, removed: res.before.length, kept: res.kept, skipped: res.skipped, token };
    },
    openDutyFolder: async () => {
      const dir = dutyDir();
      await fs.promises.mkdir(dir, { recursive: true });
      await shell.openPath(dir);
      return true;
    },
    listCalendars: () => calendars.list(),
    addCalendar: (input) => calendars.add(input ?? {}),
    removeCalendar: (id) => calendars.remove(String(id)),
    restoreCalendar: (token) => calendars.restore(token),
    setCalendarOn: (id, on) => calendars.setOn(String(id), Boolean(on)),
    refreshCalendars: async () => {
      await calendars.refresh();
      return calendars.list();
    },
    externalEvents: () => calendars.events(),
    addEvent: (event) => store.addEvent(event),
    updateEvent: (id, patch) => store.updateEvent(id, patch),
    removeEvent: (id) => store.removeEvent(id),
    setEventDone: (id, done) => store.setEventDone(id, Boolean(done)),
    skipOccurrence: (id, day, back) => store.skipOccurrence(String(id), String(day), Boolean(back)),
    dismissFound: (id, key) => store.dismissFound(id, key),
    listTerms: () => store.depts.list(),
    listSenders: (date) => store.depts.senders(String(date ?? '')),
    forgetSender: (name) => store.depts.forget(String(name ?? '')),
    learnSender: (name) => store.depts.learn(String(name ?? '')),
    saveTerm: (term) => store.depts.saveTerm(term ?? {}),
    removeTerm: (id) => store.depts.removeTerm(id),
    previewRoster: (text) => parseRoster(String(text ?? '').slice(0, 20000)),
    findAttachments: async (id) => {
      const { box } = settings.get().messenger;
      if (!box) return null;
      const note = await store.readNote(id);
      let listed;
      try {
        listed = await boxes.files(box);
      } catch {
        return { box, gone: true, byName: [], byTime: [] }; // 파일함을 없앴다.
      }
      return { box, missing: listed.missing, ...matchAttachments(note.text, note.createdAt, listed.files) };
    },
    chooseMessengerDir: async () => {
      const picked = await dialog.showOpenDialog(win, { title: '쿨메신저에서 받은 파일이 저장되는 폴더 고르기', defaultPath: messengerDefault(), properties: ['openDirectory'] });
      if (picked.canceled || !picked.filePaths[0]) return state();
      return linkMessenger(picked.filePaths[0]);
    },
    useMessengerDir: () => {
      const { detected } = messengerState();
      if (!detected) throw new Error('쿨메신저 받은 파일 폴더를 찾지 못했습니다. ‘폴더 고르기’로 골라 주세요.');
      return linkMessenger(detected);
    },
    clearMessengerDir: () => {
      settings.set({ messenger: { box: null, path: null } });
      return state();
    },
    listLinks: () => store.listLinks(),
    addLink: (link) => store.addLink(link),
    updateLink: (id, patch) => store.updateLink(id, patch),
    moveLink: (id, by) => store.moveLink(id, by),
    placeLink: (id, index) => store.placeLink(id, index),
    // 즐겨찾기 묶음
    listLinkGroups: () => store.listLinkGroups(),
    placeLinkNear: (id, targetId, after) => store.placeLinkNear(id, targetId, Boolean(after)),
    setLinkGroup: (id, group) => store.setLinkGroup(id, group),
    addLinkGroup: (name) => store.addLinkGroup(name),
    renameLinkGroup: (oldName, name) => store.renameLinkGroup(oldName, name),
    removeLinkGroup: (name) => store.removeLinkGroup(name),
    restoreLinkGroup: (info) => store.restoreLinkGroup(info),
    moveLinkGroup: (name, by) => store.moveLinkGroup(name, by),
    setLinkGroupClosed: (name, closed) => store.setLinkGroupClosed(name, closed),
    removeLink: (id) => store.removeLink(id),
    // 홈페이지는 브라우저로, 파일·폴더·프로그램은 윈도우가 정한 프로그램으로 연다.
    openLink: async (id) => {
      const target = await store.linkTarget(id);
      if (target.url) return shell.openExternal(target.url);
      try {
        await fs.promises.stat(target.path);
      } catch {
        throw new Error(`바로 가기 ‘${target.name}’의 파일·폴더를 찾을 수 없습니다. 옮겨졌거나 이름이 바뀌었거나, 네트워크 드라이브가 끊겼을 수 있습니다.`);
      }
      if (isCsv(target.path)) {
        openTable(String(id), target.name);
        return undefined;
      }
      const message = await shell.openPath(target.path);
      if (message) throw new Error(`바로 가기 ‘${target.name}’ 열기에 실패했습니다. (${message})`);
      return undefined;
    },
    // ---- CSV 표 창
    openLedger: async () => {
      if (!fs.existsSync(ledgerPath())) await writeAtomic(ledgerPath(), toCsv([LEDGER_HEADER]));
      openTable(LEDGER, '예산 장부');
    },
    // 예산 장부의 '클립보드에서 넣기'. 표 창이 누를 때만 읽는다.
    readClipboard: async () => String((await clipboard.readText()) ?? '').slice(0, 100000),
    readTable: async (id) => {
      const target = await tableFile(id);
      const stat = await fs.promises.stat(target.path).catch(() => null);
      if (!stat) throw new Error(`‘${target.name}’ 파일을 찾을 수 없습니다. 옮겨졌거나 이름이 바뀌었을 수 있습니다.`);
      if (stat.size > TABLE_MAX_BYTES) throw new Error('표가 너무 큽니다(2MB까지). 엑셀로 열어 주세요.');
      const buf = await fs.promises.readFile(target.path);
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
      } catch {
        text = new TextDecoder('euc-kr').decode(buf); // 엑셀의 'CSV(쉼표로 분리)'는 한글을 이 방식으로 저장한다
      }
      return { name: target.name, path: target.path, rows: tidyRows(parseCsv(text)) };
    },
    writeTable: async (id, rows) => {
      const target = await tableFile(id);
      await writeAtomic(target.path, toCsv(tidyRows(rows)));
      return { at: new Date().toISOString() };
    },
    openTableOutside: async (id) => {
      const target = await tableFile(id);
      const message = await shell.openPath(target.path);
      if (message) throw new Error(`엑셀로 열지 못했습니다. (${message})`);
    },
    // ---- 내 시간표
    openTimetable: () => openTimetable(),
    getTimetable: async () => (await timetable.load()).value,
    saveTimetable: async (value) => {
      const saved = await timetable.save(value);
      notifyChanged();
      return saved;
    },
    timetableSaved: () => {
      if (ttWin && !ttWin.isDestroyed()) { ttWin.saved = true; ttWin.close(); }
    },
    // 표 창이 닫히기 전 저장을 마쳤다고 알린다.
    tableSaved: (id) => {
      const w = tableWins.get(String(id));
      if (w && !w.isDestroyed()) { w.saved = true; w.close(); }
    },
    showLinkTarget: async (id) => {
      const target = await store.linkTarget(id);
      if (!target.path) throw new Error('파일·폴더 즐겨찾기가 아닙니다.');
      shell.showItemInFolder(target.path);
    },
    pickLinkTarget: async (kind) => {
      const folder = kind === 'folder';
      const owner = BrowserWindow.getFocusedWindow() ?? win;
      const picked = await dialog.showOpenDialog(owner, {
        title: folder ? '즐겨찾기에 넣을 폴더 고르기' : '즐겨찾기에 넣을 파일이나 프로그램 고르기',
        properties: [folder ? 'openDirectory' : 'openFile'],
      });
      return picked.canceled ? null : picked.filePaths[0] ?? null;
    },
    // 끌어다 놓은 파일·폴더를 바로 가기로 넣는다. 파일은 옮기거나 복사하지 않는다.
    addPathLinks: async (paths) => {
      const added = [];
      const skipped = [];
      for (const p of (Array.isArray(paths) ? paths : []).slice(0, 30)) {
        try {
          added.push((await store.addLink({ path: String(p) })).name);
        } catch (err) {
          skipped.push(`${path.win32.basename(String(p)) || String(p)}: ${err.message}`);
        }
      }
      if (added.length) notifyChanged();
      return { added, skipped };
    },
    listBoxes: () => boxes.list(),
    createBox: ({ outside, ...input }) => {
      if (outside && !pickedFolders.has(outside)) throw new Error('연결할 폴더를 다시 골라 주세요.');
      return changeBoxes(boxes.create({ ...input, outside }));
    },
    updateBox: (id, { outside: _ignored, ...input }) => changeBoxes(boxes.update(id, input)),
    moveBox: (id, by) => changeBoxes(boxes.move(id, by)),
    removeBox: (id) => changeBoxes(boxes.remove(id)),
    restoreBox: (id) => changeBoxes(boxes.restore(id)),
    chooseBoxFolder: async () => {
      const picked = await dialog.showOpenDialog(win, { title: '파일함으로 연결할 폴더 고르기', properties: ['openDirectory'] });
      if (picked.canceled || !picked.filePaths[0]) return null;
      pickedFolders.add(picked.filePaths[0]);
      return picked.filePaths[0];
    },
    tryBox: (input, name) => tryOut(input, name),
    listFiles: (box, withHidden) => boxes.files(box, withHidden),
    addFiles: (paths, box) => boxes.add(paths, box ?? undefined),
    moveFile: (from, id, to) => boxes.moveFile(from, id, to),
    undoMoveFile: (key) => boxes.undoMove(key),
    openFile: async (box, id) => {
      const file = await boxes.resolve(box, id);
      if (isRunnable(file)) {
        shell.showItemInFolder(file);
        return { shown: true };
      }
      const message = await shell.openPath(file);
      if (message) throw new Error('이 파일을 열 프로그램을 찾지 못했습니다.');
      return { shown: false };
    },
    showFile: async (box, id) => shell.showItemInFolder(await boxes.resolve(box, id)),
    copyFilePath: async (box, id) => clipboard.writeText(await boxes.resolve(box, id)),
    openFileBox: async (box) => {
      const message = await shell.openPath(await boxes.ensure(box));
      if (message) throw new Error('파일함 폴더를 열 수 없습니다.');
    },
    summarizeNote: (id) => summarizeNote(id),
    setAiKey: async (value) => {
      const key = String(value ?? '').trim();
      await checkKey(key);
      keys.set(key);
      return state();
    },
    clearAiKey: () => {
      keys.clear();
      return state();
    },
    openAiKeyPage: () => shell.openExternal(AI_KEY_PAGE),
    openAiLog: async () => {
      if (!fs.existsSync(aiLogPath())) throw new Error('아직 기록된 AI 오류가 없습니다.');
      const message = await shell.openPath(aiLogPath());
      if (message) throw new Error('오류 기록 파일을 열 수 없습니다.');
      return true;
    },
    readClipboard: () => clipboard.readText(),
    writeClipboard: (text) => clipboard.writeText(String(text)),
    showNoteFile: (id) => shell.showItemInFolder(store.notePath(id)),
    openRoot: async () => {
      await store.ensure();
      const message = await shell.openPath(store.root);
      if (message) throw new Error('저장 폴더를 열 수 없습니다.');
    },
    chooseRoot: async () => {
      const picked = await dialog.showOpenDialog(win, {
        title: '기록을 저장할 폴더 고르기',
        defaultPath: store.root,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (!picked.canceled && picked.filePaths[0]) {
        if (await isBackup(picked.filePaths[0])) throw new Error('백업은 저장 폴더로 바로 쓸 수 없습니다. ‘최신’ 폴더를 다른 곳에 복사한 뒤 그 복사본을 골라 주세요.');
        settings.set({ root: picked.filePaths[0] });
        backupError = null;
        openRoot(picked.filePaths[0]);
      }
      return state();
    },
    setReminders: (patch) => {
      settings.set({ reminders: { ...cleanOptions({ ...settings.get().reminders, ...patch }), changedAt: Date.now() } });
      return state();
    },
    testReminder: () => showBalloon('일정 알림 · 시험', '일정 알림이 이렇게 뜹니다. 누르면 담벼락이 앞으로 나옵니다.', { sound: settings.get().reminders.sound }),
    dismissAlert: (id) => {
      reminders.dismiss(id);
      return state();
    },
    // 알림 미루기(기본 10분 뒤 다시)
    snoozeAlert: (id, date, time, minutes) => {
      reminders.snooze(String(id ?? ''), String(date ?? ''), String(time ?? ''), Number(minutes) || 10);
      return state();
    },
    setBackup: (value) => {
      settings.set({ backup: { ...settings.get().backup, on: Boolean(value) } });
      backupError = null;
      dailyBackup();
      return state();
    },
    chooseBackupDir: async () => {
      const picked = await dialog.showOpenDialog(win, { title: '백업을 둘 곳 고르기 (안에 담벼락백업 폴더를 만듭니다)', properties: ['openDirectory', 'createDirectory'] });
      if (picked.canceled || !picked.filePaths[0]) return state();
      const dir = await folderFor(picked.filePaths[0]);
      await assertApart(store.root, dir);
      await fs.promises.mkdir(dir, { recursive: true });
      settings.set({ backup: { ...settings.get().backup, dir } });
      backupError = null;
      dailyBackup();
      return state();
    },
    resetBackupDir: () => {
      settings.set({ backup: { ...settings.get().backup, dir: null } });
      backupError = null;
      dailyBackup();
      return state();
    },
    backupNow: async () => {
      await backupNow();
      return state();
    },
    openBackup: async () => {
      const folder = lastBackup()?.folder ?? backupDir();
      if (!fs.existsSync(folder)) throw new Error('아직 백업한 것이 없거나 백업 폴더가 연결되어 있지 않습니다.');
      const message = await shell.openPath(folder);
      if (message) throw new Error('백업 폴더를 열 수 없습니다.');
    },
    setAutoStart: (value) => {
      autoStart.set(Boolean(value));
      return state();
    },
    // 즐겨찾기 칸 너비. 창을 고정하지 않았으면 달력 쪽 크기를 지키도록 창이 함께 늘거나 준다.
    setDrawerWidth: (value) => {
      const width = Math.round(Number(value));
      if (!Number.isFinite(width)) throw new Error('너비가 올바르지 않습니다.');
      settings.set({ drawerWidth: Math.min(Math.max(width, DRAWER_WIDTHS[0]), DRAWER_WIDTHS[1]) });
      placer.setDrawer(drawerWidth());
      return state();
    },
    setUpdateCheck: (value) => {
      settings.set({ updateCheck: Boolean(value) });
      if (value) checkUpdate();
      return state();
    },
    checkUpdateNow: async () => ({ found: await checkUpdate({ force: true }), state: state() }),
    skipUpdate: (version) => {
      settings.set({ updateSkip: String(version ?? '').slice(0, 20) });
      return state();
    },
    openUpdatePage: () => shell.openExternal(RELEASES_PAGE),
    installUpdate: () => installUpdate(),
    clearUpdateDone: () => {
      updateDone = null;
      return state();
    },
    // 바로 가기: where = 'desktop' | 'startMenu' | 'both'
    makeLauncher: (where) => {
      const places = where === 'both' ? ['desktop', 'startMenu'] : [String(where)];
      const made = [];
      const problems = [];
      for (const w of places) {
        try {
          made.push({ where: w, result: launchers.make(w) });
        } catch (err) {
          problems.push(err.message);
        }
      }
      launcherCache = null;
      settings.set({ launcherAsked: true });
      if (!made.length) throw new Error(problems.join(' '));
      return { made, problems, state: state() };
    },
    skipLaunchers: () => {
      settings.set({ launcherAsked: true });
      return state();
    },
    // ---- 이달 달력 내보내기: kind 'pdf'(인쇄용, A4 가로) 또는 'xlsx'(달력 + 목록). 문서담벼락 내보내기에 새로 만들어 연다.
    exportMonth: async (year, month, kind) => {
      const y = Number(year);
      const m = Number(month);
      if (!Number.isInteger(y) || y < 2000 || y > 2100 || !Number.isInteger(m) || m < 1 || m > 12) throw new Error('달이 올바르지 않습니다.');
      const { monthData, monthBook, monthHtml } = monthLib();
      const data = monthData(await store.listEvents(), y, m);
      const dir = exportDir();
      let made;
      if (kind === 'xlsx') made = await writeNew(dir, `${y}년 ${m}월 일정`, writeXlsx(monthBook(data)));
      else {
        const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, offscreen: false } });
        try {
          await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(monthHtml(data))}`);
          const pdf = await page.webContents.printToPDF({ landscape: true, pageSize: 'A4', printBackground: true, margins: { top: 0.3, bottom: 0.3, left: 0.3, right: 0.3 } });
          made = await writeNew(dir, `${y}년 ${m}월 달력`, pdf, '.pdf');
        } finally {
          page.destroy();
        }
      }
      const problem = await shell.openPath(made.path);
      return { ...made, opened: !problem };
    },
    openExportFolder: async () => {
      await fs.promises.mkdir(exportDir(), { recursive: true });
      await shell.openPath(exportDir());
      return true;
    },
    setBackupDiskOk: (value) => {
      settings.set({ backupDiskOk: Boolean(value) });
      return state();
    },
    setTrimMemory: (value) => {
      settings.set({ trimMemory: Boolean(value) });
      trimmer.setOn(Boolean(value));
      if (value) trimmer.soon();
      return state();
    },
    // 단축키 바꾸기. accel이 null이면 처음 키로. 다른 프로그램이 쓰는 키면 되돌리고 알린다.
    setShortcut: (action, accel) => {
      if (!KEY_ACTIONS[action]) throw new Error('바꿀 수 없는 단축키입니다.');
      const next = accel == null ? null : String(accel);
      if (next != null) {
        if (!isAccel(next)) throw new Error('Ctrl·Alt·Shift 가운데 두 개 이상과 글자·숫자, 또는 Ctrl이나 Alt와 F키를 함께 눌러 주세요.');
        const clash = Object.keys(KEY_ACTIONS).find((a) => a !== action && keyOn(a) && keyFor(a).toLowerCase() === next.toLowerCase());
        if (clash) throw new Error(`이미 ‘${KEY_ACTIONS[clash].label}’에 쓰는 키입니다.`);
        const phrase = settings.get().phraseOn !== false && PHRASE_NUMS.find((n) => settings.get().phraseKeys?.[n] && phraseAccel(n).toLowerCase() === next.toLowerCase());
        if (phrase) throw new Error(`문구 숫자 키(${prettyKey(phraseAccel(phrase))})와 겹칩니다.`);
      }
      const old = settings.get().keys ?? {};
      const keys = { ...old };
      if (next == null || next === KEY_ACTIONS[action].def) delete keys[action];
      else keys[action] = next;
      settings.set({ keys });
      applyKeys();
      if (keyOn(action) && globalKeys[action] === false) {
        settings.set({ keys: old });
        applyKeys();
        throw new Error(`다른 프로그램이 ${prettyKey(next ?? KEY_ACTIONS[action].def)}을(를) 쓰고 있어 바꾸지 못했습니다. 다른 키를 골라 주세요.`);
      }
      quickLog(`shortcut ${action}=${keyFor(action)}`);
      return state();
    },
    // 담벼락 안 단축키 바꾸기. accel이 null이면 처음 키로. 겹침 검사는 화면(src/keys.mjs)에서 한다.
    setAppKey: (id, accel) => {
      const appKeys = { ...(settings.get().appKeys ?? {}) };
      if (accel == null) delete appKeys[id];
      else if (isAppKey(id, accel)) appKeys[id] = accel;
      else throw new Error('쓸 수 없는 키입니다.');
      settings.set({ appKeys });
      notifyChanged();
      return state();
    },
    resetAppKeys: () => {
      settings.set({ appKeys: {} });
      notifyChanged();
      return state();
    },
    // 새 키를 누르는 동안에는 담벼락의 단축키를 잠시 놓는다(누른 키가 그 기능을 켜지 않게).
    // 화면이 다시 켜 달라는 말을 못 하고 닫혀도 30초 뒤에는 저절로 다시 잡는다.
    pauseShortcuts: (on) => {
      clearTimeout(keyPause);
      if (on) {
        releaseKeys();
        keyPause = setTimeout(applyKeys, 30000);
      } else applyKeys();
    },
    setQuickMemo: (value) => {
      settings.set({ quickMemo: Boolean(value) });
      applyQuickMemo();
      return state();
    },
    setSnippetKey: (value) => {
      settings.set({ snippetKey: Boolean(value) });
      applySnippetKey();
      return state();
    },
    listSnippets: () => snippets.list(),
    // 기본 문구(처음 양식)로 되돌릴 때 쓰는 원래 내용
    defaultSnippet: (id) => SNIPPET_DEFAULTS.find((d) => d.id === id) ?? null,
    saveSnippet: async (item) => {
      const saved = await snippets.put(item ?? {});
      applyPhrases();
      return saved;
    },
    removeSnippet: async (id) => {
      const removed = await snippets.remove(String(id));
      applyPhrases();
      return removed;
    },
    // 문구 숫자 키: 번호에 문구 넣기(id가 없으면 비우기). 한 문구는 한 번호에만.
    setPhraseKey: (n, id) => {
      const num = String(n);
      if (!PHRASE_NUMS.includes(num)) throw new Error('1~0 가운데 하나를 골라 주세요.');
      const keys = Object.fromEntries(Object.entries(settings.get().phraseKeys ?? {}).filter(([k, v]) => k !== num && v !== id));
      if (id) keys[num] = String(id);
      settings.set({ phraseKeys: keys });
      applyPhrases();
      notifyChanged();
      return state();
    },
    setPhraseMod: (mod) => {
      if (!PHRASE_MODS.includes(mod)) throw new Error('고를 수 없는 키입니다.');
      const clash = PHRASE_NUMS.find((n) => settings.get().phraseKeys?.[n] && [...registered.values()].some((a) => a.toLowerCase() === phraseAccel(n, mod).toLowerCase()));
      if (clash) throw new Error(`${prettyKey(phraseAccel(clash, mod))}는 다른 담벼락 단축키가 쓰고 있습니다.`);
      settings.set({ phraseMod: mod });
      applyPhrases();
      refreshTray();
      notifyChanged();
      return state();
    },
    setPasteFont: (font) => {
      if (!PASTE_FONTS.includes(font)) throw new Error('고를 수 없는 글꼴입니다.');
      settings.set({ pasteFont: font });
      notifyChanged();
      return state();
    },
    setPhraseOn: (on) => {
      settings.set({ phraseOn: Boolean(on) });
      applyPhrases();
      refreshTray();
      notifyChanged();
      return state();
    },
    openSnippets: () => picker?.open(),
    openSnippetPane: () => {
      picker?.hide();
      showApp();
      win?.webContents.send('open-pane', 'snippets');
    },
    closeSnippets: () => picker?.hide(),
    // 고른 문구를 클립보드에 넣는다. paste면 문구 창을 닫고 쓰던 곳에 바로 붙여 넣는다.
    useSnippet: async ({ text, paste } = {}) => {
      const value = String(text ?? '');
      if (!value.trim()) throw new Error('붙여 넣을 문구가 비어 있습니다.');
      await putPhrase(value); // 빈 줄(붙임 앞 한 줄 띄움)과 글꼴(굴림체)이 붙여 넣을 때 바뀌지 않게
      if (!paste) return { pasted: false };
      return { pasted: await picker.pasteBack() };
    },
    pickTemplateFile: async () => {
      const owner = BrowserWindow.getFocusedWindow() ?? win;
      const picked = await dialog.showOpenDialog(owner, {
        title: '문서 양식으로 쓸 파일 고르기 (한글·워드·엑셀 등)',
        properties: ['openFile'],
        filters: [{ name: '문서 양식', extensions: ['hwp', 'hwpx', 'hwt', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt'] }, { name: '모든 파일', extensions: ['*'] }],
      });
      return picked.canceled ? null : picked.filePaths[0] ?? null;
    },
    // 한글 양식은 원본을 건드리지 않고 '문서 > 담벼락 문서' 폴더에 날짜를 붙인 사본을 만들어 연다.
    openTemplateCopy: async (id) => {
      const item = await snippets.get(String(id));
      if (!item.file) throw new Error('파일 양식이 아닙니다.');
      try {
        await fs.promises.access(item.file);
      } catch {
        throw new Error(`양식 파일을 찾을 수 없습니다: ${item.file}`);
      }
      const dir = path.join(app.getPath('documents'), '담벼락 문서');
      await fs.promises.mkdir(dir, { recursive: true });
      const to = await copyName(dir, localDate(), item.name, path.win32.extname(item.file));
      await fs.promises.copyFile(item.file, to, fs.constants.COPYFILE_EXCL);
      picker?.hide();
      const message = await shell.openPath(to);
      if (message) throw new Error(`사본은 만들었지만 열지 못했습니다. (${message})`);
      return { path: to, name: path.win32.basename(to) };
    },
    showTemplateFolder: async () => {
      const dir = path.join(app.getPath('documents'), '담벼락 문서');
      await fs.promises.mkdir(dir, { recursive: true });
      const message = await shell.openPath(dir);
      if (message) throw new Error('담벼락 문서 폴더를 열 수 없습니다.');
    },
    // ---- 발표 자료: 고른 글(ids)을 HTML 슬라이드로 만들어 브라우저로 연다.
    // ids: 담벼락 글, files: 파일함·받은 파일의 문서 [{ box, id }], pick: 문서를 골라서(여러 개 됨)
    makeSlides: async ({ ids, files, pick, title, ai } = {}) => {
      const notes = [];
      for (const id of (Array.isArray(ids) ? ids : []).slice(0, 30)) {
        const n = await store.readNote(String(id));
        notes.push({ date: n.date, title: n.title, text: n.text, summary: n.summary });
      }
      const paths = [];
      for (const f of (Array.isArray(files) ? files : []).slice(0, 10)) paths.push(await boxes.resolve(String(f?.box ?? ''), String(f?.id ?? '')));
      if (pick) {
        const owner = BrowserWindow.getFocusedWindow() ?? win;
        const picked = await dialog.showOpenDialog(owner, {
          title: '발표 자료로 만들 문서 고르기 (여러 개 고를 수 있음)',
          defaultPath: app.getPath('documents'),
          filters: [{ name: '문서(한글·워드·파워포인트·엑셀·PDF·글)', extensions: docKinds().map((x) => x.slice(1)) }],
          properties: ['openFile', 'multiSelections'],
        });
        if (picked.canceled || !picked.filePaths.length) return null;
        paths.push(...picked.filePaths.slice(0, 10));
      }
      const partial = [];
      for (const p of paths) {
        const doc = await extractText(p);
        if (doc.partial) partial.push(doc.name);
        const pdf = doc.partial && ai && doc.kind === 'pdf' ? await fs.promises.readFile(p) : null; // 글자를 다 못 꺼낸 PDF는 AI에 그대로 보낸다
        if (!doc.text && !pdf) throw new Error(`‘${doc.name}’에서 글을 찾지 못했습니다. 그림으로 된(스캔한) 문서라면 ‘AI로 정리’를 써 보세요.`);
        notes.push({ doc: true, title: doc.name, kind: doc.kind, text: doc.text, partial: doc.partial, pdf, date: '' });
      }
      if (notes.length === 0) throw new Error('발표 자료로 만들 글이나 문서를 골라 주세요.');
      const name = String(title ?? '').trim() || (notes.length === 1 ? notes[0].title : `${notes[0].title} 외 ${notes.length - 1}개`);
      let deck;
      if (ai) {
        if (!keys.has()) throw new Error('설정에서 Gemini API 키를 먼저 넣어 주세요. ‘AI 없이’로는 지금 만들 수 있습니다.');
        deck = await aiDeck({ apiKey: keys.get(), notes, title: name });
      } else deck = plainDeck(notes, name);
      const [y, m, d] = localDate().split('-').map(Number);
      const html = deckHtml(deck, { date: `${y}. ${m}. ${d}.(${'일월화수목금토'[new Date(y, m - 1, d).getDay()]})` });
      const dir = path.join(app.getPath('documents'), '담벼락 발표자료');
      await fs.promises.mkdir(dir, { recursive: true });
      const file = await copyName(dir, localDate(), deck.title, '.html');
      await fs.promises.writeFile(file, html, { encoding: 'utf8', flag: 'wx' });
      const message = await shell.openPath(file);
      if (message) throw new Error(`발표 자료는 만들었지만 열지 못했습니다. (${message})`);
      return { path: file, name: path.win32.basename(file), slides: deck.slides.length, ai: Boolean(ai), docs: paths.length, partial: ai ? [] : partial };
    },
    showSlidesFolder: async () => {
      const dir = path.join(app.getPath('documents'), '담벼락 발표자료');
      await fs.promises.mkdir(dir, { recursive: true });
      const message = await shell.openPath(dir);
      if (message) throw new Error('발표자료 폴더를 열 수 없습니다.');
    },
    openMemo: () => memo?.open(),
    closeMemo: () => memo?.hide(),
    // 빠른 메모를 그 날짜(없으면 오늘)의 기록으로 저장한다.
    saveMemo: async ({ text, date } = {}) => {
      const day = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : localDate();
      const note = await store.createNote({ date: day, text: String(text ?? '') });
      const found = await store.foundCount(note.id).catch(() => 0);
      memo?.hide();
      const dayText = `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
      flash([`${day === localDate() ? `오늘(${dayText})` : dayText} 기록에 저장했습니다`, note.summary, ...(found > 0 ? [`날짜 ${found}개를 찾았습니다. 담벼락에서 일정으로 넣을 수 있습니다.`] : [])]);
      if (win && !win.isDestroyed()) win.webContents.send('quick-saved', { id: note.id, date: day, kind: 'memo' });
      return { id: note.id, date: day, summary: note.summary, found };
    },
    setQuickPaste: (value) => {
      settings.set({ quickPaste: Boolean(value) });
      applyQuickPaste();
      quickLog(`setting: ${keyFor('quickPaste')}=${globalKeys.quickPaste}`);
      return state();
    },
    setPinned: (value) => {
      setPinned(Boolean(value));
      return state();
    },
    setDrawer: (value) => {
      settings.set({ drawer: Boolean(value) });
      placer.setDrawer(drawerWidth());
      return state();
    },
    // 떼기. 이미 떼어 두었으면 그 창을 앞으로 꺼낸다(책등 라벨 '즐겨찾기').
    detach: () => {
      if (float) {
        float.raise();
        float.win?.focus();
      } else detach();
      return state();
    },
    dock: () => {
      dock();
      return state();
    },
    tearOff: () => {
      if (float) return;
      const at = screen.getCursorScreenPoint();
      detach({ ...FLOAT_SIZE, x: at.x - 60, y: at.y - 16 });
      float.follow();
    },
    tearEnd: () => float?.drop(),
    // ---- 다른 기능 떼기·붙이기
    detachPanel: (name) => {
      detachPanel(String(name));
      return state();
    },
    dockPanel: (name) => {
      dockPanel(String(name));
      return state();
    },
    tearPanel: (name) => {
      const key = String(name);
      if (panelFloats.has(key)) return;
      const at = screen.getCursorScreenPoint();
      detachPanel(key, { ...PANEL_SIZE, x: at.x - 60, y: at.y - 16 });
      panelFloats.get(key)?.follow();
    },
    tearPanelEnd: (name) => panelFloats.get(String(name))?.drop(),
    panelEdge: (name, action) => {
      const made = panelFloats.get(String(name));
      made?.setEdge(String(action));
      return made?.edgeState() ?? null;
    },
    // 떼어 둔 찾기 창에서 고른 것을 담벼락 본창에서 연다.
    showInMain: (item) => {
      showApp();
      win?.webContents.send('open-item', item ?? {});
    },
    floatEdge: (action) => {
      float?.setEdge(String(action));
      return float?.edgeState() ?? null;
    },
    addInFloat: () => {
      if (!float) return;
      float.win.focus();
      float.win.webContents.send('float-add');
    },
    setLayout: (name) => {
      placer.layout(name);
      return state();
    },
    nextDisplay: () => {
      placer.nextDisplay();
      return state();
    },
    changeZoom: (step) => {
      changeZoom(Number(step) || 0);
      return state();
    },
    toggleMaximize: () => toggleMaximize(),
    minimize: () => minimizeApp(),
    gripStart: (edge) => placer.gripStart(String(edge)),
    gripEnd: () => placer.gripEnd(),
    setDirty: (value) => { dirty = Boolean(value); },
    quit: () => { setImmediate(requestQuit); },
    hide: () => win.hide(),
  };

  ipcHandlers = handlers;
  ipcMain.handle('call', async (event, name, ...args) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || frame.url.split(/[?#]/)[0] !== pageUrl || !Object.hasOwn(handlers, name)) {
      return { ok: false, message: '허용되지 않은 요청입니다.' };
    }
    try {
      return { ok: true, value: await handlers[name](...args) };
    } catch (err) {
      console.error(`[${name}]`, err);
      if (err?.detail || AI_CALLS.has(name)) logAiError(name, err);
      return { ok: false, message: friendly(err) };
    }
  });
}
