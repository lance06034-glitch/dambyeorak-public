import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alerts from './Alerts.jsx';
import Archive, { OldNote } from './Archive.jsx';
import Bookmarks from './Bookmarks.jsx';
import Calendar from './Calendar.jsx';
import DayPanel from './DayPanel.jsx';
import NoteView from './NoteView.jsx';
import SearchPanel from './SearchPanel.jsx';
import SnippetPane from './Snippets.jsx';
import { PANEL_NAMES } from './FloatPanel.jsx';
import SummaryList from './SummaryList.jsx';
import Upcoming from './Upcoming.jsx';
import UpdateBanner from './UpdateBanner.jsx';
import { ResizeGrips, Splitter, WindowButtons } from './WindowFrame.jsx';
import { compareEvents, dayLabel, fromKey, fullDayLabel, monthGrid, shiftMonth, toKey } from './dates.mjs';
import { dragged, leaving, outsideText } from './drag.mjs';
import { arrangeLinks, linkActions } from './links.mjs';
import { openAlerts } from './remind.mjs';
import { expandEvents, addDays as shiftDay, daysFrom } from './recur.mjs';
import { classNow, classLine } from './timetable.mjs';
import { holidaysOf } from './holidays.mjs';
import { useRemembered } from './remember.mjs';
import { actionFor } from './shortcuts.mjs';
import { appKey, buildAppKeymap, keyText, setAppKeys } from './keys.mjs';

// 열 때만 불러오는 화면(설정, 파일함, 부서별 모아 보기)
const Settings = lazy(() => import('./Settings.jsx'));
const FileBox = lazy(() => import('./FileBox.jsx'));
const DeptPane = lazy(() => import('./DeptPane.jsx'));

const board = window.board;

function readNow() {
  const d = new Date();
  return { today: toKey(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` };
}

const monthOf = (key) => {
  const d = fromKey(key);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
};

function addDays(key, by) {
  const d = fromKey(key);
  d.setDate(d.getDate() + by);
  return toKey(d);
}

const PANES = { side: 25, upcoming: null }; // 담벼락 너비(%), 임박 일정 높이(px, null이면 자동)
const SIDE = [15, 50];
const UPCOMING = [64, 480];
const within = (v, [lo, hi]) => Math.min(Math.max(v, lo), hi);
const DRAWER_WIDTHS = [180, 480]; // 즐겨찾기 칸 너비(처음 220). main.cjs와 같게
const isPanes = (p) => Boolean(p) && Number.isFinite(p.side) && (p.upcoming === null || Number.isFinite(p.upcoming));
const isDrafts = (d) => Boolean(d) && typeof d === 'object' && !Array.isArray(d) && Object.values(d).every((t) => typeof t === 'string');

// 즐겨찾기 옆의 책등 라벨(세로 탭). 자주 쓰는 기능을 한 번에 연다.
const SPINES = [
  { pane: 'snippets', label: '문구', color: '#4f86e0', title: '문구·양식', key: 'snippets' },
  { pane: 'files', label: '파일함', color: '#d0873a', title: '파일함', appKey: 'files' },
  { pane: 'ledger', label: '예산 장부', color: '#3f9a6a', title: '예산 장부 (품의·지출을 적는 표 창)', window: true },
  { pane: 'timetable', label: '시간표', color: '#2f8f9d', title: '내 시간표 (반·과목을 적어 두고 지금 수업 보기)', window: true },
  { pane: 'search', label: '찾기', color: '#8d63c9', title: '글과 일정에서 찾기', appKey: 'search' },
  { pane: 'memo', label: '메모', color: '#cf5f7d', title: '빠른 메모 창', key: 'quickMemo', window: true },
];

const isTyping = (el) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

export default function App() {
  const [now, setNow] = useState(readNow);
  const [view, setView] = useState(() => monthOf(readNow().today));
  const [notes, setNotes] = useState([]);
  const [events, setEvents] = useState([]);
  const [links, setLinks] = useState([]);
  const [linkGroups, setLinkGroups] = useState([]); // 즐겨찾기 묶음 { name, closed }
  const [terms, setTerms] = useState([]); // 학기별 부서 명단
  const [linkForm, setLinkForm] = useState(null); // null | 'new' | 즐겨찾기 id
  const [selected, setSelected] = useState(null); // { date, focusId }
  const [dayMode, setDayMode] = useState(null); // null | 'write' | 'event' | { edit: 일정 id }
  const [note, setNote] = useState(null);
  const [marks, setMarks] = useState([]); // 찾기에서 연 글에 색을 입힐 낱말
  const [old, setOld] = useState(null); // 보고 있는 보관한 글
  const [noteMode, setNoteMode] = useState(null); // null | 'edit' | 'event'
  const [drafts, setDrafts] = useRemembered('wall.drafts', {}, isDrafts); // 날짜별로 쓰다 만 글. 앱을 껐다 켜도 남는다.
  const [panes, setPanes] = useRemembered('wall.panes', PANES, isPanes);
  const [settings, setSettings] = useState(null);
  const [dialog, setDialog] = useState(null); // null | 'settings'
  const [part, setPart] = useState(null); // 설정을 열 때 먼저 보여 줄 부분
  const [backupNoted, setBackupNoted] = useState(false); // 백업 실패 알림을 닫았는지
  const [diskNoted, setDiskNoted] = useState(false); // '백업이 같은 디스크' 안내를 이번에만 닫았는지
  const [updateNoted, setUpdateNoted] = useState(false); // 새 버전 안내를 이번에만 닫았는지
  const [launcherNoted, setLauncherNoted] = useState(false); // 바로 가기 안내를 이번에만 닫았는지
  const [pane, setPane] = useState(null); // 왼쪽 구역: null(담벼락·날짜) | 'files' | 'search' | 'archive'
  const [query, setQuery] = useState('');
  const lastFound = useRef(null); // 찾기 결과에서 마지막으로 연 것
  const [dropping, setDropping] = useState(null); // 파일을 끌고 들어왔을 때 { over: 올려 둔 파일함 id }
  const [textDrag, setTextDrag] = useState(false); // 다른 프로그램의 글을 끌고 들어왔을 때
  const [senders, setSenders] = useState({ people: [], recent: [] }); // 열린 날짜에서 고를 수 있는 보낸 사람
  const [dragItem, setDragItem] = useState(null); // 앱 안에서 끌고 있는 것 (치우기 칸)
  const [extEvents, setExtEvents] = useState([]); // 구글 캘린더 등에서 읽어 온 일정(보기만)
  const [trashOver, setTrashOver] = useState(false);
  const [boxId, setBoxId] = useRemembered('wall.box', 'default', (v) => typeof v === 'string');
  const [boxNames, setBoxNames] = useState({});
  const onBoxes = useCallback((list) => setBoxNames(Object.fromEntries(list.map((b) => [b.id, b.name]))), []);
  const [dockHint, setDockHint] = useState(false); // 떼어 둔 즐겨찾기를 놓으면 붙는 자리인지
  const [summarizing, setSummarizing] = useState(() => new Set()); // 요약하고 있는 글의 id
  const [toast, setToast] = useState(null); // { text, tone, action: { label, run } }
  const [problem, setProblem] = useState(null);
  const loadId = useRef(0);
  const drawerRef = useRef(null);
  const [drawerW, setDrawerW] = useState(null); // 끄는 동안의 즐겨찾기 칸 너비(놓고 잠시 뒤 저장)
  const viewRef = useRef(view); // 알림의 되돌리기처럼 나중에 불려도 지금 보는 달을 읽는다.
  viewRef.current = view;
  const dirty = useRef(false);
  const mainRef = useRef(null);
  const stageRef = useRef(null);
  const setDirty = useCallback((value) => {
    dirty.current = value;
    board.setDirty(value); // 끄기 전에 물어볼 수 있게 알려 둔다.
  }, []);

  const say = useCallback((text, options = {}) => setToast({ text, key: Date.now(), ...options }), []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.ms ?? (toast.action ? 8000 : 4000));
    return () => clearTimeout(timer);
  }, [toast]);

  // 실패하면 알림을 띄우고 null, 성공하면 { value }를 돌려준다.
  const call = useCallback(async (name, ...args) => {
    const result = await board[name](...args);
    if (result.ok) return { value: result.value };
    say(result.message, { tone: 'bad' });
    return null;
  }, [say]);

  const reload = useCallback(async () => {
    const mine = ++loadId.current;
    const months = [-1, 0, 1].map((by) => shiftMonth(viewRef.current, by)).map((m) => [m.year, m.month]);
    const [n, e, l, t, g] = await Promise.all([board.listNotes(months), board.listEvents(), board.listLinks(), board.listTerms(), board.listLinkGroups()]);
    if (mine !== loadId.current) return;
    if (n.ok) setNotes(n.value);
    if (e.ok) setEvents(e.value);
    if (l.ok) setLinks(l.value);
    if (g.ok) setLinkGroups(g.value);
    if (t.ok) setTerms(t.value);
    setProblem([n, e, l, t].find((r) => !r.ok)?.message ?? null);
  }, []);

  useEffect(() => { reload(); }, [reload, view]);

  useEffect(() => {
    const refreshState = async () => {
      const s = await board.getState();
      if (s.ok) setSettings(s.value);
    };
    refreshState();
    // 새 버전을 받는 동안의 %는 그 값만 바꾼다(기록 목록을 다시 읽지 않음).
    const offProgress = board.onInstallProgress?.((p) => setSettings((s) => (s ? { ...s, install: { ...p, why: s.install?.why ?? null } } : s)));
    const offChanged = board.onChanged(() => {
      reload();
      refreshState();
    });
    return () => { offChanged(); offProgress?.(); };
  }, [reload]);

  useEffect(() => {
    // 분이나 날짜가 바뀔 때만 바꾼다. 같은 값이면 그대로 두어 화면 전체를 다시 그리지 않는다.
    const timer = setInterval(() => setNow((old) => { const next = readNow(); return next.today === old.today && next.time === old.time ? old : next; }), 20000);
    return () => clearInterval(timer);
  }, []);

  // 자정이 지나면 어제(그때의 오늘)를 보고 있던 화면을 새 오늘로 옮긴다. 그래야 Ctrl + V가 어제 날짜로 들어가지 않는다.
  const lastToday = useRef(now.today);
  useEffect(() => {
    const before = lastToday.current;
    if (before === now.today) return;
    lastToday.current = now.today;
    if (dayMode) return; // 쓰던 글이 있으면 그대로 둔다.
    setSelected((s) => (s && s.date === before ? { date: now.today, focusId: null } : s));
    const old = monthOf(before);
    setView((v) => (v.year === old.year && v.month === old.month ? monthOf(now.today) : v));
  }, [now.today]); // eslint-disable-line react-hooks/exhaustive-deps

  // 고치던 내용이 있으면 화면을 바꾸지 않고 알려 준다.
  function canLeave() {
    if (!dirty.current) return true;
    say(`고치던 내용이 있습니다. ${appKey('save')}로 저장하거나 취소를 누른 뒤 옮겨 주세요.`, { tone: 'bad' });
    return false;
  }

  function showDate(date, focusId = null, mode = null) {
    if (!canLeave()) return false;
    setNote(null);
    setNoteMode(null);
    setOld(null);
    setPane(null);
    setSelected({ date, focusId });
    setDayMode(mode);
    const m = monthOf(date);
    setView((v) => (m.year === v.year && m.month === v.month ? v : m));
    return true;
  }

  function closeSide() {
    if (!canLeave()) return;
    setNote(null);
    setNoteMode(null);
    setSelected(null);
    setDayMode(null);
  }

  // 파일함·찾기·보관함을 연다. toggle이면 이미 보이는 것은 닫는다.
  // here: 떼어 둔 기능이라도 담벼락 옆에 연다(다시 붙일 때)
  function openPane(name, toggle = false, here = false) {
    if (!here && settings?.panels?.[name]) { change('detachPanel', name); return; } // 떼어 둔 기능은 그 창을 앞으로 꺼낸다.
    if (!canLeave()) return;
    setNote(null);
    setNoteMode(null);
    setOld(null);
    setPane(toggle && shownPane === name ? null : name);
  }

  const toggleFiles = () => openPane('files', true);

  function openSearch() {
    if (shownPane === 'search') {
      const input = document.querySelector('[data-search]');
      input?.focus();
      input?.select();
      return;
    }
    lastFound.current = null;
    openPane('search');
  }

  // 파일함을 정해 놓으면 그곳에, 아니면 규칙에 맞는 파일함에 넣는다.
  async function addFiles(paths, target) {
    const res = await call('addFiles', paths, target);
    if (!res) return;
    const { added, failed } = res.value;
    if (added.length > 0 && !dirty.current) {
      setNote(null);
      setNoteMode(null);
      setOld(null);
      setBoxId(added[0].box);
      setPane('files');
    }
    const counts = new Map();
    for (const a of added) counts.set(a.boxName, (counts.get(a.boxName) ?? 0) + 1);
    const hidden = added.filter((a) => a.hidden).length;
    const where = [...counts].map(([name, n]) => `${name} ${n}개`).join(', ') + (hidden > 0 ? ` (${hidden}개는 파일함 규칙에 안 맞아 목록에 숨겨짐)` : '');
    if (failed.length > 0) say(`${failed[0].name}: ${failed[0].message}${failed.length > 1 ? ` (그 밖에 ${failed.length - 1}개)` : ''}${added.length > 0 ? ` · 넣은 것: ${where}` : ''}`, { tone: 'bad' });
    else say(`복사했습니다: ${where}. 원본은 그대로 있습니다.`);
  }

  async function openNote(id, mode = null, patterns = []) {
    if (!canLeave()) return;
    const res = await call('readNote', id);
    if (res) {
      setNote(res.value);
      setNoteMode(mode);
      setMarks(patterns);
    }
  }

  async function openOld(archived, patterns = []) {
    const res = await call('readArchived', archived);
    if (res) setOld({ ...res.value, patterns });
  }

  async function restoreOld(o) {
    const res = await call('restoreNote', { id: o.id, archived: o.archived });
    if (!res) return;
    setOld(null);
    await reload();
    say(`${fullDayLabel(o.date)}로 되돌렸습니다.`, { action: { label: '달력에서 보기', run: () => showDate(o.date, res.value.id) } });
  }

  function undoSave(id) {
    return {
      label: '저장 취소',
      run: async () => {
        if (await call('archiveNote', id)) {
          await reload();
          say('저장을 취소했습니다. 글은 보관함에 남아 있습니다.');
        }
      },
    };
  }

  async function saveText(date, text) {
    if (!canLeave()) return false;
    const res = await call('createNote', { date, text });
    if (!res) return false;
    await reload();
    setNote(null);
    setNoteMode(null);
    setOld(null);
    setSelected({ date, focusId: res.value.id });
    say(`${dayLabel(date)}에 저장했습니다.`, { action: undoSave(res.value.id) });
    return true;
  }

  // 다른 프로그램(쿨메신저 쪽지 등)에서 끌고 와 날짜에 놓은 글
  async function dropText(date, text) {
    setTextDrag(false);
    if (!text.trim()) say('끌어 온 글이 비어 있습니다. 글을 긁어서 다시 끌어 주세요.', { tone: 'bad' });
    else await saveText(date, text);
  }

  async function pasteClipboard(date) {
    const res = await call('readClipboard');
    if (!res) return;
    if (!res.value.trim()) say('복사한 글이 없습니다. 글을 먼저 복사해 주세요.', { tone: 'bad' });
    else await saveText(date, res.value);
  }

  async function saveNote(id, patch) {
    const res = await call('updateNote', id, patch);
    if (!res) return false;
    setNote(res.value);
    await reload();
    if (patch.from !== undefined) say(senderSaid(patch.from));
    else say(patch.text === undefined ? '저장했습니다.' : '저장했습니다. 고치기 전 원문도 남겨 두었습니다.');
    return true;
  }

  // ---- 보낸 사람
  const senderSaid = (from) => (from ? `보낸 사람: ${from} · 다음부터 이 이름은 자동으로 찾습니다.` : from === '' ? '보낸 사람 없음으로 두었습니다.' : '보낸 사람을 자동으로 찾게 했습니다.');

  // 날짜 창에서 고른 보낸 사람. 되돌리면 전에 있던 대로 둔다.
  async function setSender(id, from) {
    const before = notes.find((n) => n.id === id);
    const res = await call('updateNote', id, { from });
    if (!res) return;
    await reload();
    const back = before?.senderSet ? (before.sender ?? '') : null;
    say(senderSaid(from), { action: { label: '되돌리기', run: async () => { if (await call('updateNote', id, { from: back })) { await reload(); say('되돌렸습니다.'); } } } });
  }

  async function forgetSender(name) {
    const res = await call('forgetSender', name);
    if (!res) return;
    await refreshSenders();
    say(`‘${name}’ 이름을 최근 목록에서 뺐습니다.`, { action: { label: '되돌리기', run: async () => { if (await call('learnSender', name)) { await refreshSenders(); say('되돌렸습니다.'); } } } });
  }

  const selectedDate = selected?.date ?? null;
  useEffect(() => {
    if (!selectedDate) return undefined;
    let live = true;
    call('listSenders', selectedDate).then((res) => { if (live && res) setSenders(res.value); });
    return () => { live = false; };
  }, [selectedDate, notes, call]);

  async function refreshSenders() {
    if (selected?.date) {
      const res = await call('listSenders', selected.date);
      if (res) setSenders(res.value);
    }
    if (note) {
      const res = await call('readNote', note.id);
      if (res) setNote(res.value);
    }
  }

  async function summarizeNote(id) {
    if (!settings?.ai.hasKey) {
      say('설정에서 API 키를 먼저 넣어 주세요.', { tone: 'bad' });
      actions.settings();
      return;
    }
    setSummarizing((s) => new Set(s).add(id));
    const res = await call('summarizeNote', id);
    setSummarizing((s) => {
      const rest = new Set(s);
      rest.delete(id);
      return rest;
    });
    if (!res) return;
    // 그사이에 고치기 시작한 내용이 있으면 화면은 건드리지 않는다.
    if (!dirty.current) setNote((n) => (n && n.id === id ? res.value : n));
    await reload();
    say('AI 요약을 저장했습니다.');
  }

  const archiveNote = (id) => archiveNotes([id]);

  // 고른 글을 HTML 발표 자료로 만들어 브라우저로 연다.
  async function makeSlides(payload) {
    const res = await call('makeSlides', payload);
    if (!res?.value) return false; // 실패했거나 문서 고르기를 취소함
    const { slides, ai, partial } = res.value;
    const warn = partial?.length ? ` 다만 ‘${partial.join(', ')}’은 글꼴 때문에 일부 글자를 읽지 못했습니다(‘AI로 정리’는 PDF를 그대로 읽습니다).` : '';
    say(`발표 자료(${slides + 1}쪽)를 만들어 브라우저로 열었습니다${ai ? ' · AI로 정리' : ''}.${warn}`, { tone: warn ? 'bad' : undefined, action: { label: '폴더 열기', run: () => call('showSlidesFolder') } });
    return true;
  }

  // 글을 보관함으로 치운다(지우지 않는다). 여러 개도 한 번에, 되돌리면 모두 돌아온다.
  async function archiveNotes(ids) {
    const done = [];
    for (const id of ids) {
      const res = await call('archiveNote', id);
      if (res) done.push(res.value);
    }
    if (done.length === 0) return false;
    if (note && done.some((d) => d.id === note.id)) {
      setNote(null);
      setNoteMode(null);
    }
    await reload();
    say(done.length === 1 ? '보관함으로 옮겼습니다.' : `글 ${done.length}개를 보관함으로 옮겼습니다.`, {
      action: {
        label: '되돌리기',
        run: async () => {
          let back = 0;
          for (const d of done) if (await call('restoreNote', d)) back += 1;
          await reload();
          say(back === done.length ? '되돌렸습니다.' : `${done.length}개 가운데 ${back}개를 되돌렸습니다.`);
        },
      },
    });
    return true;
  }

  async function addEvent(event) {
    const res = await call('addEvent', event);
    if (!res) return false;
    await reload();
    say(`${dayLabel(event.date)}에 일정을 추가했습니다.`);
    return true;
  }

  async function updateEvent(id, value) {
    const res = await call('updateEvent', id, value);
    if (!res) return false;
    const { before, after } = res.value;
    await reload();
    if (after.date !== before.date) showDate(after.date, id);
    else setSelected((s) => s && { ...s, focusId: id });
    say(after.date !== before.date ? `일정을 ${dayLabel(after.date)}로 옮겼습니다.` : '일정을 고쳤습니다.', {
      action: {
        label: '되돌리기',
        run: async () => {
          if (await call('updateEvent', id, { ...before, remind: before.remind ?? null })) {
            await reload();
            if (after.date !== before.date) showDate(before.date, id);
            say('되돌렸습니다.');
          }
        },
      },
    });
    return true;
  }

  // 그 날짜가 지금 보는 달력에 없으면 그 달로 간다.
  function revealDate(date) {
    if (!monthGrid(viewRef.current).some((c) => c.key === date)) setView(monthOf(date));
  }

  // 달력에 끌어다 놓은 일정이나 글을 그 날짜로 옮긴다.
  async function moveItem(item, date) {
    if (item.kind === 'event') {
      const e = events.find((x) => x.id === item.id);
      if (!e) return;
      if (e.repeat) { say('반복 일정은 끌어서 옮기지 않습니다. ‘고치기’에서 시작 날짜나 반복을 바꿔 주세요.', { tone: 'bad' }); return; }
      // 여러 날 일정은 끌어 온 칸과 놓은 칸의 차이만큼 시작·끝을 함께 옮긴다.
      const by = daysFrom(item.date ?? e.date, date);
      const res = await call('updateEvent', e.id, { ...e, date: shiftDay(e.date, by), ...(e.until ? { until: shiftDay(e.until, by) } : {}) });
      if (!res) return;
      await reload();
      const { before } = res.value;
      say(`일정을 ${dayLabel(date)}로 옮겼습니다.`, {
        action: {
          label: '되돌리기',
          run: async () => {
            if (await call('updateEvent', e.id, { ...before, remind: before.remind ?? null, until: before.until ?? null })) {
              revealDate(before.date);
              await reload();
              say('되돌렸습니다.');
            }
          },
        },
      });
      return;
    }
    if (note?.id === item.id && !canLeave()) return; // 고치고 있는 글은 저장한 뒤에 옮긴다.
    const moveTo = async (from, to, as) => {
      const res = await call('moveNote', from, to, as);
      if (!res) return null;
      const opened = await board.readNote(res.value.id);
      if (opened.ok) setNote((n) => (n && n.id === from ? opened.value : n));
      revealDate(to);
      await reload();
      return res.value.id;
    };
    const id = await moveTo(item.id, date);
    if (!id) return;
    say(`글을 ${dayLabel(date)}로 옮겼습니다.`, {
      action: { label: '되돌리기', run: async () => { if (await moveTo(id, item.date, item.id)) say('되돌렸습니다.'); } },
    });
  }

  // 할 일을 끝냄으로 두거나 다시 할 일로 돌린다.
  async function setDone(e, done) {
    const res = await call('setEventDone', e.id, done);
    if (!res) return;
    await reload();
    say(done ? `‘${e.title}’ 끝냄으로 표시했습니다.` : '다시 할 일로 돌렸습니다.', {
      action: { label: '되돌리기', run: async () => { if (await call('setEventDone', e.id, !done)) { await reload(); say('되돌렸습니다.'); } } },
    });
  }

  // 쪽지에서 찾은 날짜를 그대로 넣는다.
  async function addFound(n, f, todo) {
    const event = { date: f.date, time: f.time, title: f.place ? `${f.title} (${f.place})` : f.title, noteId: n.id, todo };
    const res = await call('addEvent', event);
    if (!res) return;
    await reload();
    say(`${dayLabel(f.date)}에 ${todo ? '할 일' : '일정'}로 넣었습니다.`, {
      action: { label: '되돌리기', run: async () => { if (await call('removeEvent', res.value.id)) { await reload(); say('되돌렸습니다.'); } } },
    });
  }

  async function dismissFound(n, f) {
    const res = await call('dismissFound', n.id, f.key);
    if (!res) return;
    setNote((cur) => (cur && cur.id === n.id ? { ...cur, dismissed: res.value } : cur));
    await reload();
  }

  const findFiles = useCallback(async (id) => (await call('findAttachments', id))?.value ?? null, [call]);

  async function openAttached(box, f) {
    const res = await call('openFile', box, f.id);
    if (res?.value.shown) say('실행 파일은 바로 열지 않고 있는 곳을 보여 줍니다.');
  }

  // 보고 있는 달을 인쇄용 PDF나 엑셀로 내보낸다.
  async function exportMonth(kind) {
    const res = await call('exportMonth', view.year, view.month, kind);
    if (!res) return;
    say(`‘${res.value.name}’을 만들었습니다${res.value.opened ? '(열림)' : ''}.${kind === 'pdf' ? ' 열린 창에서 Ctrl + P로 인쇄하세요.' : ''}`, { action: { label: '폴더 열기', run: () => call('openExportFolder') } });
  }

  // 반복 일정에서 이 날만 빼기(되돌리기 됨)
  async function skipDay(e, day) {
    const res = await call('skipOccurrence', e.id, day);
    if (!res) return;
    await reload();
    say(`${dayLabel(day)}의 ‘${e.title}’만 지웠습니다. 다른 날 반복은 그대로입니다.`, {
      action: { label: '되돌리기', run: async () => { if (await call('skipOccurrence', e.id, day, true)) { await reload(); say('되돌렸습니다.'); } } },
    });
  }

  async function removeEvent(id) {
    const res = await call('removeEvent', id);
    if (!res) return;
    await reload();
    say('일정을 지웠습니다.', {
      action: {
        label: '되돌리기',
        run: async () => {
          if (await call('addEvent', res.value)) {
            await reload();
            say('되돌렸습니다.');
          }
        },
      },
    });
  }

  const { changeLinks, addLink, removeLink, group: linkGroup } = linkActions({ call, reload, say });

  // 즐겨찾기 칸 너비를 끌다 멈추면 저장한다.
  useEffect(() => {
    if (drawerW == null || drawerW === settings?.drawerWidth) return undefined;
    const timer = setTimeout(async () => {
      const res = await call('setDrawerWidth', drawerW);
      if (res) { setSettings(res.value); setDrawerW(null); }
    }, 500);
    return () => clearTimeout(timer);
  }, [drawerW]); // eslint-disable-line react-hooks/exhaustive-deps

  async function change(name, ...args) {
    const res = await call(name, ...args);
    if (res) setSettings(res.value);
    return res;
  }

  function toggleDrawer() {
    if (!settings) return;
    if (settings.floating) {
      change('dock');
      return;
    }
    if (settings.drawer) setLinkForm(null);
    change('setDrawer', !settings.drawer);
  }

  // 즐겨찾기 윗줄을 잡고 끌면 따로 떼어 낸다. 패널이 사라져도 마우스를 놓치지 않게 문서 전체로 받는다.
  function startTear(e) {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const page = document.documentElement;
    const from = { x: e.screenX, y: e.screenY };
    let torn = false;
    page.setPointerCapture(e.pointerId);
    const stop = () => {
      page.removeEventListener('pointermove', move);
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) page.removeEventListener(name, stop);
      if (torn) board.tearEnd();
    };
    const move = (ev) => {
      if (ev.buttons === 0) stop();
      else if (!torn && Math.hypot(ev.screenX - from.x, ev.screenY - from.y) > 12) {
        torn = true;
        setLinkForm(null);
        board.tearOff();
      }
    };
    page.addEventListener('pointermove', move);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) page.addEventListener(name, stop);
  }

  // 책등 라벨 '즐겨찾기'를 끌면 즐겨찾기를 떼어 낸다. 12px 넘게 움직였을 때만(그냥 누르면 평소처럼 눌림).
  function startDrawerTear(e) {
    if (e.button !== 0 || settings?.floating) return;
    const page = document.documentElement;
    const from = { x: e.screenX, y: e.screenY };
    const id = e.pointerId;
    let torn = false;
    const stop = () => {
      window.removeEventListener('pointermove', move);
      for (const n of ['pointerup', 'pointercancel']) window.removeEventListener(n, stop);
      page.removeEventListener('lostpointercapture', stop);
      if (torn) board.tearEnd();
    };
    const move = (ev) => {
      if (ev.buttons === 0) stop();
      else if (!torn && Math.hypot(ev.screenX - from.x, ev.screenY - from.y) > 12) {
        torn = true;
        try { page.setPointerCapture(id); } catch { /* 이미 놓았으면 그냥 둔다 */ }
        page.addEventListener('lostpointercapture', stop);
        setLinkForm(null);
        board.tearOff();
      }
    };
    window.addEventListener('pointermove', move);
    for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, stop);
  }

  // 문구·파일함·찾기를 즐겨찾기처럼 떼어 낸다.
  async function detachHere(name) {
    if (shownPane === name) setPane(null);
    if (await change('detachPanel', name)) say(`${PANEL_NAMES[name]}을(를) 따로 떼어 두었습니다. 다시 붙이려면 그 창의 ‘붙이기’를 누르거나 담벼락 왼쪽 가장자리에 끌어다 놓으세요.`);
  }

  // 끌어서 떼기. 12px 넘게 움직였을 때만 뗀다(그냥 누르면 평소처럼 눌림).
  function startPanelTear(e, name) {
    if (e.button !== 0 || (e.currentTarget.classList.contains('pane-bar') && e.target.closest('button'))) return;
    const page = document.documentElement;
    const from = { x: e.screenX, y: e.screenY };
    const id = e.pointerId;
    let torn = false;
    const stop = () => {
      window.removeEventListener('pointermove', move);
      for (const n of ['pointerup', 'pointercancel']) window.removeEventListener(n, stop);
      page.removeEventListener('lostpointercapture', stop);
      if (torn) board.tearPanelEnd(name).then(refreshState);
    };
    const move = (ev) => {
      if (ev.buttons === 0) stop();
      else if (!torn && Math.hypot(ev.screenX - from.x, ev.screenY - from.y) > 12) {
        torn = true;
        try { page.setPointerCapture(id); } catch { /* 이미 놓았으면 그냥 둔다 */ }
        page.addEventListener('lostpointercapture', stop);
        if (shownPane === name) setPane(null);
        board.tearPanel(name);
      }
    };
    window.addEventListener('pointermove', move);
    for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, stop);
  }

  async function setPinned(value) {
    const res = await change('setPinned', value);
    if (res) say(res.value.pinned ? '이 자리에 고정했습니다. 옮기려면 고정을 꺼 주세요.' : '고정을 껐습니다. 창을 옮기고 크기를 바꿀 수 있습니다.');
  }

  const shownPane = note || old ? null : pane; // 지금 눈에 보이는 것
  const drawerOpen = Boolean(settings?.drawer) && !settings?.floating; // 담벼락 안에 즐겨찾기 칸이 펼쳐져 있는지
  // 반복·여러 날 일정을 오늘 앞뒤로 펼친 것(알림 줄, 임박 일정)
  const nearEvents = useMemo(() => expandEvents(events, shiftDay(now.today, -60), shiftDay(now.today, 31)), [events, now.today]);
  const alerts = openAlerts(settings?.alerts, nearEvents);
  const backup = settings?.backup;
  // 위쪽 '지금 수업' 한 줄(시간표에서 켠 때만, 주말·공휴일은 쉼)
  const thisYear = Number(now.today.slice(0, 4));
  const yearHolidays = useMemo(() => holidaysOf(thisYear), [thisYear]);
  const timetable = settings?.timetable;
  const classInfo = useMemo(() => (timetable?.show ? classNow(timetable, now.today, now.time, yearHolidays) : null), [timetable, now.today, now.time, yearHolidays]);
  // 새 버전으로 바꾸고 다시 켠 뒤 한 번 알린다.
  const doneVersion = settings?.updateDone?.ok ? settings.updateDone.version : null;
  useEffect(() => {
    if (!doneVersion) return;
    say(`새 버전 ${doneVersion}으로 바꿨습니다. 기록과 설정은 그대로입니다.`, { ms: 10000 });
    call('clearUpdateDone');
  }, [doneVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  function openSettings(name = null) {
    if (!settings) return;
    setPart(name);
    setDialog('settings');
  }
  const paneLabel = { files: '파일함', search: '찾은 것', archive: '보관함', depts: '부서 명단' }[pane] ?? (selected ? dayLabel(selected.date) : '담벼락');

  // ---- 단축키
  function goBack() {
    if (linkForm) setLinkForm(null);
    else if (note) {
      if (noteMode) {
        if (canLeave()) setNoteMode(null);
      } else setNote(null);
    } else if (old) setOld(null);
    else if (pane) setPane(null);
    else if (dayMode) setDayMode(null);
    else if (selected) closeSide();
  }

  function openOriginal() {
    if (note) return;
    if (!selected) {
      say('먼저 달력에서 날짜를 골라 주세요.', { tone: 'bad' });
      return;
    }
    const focusedEvent = events.find((e) => e.id === selected.focusId);
    const target =
      notes.find((n) => n.id === selected.focusId)?.id ??
      focusedEvent?.noteId ??
      notes.find((n) => n.date === selected.date)?.id;
    if (target) openNote(target);
    else say('이 날짜에는 원문이 없습니다.', { tone: 'bad' });
  }

  const actions = {
    write: () => {
      if (note || old || pane || !selected) showDate(selected?.date ?? now.today, null, 'write');
      else setDayMode('write');
    },
    event: () => {
      if (note) {
        if (canLeave()) setNoteMode('event');
      } else if (selected && !old && !pane) setDayMode('event');
      else showDate(selected?.date ?? now.today, null, 'event');
    },
    original: openOriginal,
    edit: () => {
      if (note) {
        if (noteMode !== 'edit') setNoteMode('edit');
      } else if (!old && !pane && events.some((e) => e.id === selected?.focusId)) setDayMode({ edit: selected.focusId });
    },
    save: () => {
      const form = document.activeElement?.closest?.('form') ?? document.querySelector('.side form');
      form?.requestSubmit();
    },
    today: () => showDate(now.today),
    // 찾은 것이나 보관한 글을 보는 중에는 방향키로 화면이 바뀌지 않게 한다.
    moveDay: (by) => !old && !['search', 'archive'].includes(pane) && showDate(selected ? addDays(selected.date, by) : now.today),
    moveMonth: (by) => setView((v) => shiftMonth(v, by)),
    openLink: (i) => {
      const shown = arrangeLinks(links, linkGroups).visible; // 화면에 보이는 순서(접은 묶음은 빼고)
      if (shown[i]) call('openLink', shown[i].id);
      else say(`${i + 1}번 즐겨찾기가 없습니다.`, { tone: 'bad' });
    },
    addLink: () => {
      if (settings?.floating) {
        call('addInFloat');
        return;
      }
      setLinkForm('new');
      if (settings && !settings.drawer) change('setDrawer', true);
    },
    drawer: toggleDrawer,
    files: toggleFiles,
    search: openSearch,
    pin: () => { if (settings?.pinAvailable) setPinned(!settings.pinned); },
    hide: () => call('hide'),
    quit: () => call('quit'),
    maximize: () => call('toggleMaximize'),
    nextDisplay: () => change('nextDisplay'),
    layout: (name) => change('setLayout', name),
    zoom: async (step) => {
      const res = await change('changeZoom', step);
      if (res) say(`글자 크기 ${Math.round(res.value.zoom * 100)}%`);
    },
    settings: () => openSettings(),
    help: () => openSettings('help'), // 단축키 표는 설정 안의 '단축키' 칸
    back: goBack,
    // Delete: 누른(포커스가 있는) 글·일정, 아니면 보고 있는 원문
    remove: () => {
      const el = document.activeElement?.closest?.('[data-kind][data-id]');
      if (el?.dataset.kind === 'note') archiveNotes([el.dataset.id]);
      else if (el?.dataset.kind === 'event') removeEvent(el.dataset.id);
      else if (note && !noteMode) archiveNotes([note.id]);
    },
  };

  // 항상 최신 상태를 보도록 ref에 담아 한 번만 등록한다.
  // 담벼락 안 단축키(설정에서 바꿀 수 있음). 화면 곳곳의 키 안내 글자도 이것을 따른다.
  setAppKeys(settings?.appKeys);
  const appKeymap = useMemo(() => buildAppKeymap(settings?.appKeys), [settings?.appKeys]);
  const onKey = useRef(null);
  onKey.current = (e) => {
    const action = actionFor(e, isTyping(e.target), appKeymap);
    if (!action) return;
    // 설정·단축키 창은 Esc로 스스로 닫힌다. 그동안은 창을 다루는 키만 받는다.
    if (dialog && !['quit', 'maximize', 'nextDisplay', 'layout', 'zoom'].includes(action[0])) return;
    e.preventDefault();
    actions[action[0]](action[1]);
  };

  const onPaste = useRef(null);
  onPaste.current = (e) => {
    if (dialog || isTyping(e.target) || isTyping(document.activeElement)) return;
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text.trim()) say('복사한 글이 없습니다. 글을 먼저 복사해 주세요.', { tone: 'bad' });
    else saveText(selected?.date ?? now.today, text); // 고른 날짜가 없으면 오늘
  };

  // 일정·글을 끄는 동안 아래에 치우기 칸을 띄운다.
  useEffect(() => {
    const show = (e) => setDragItem(e.detail);
    const clear = () => { setDragItem(null); setTrashOver(false); };
    window.addEventListener('wall-drag', show);
    window.addEventListener('dragend', clear, true); // 끌던 것이 사라져 dragend를 못 받을 때도
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('wall-drag', show);
      window.removeEventListener('dragend', clear, true);
      window.removeEventListener('drop', clear);
    };
  }, []);
  const trash = {
    onDragOver: (e) => {
      if (!dragged(e, 'note', 'event')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setTrashOver(true);
    },
    onDragLeave: (e) => { if (leaving(e)) setTrashOver(false); },
    onDrop: (e) => {
      const item = dragged(e, 'note', 'event');
      setTrashOver(false);
      if (!item) return;
      e.preventDefault();
      if (item.kind === 'note') archiveNotes([item.id]);
      else removeEvent(item.id);
    },
  };

  // 탐색기에서 파일을 끌어다 놓으면 파일함에 넣는다.
  const onDrop = useRef(null);
  const boxUnder = (e) => e.target?.closest?.('[data-box]')?.dataset.box ?? null;
  const favUnder = (e) => Boolean(e.target?.closest?.('.favs'));

  // 탐색기에서 즐겨찾기 칸에 끌어다 놓은 파일·폴더를 바로 가기로 넣는다.
  async function addPathLinks(paths) {
    const res = await call('addPathLinks', paths);
    if (!res) return;
    await reload();
    const { added, skipped } = res.value;
    const more = skipped.length ? ` ${skipped.length}개는 넣지 못했습니다. ${skipped[0]}` : '';
    if (added.length) say(`즐겨찾기에 ${added.length === 1 ? `‘${added[0]}’ 바로 가기` : `바로 가기 ${added.length}개`}를 넣었습니다.${more}`, skipped.length ? { tone: 'bad' } : {});
    else if (skipped.length) say(`넣지 못했습니다. ${skipped[0]}`, { tone: 'bad' });
  }

  async function pickLinkTarget(kind) {
    const res = await call('pickLinkTarget', kind);
    return res?.value ?? null;
  }
  const dropTarget = (over) => over ?? (shownPane === 'files' ? boxId : null);
  onDrop.current = (e) => {
    setDropping(null);
    const paths = [...(e.dataTransfer?.files ?? [])].map((f) => board.filePath(f)).filter(Boolean);
    if (paths.length === 0) return;
    if (favUnder(e)) addPathLinks(paths); // 즐겨찾기 칸에 놓으면 바로 가기로
    else addFiles(paths, dropTarget(boxUnder(e)));
  };
  useEffect(() => {
    const hasFiles = (e) => Boolean(e.dataTransfer?.types?.includes('Files'));
    const over = (e) => {
      if (outsideText(e)) setTextDrag(true); // 놓을 곳(날짜 칸)은 그 칸이 정한다.
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      const over = favUnder(e) ? 'fav' : boxUnder(e);
      setDropping((d) => (d && d.over === over ? d : { over }));
    };
    const leave = (e) => {
      if (e.relatedTarget) return;
      setDropping(null);
      setTextDrag(false);
    };
    const drop = (e) => {
      setTextDrag(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      onDrop.current(e);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const onOpenPane = useRef(null);
  onOpenPane.current = (name) => { if (['snippets', 'files', 'search', 'archive', 'depts'].includes(name)) openPane(name, false, true); };

  // 떼어 둔 찾기 창에서 고른 것을 여기서 연다.
  const onOpenItem = useRef(null);
  onOpenItem.current = (item) => {
    if (item.kind === 'note') openNote(item.id, null, item.patterns);
    else if (item.kind === 'old') openOld(item.id, item.patterns);
    else if (item.kind === 'event') showDate(item.date, item.id);
    else if (item.kind === 'archive') openPane('archive', false, true);
  };

  const onQuick = useRef(null);
  onQuick.current = ({ id, date, kind }) => {
    reload();
    say(kind === 'memo' ? `빠른 메모를 ${dayLabel(date)}에 저장했습니다.` : '복사한 글을 오늘 기록에 저장했습니다.', { action: undoSave(id) });
  };

  // 윈도우 알림을 누르면 그 날짜를 보여 준다.
  const onShowDate = useRef(null);
  onShowDate.current = ({ date, id, open }) => {
    if (!showDate(date, id)) return;
    setDialog(null);
    if (open) openNote(id);
  };

  useEffect(() => {
    const key = (e) => onKey.current(e);
    const paste = (e) => onPaste.current(e);
    window.addEventListener('keydown', key);
    document.addEventListener('paste', paste);
    const offHint = board.onDockHint(setDockHint);
    const offQuick = board.onQuickSaved((payload) => onQuick.current(payload));
    const offPane = board.onOpenPane((name) => onOpenPane.current(name));
    const offItem = board.onOpenItem((item) => onOpenItem.current(item));
    const loadExt = async () => { const res = await board.externalEvents(); if (res.ok) setExtEvents(res.value); };
    loadExt();
    const offCal = board.onCalendarsChanged(loadExt);
    const offDate = board.onShowDate((payload) => onShowDate.current(payload));
    return () => {
      window.removeEventListener('keydown', key);
      document.removeEventListener('paste', paste);
      offQuick();
      offPane();
      offItem();
      offCal();
      offHint();
      offDate();
    };
  }, []);

  return (
    <div className={settings?.pinned ? 'app locked' : 'app'}>
      <header className="bar">
        <strong>담벼락</strong>
        {classInfo && (
          <button type="button" className={classInfo.current?.text ? 'class-now in-class' : 'class-now'} title="내 시간표 열기" onClick={() => call('openTimetable')}>
            {classLine(classInfo)}
          </button>
        )}
        <div className="bar-actions">
          {settings && (
            <button type="button" title={`바탕화면에 깔아 두고 위치와 크기 잠그기 (${appKey('pin')})`} aria-pressed={settings.pinned} disabled={!settings.pinAvailable} onClick={actions.pin}>
              <span className="wide">바탕화면 </span>고정 {settings.pinned ? '켬' : '끔'}
            </button>
          )}
          <button type="button" title={`글과 일정에서 찾기 (${appKey('search')})`} aria-pressed={shownPane === 'search'} onClick={() => (shownPane === 'search' ? openPane('search', true) : openSearch())}>찾기</button>
          <button type="button" title={`넣어 둔 파일 보기 (${appKey('files')})`} aria-pressed={shownPane === 'files'} onClick={toggleFiles}>파일함</button>
          <button type="button" title={`자주 쓰는 문구와 문서 양식 (어디서든 ${keyText(settings, 'snippets')})`} aria-pressed={shownPane === 'snippets'} onClick={() => openPane('snippets', true)}>문구</button>
          <button type="button" title={`설정·단축키 (${appKey('settings')})`} onClick={() => openSettings()} disabled={!settings}>설정</button>
          <WindowButtons maximized={settings?.maximized} pinned={settings?.pinned} onMinimize={() => call('minimize')} onMaximize={actions.maximize} onClose={actions.quit} />
        </div>
      </header>

      {problem && (
        <div className="problem" role="alert">
          <span>{problem}</span>
          <button type="button" onClick={reload}>다시 읽기</button>
          <button type="button" onClick={actions.settings}>저장 폴더 확인</button>
        </div>
      )}

      {backup?.overdue && !backupNoted && (
        <div className="problem" role="alert">
          <span>{backup.last ? '며칠째 백업하지 못했습니다.' : '기록을 백업하지 못했습니다.'} {backup.error}</span>
          <button type="button" onClick={() => openSettings('backup')}>백업 확인</button>
          <button type="button" onClick={() => setBackupNoted(true)}>닫기</button>
        </div>
      )}

      {backup?.on && backup.sameDisk && !backup.diskOk && !backup.overdue && !diskNoted && (
        <div className="problem soft" role="status">
          <span>백업이 기록과 같은 디스크({backup.drive})에 있어, 디스크가 고장 나거나 PC를 바꾸면 함께 잃을 수 있습니다. USB나 원드라이브 폴더로 바꾸면 더 안전합니다.</span>
          <button type="button" onClick={async () => { const res = await change('chooseBackupDir'); if (res && !res.value.backup.sameDisk) say('백업할 곳을 바꿨습니다. 오늘 안에 새 곳으로 백업합니다.'); }}>백업할 곳 바꾸기</button>
          <button type="button" onClick={async () => { if (await change('setBackupDiskOk', true)) say('알겠습니다. 이 안내는 다시 띄우지 않습니다. 설정 › 저장·백업에서 언제든 바꿀 수 있습니다.'); }}>이대로 두기</button>
          <button type="button" className="link" onClick={() => setDiskNoted(true)}>나중에</button>
        </div>
      )}

      {settings?.updateDone && !settings.updateDone.ok && (
        <div className="problem" role="alert">
          <span>새 버전{settings.updateDone.version ? ` ${settings.updateDone.version}` : ''}으로 바꾸지 못해 원래 담벼락({settings.version})을 켰습니다. {settings.updateDone.message}</span>
          <button type="button" onClick={() => call('openUpdatePage')}>받는 곳 열기</button>
          <button type="button" className="link" onClick={() => change('clearUpdateDone')}>닫기</button>
        </div>
      )}

      {settings?.update && (!updateNoted || ['download', 'extract'].includes(settings.install?.phase)) && (
        <UpdateBanner
          update={settings.update}
          version={settings.version}
          install={settings.install}
          onInstall={async () => { const res = await call('installUpdate'); if (res) setSettings(res.value); }}
          onOpen={() => call('openUpdatePage')}
          onSkip={() => change('skipUpdate', settings.update.version)}
          onLater={() => setUpdateNoted(true)}
        />
      )}

      {settings?.launchers?.packaged && settings.launchers.available && !settings.launchers.asked && !settings.launchers.desktop && !settings.launchers.startMenu && !launcherNoted && (
        <div className="problem soft" role="status">
          <span>바탕화면과 시작 메뉴에 담벼락 바로 가기를 만들까요? 다음부터 폴더를 찾지 않고 바로 켤 수 있습니다.</span>
          <button type="button" onClick={async () => { const res = await call('makeLauncher', 'both'); if (res) { setSettings(res.value.state); say(res.value.problems.length ? res.value.problems.join(' ') : '바탕화면과 시작 메뉴에 바로 가기를 만들었습니다.'); } }}>만들기</button>
          <button type="button" onClick={() => change('skipLaunchers')}>괜찮아요</button>
          <button type="button" className="link" onClick={() => setLauncherNoted(true)}>나중에</button>
        </div>
      )}

      {alerts.length > 0 && (
        <Alerts
          list={alerts}
          today={now.today}
          nowTime={now.time}
          onOpen={(e) => { if (showDate(e.date, e.id)) change('dismissAlert', e.id); }}
          onDismiss={(id) => change('dismissAlert', id)}
          onSnooze={async (e) => { if (await change('snoozeAlert', e.id, e.date, e.time, 10)) say(`‘${e.title}’ 알림을 10분 뒤에 다시 띄웁니다.`); }}
        />
      )}

      <div className="body">
      {settings?.drawer && (
        <>
        <nav className="drawer" id="drawer" aria-label="즐겨찾기" ref={drawerRef} style={{ width: drawerW ?? settings.drawerWidth ?? 220 }}>
          <div className="drawer-bar" title="끌면 따로 떼어 옮길 수 있습니다" onPointerDown={startTear}>
            <span className="dots" aria-hidden="true">⠿</span>
            <span className="bar-text">끌어서 떼기</span>
            <button type="button" className="small" title="즐겨찾기를 따로 떼기" onClick={() => { setLinkForm(null); change('detach'); }}>떼기</button>
          </div>
          <Bookmarks
            links={links}
            groups={linkGroups}
            group={linkGroup}
            form={linkForm}
            setForm={setLinkForm}
            onOpen={(id) => call('openLink', id)}
            onAdd={addLink}
            onUpdate={async (id, value) => Boolean(await changeLinks('updateLink', id, value))}
            onMove={(id, by) => changeLinks('moveLink', id, by)}
            onRemove={removeLink}
            onPick={pickLinkTarget}
            onShow={(id) => call('showLinkTarget', id)}
          />
        </nav>
        <Splitter
          direction="vertical"
          label="즐겨찾기 칸 너비"
          value={drawerW ?? settings.drawerWidth ?? 220}
          min={DRAWER_WIDTHS[0]}
          max={DRAWER_WIDTHS[1]}
          step={10}
          onChange={(v) => setDrawerW(within(Math.round(v), DRAWER_WIDTHS))}
          onReset={() => setDrawerW(220)}
          fromPointer={(e) => e.clientX - drawerRef.current.getBoundingClientRect().left}
        />
        </>
      )}
      <nav className="spines" aria-label="자주 쓰는 기능">
        {/* 즐겨찾기 칸 펼치기·접기 화살표. 떼어 두었으면 다시 붙인다. */}
        <button
          type="button"
          className="drawer-toggle"
          aria-expanded={drawerOpen}
          aria-controls="drawer"
          aria-label={settings?.floating ? '떼어 둔 즐겨찾기 붙이기' : drawerOpen ? '즐겨찾기 칸 접기' : '즐겨찾기 칸 펼치기'}
          title={`${settings?.floating ? '떼어 둔 즐겨찾기 붙이기' : drawerOpen ? '즐겨찾기 칸 접기' : '즐겨찾기 칸 펼치기'} (${appKey('drawer')})`}
          disabled={!settings}
          onClick={toggleDrawer}
        >
          <span aria-hidden="true">{drawerOpen ? '◀' : '▶'}</span>
        </button>
        <button
          type="button"
          className={['spine drawer-tab', settings?.floating && 'floating', dockHint && 'near'].filter(Boolean).join(' ')}
          style={{ '--spine': '#c9a227' }}
          aria-pressed={Boolean(settings?.floating) || drawerOpen}
          title={settings?.floating ? '즐겨찾기 · 떼어 둔 창을 앞으로 꺼내기' : `즐겨찾기 ${drawerOpen ? '넣기' : '꺼내기'} (${appKey('drawer')}) · 끌면 따로 떼어 둡니다`}
          disabled={!settings}
          onPointerDown={startDrawerTear}
          onClick={() => (settings?.floating ? change('detach') : toggleDrawer())}
        >
          즐겨찾기
        </button>
        {SPINES.map((sp) => (
          <button
            type="button"
            key={sp.pane}
            className={settings?.panels?.[sp.pane] ? 'spine floating' : 'spine'}
            style={{ '--spine': sp.color }}
            aria-pressed={sp.window ? undefined : shownPane === sp.pane || Boolean(settings?.panels?.[sp.pane])}
            title={`${sp.key ? `${sp.title} (어디서든 ${keyText(settings, sp.key)})` : sp.appKey ? `${sp.title} (${appKey(sp.appKey)})` : sp.title}${sp.window ? '' : settings?.panels?.[sp.pane] ? ' · 떼어 둔 창을 앞으로 꺼내기' : ' · 끌면 따로 떼어 둡니다'}`}
            onPointerDown={(e) => { if (!sp.window && !settings?.panels?.[sp.pane]) startPanelTear(e, sp.pane); }}
            onClick={() => {
              if (sp.pane === 'memo') call('openMemo');
              else if (sp.pane === 'ledger') call('openLedger');
              else if (sp.pane === 'timetable') call('openTimetable');
              else if (sp.pane === 'search' && shownPane !== 'search') openSearch();
              else openPane(sp.pane, true);
            }}
          >
            {sp.label}
          </button>
        ))}
      </nav>
      <main ref={mainRef} style={{ '--side': `minmax(0, ${panes.side}fr)`, '--rest': `minmax(0, ${100 - panes.side}fr)` }}>
        <aside className="side" data-pane={shownPane ?? undefined} aria-label={{ files: '파일함', search: '찾기', archive: '보관함', depts: '부서 명단', snippets: '문구·양식' }[shownPane] ?? (selected ? '날짜 상세' : '담벼락')}>
          {PANEL_NAMES[shownPane] && (
            <div className="drawer-bar pane-bar" title="끌면 따로 떼어 옮길 수 있습니다" onPointerDown={(e) => startPanelTear(e, shownPane)}>
              <span className="dots" aria-hidden="true">⠿</span>
              <span className="bar-text">끌어서 떼기</span>
              <button type="button" className="small" title="이 기능을 따로 떼어 두기 (즐겨찾기처럼 옮기고 화면 끝에 붙일 수 있습니다)" onClick={() => detachHere(shownPane)}>떼기</button>
            </div>
          )}
          {note ? (
            <NoteView
              key={note.id}
              note={note}
              mode={noteMode}
              setMode={setNoteMode}
              setDirty={setDirty}
              patterns={marks}
              backLabel={paneLabel}
              onBack={() => setNote(null)}
              onShowDay={(n) => showDate(n.date, n.id)}
              summarizing={summarizing.has(note.id)}
              reminders={settings?.reminders}
              events={events}
              onAddFound={addFound}
              onDismissFound={dismissFound}
              onOpenDepts={() => openPane('depts')}
              onForgetSender={forgetSender}
              hasAiKey={Boolean(settings?.ai.hasKey)}
              onMakeSlides={makeSlides}
              onFindFiles={findFiles}
              onOpenFile={openAttached}
              onShowAttached={(box, f) => call('showFile', box, f.id)}
              onSummarize={summarizeNote}
              onSave={saveNote}
              onArchive={archiveNote}
              onAddEvent={addEvent}
              onCopy={async (text) => { if (await call('writeClipboard', text)) say('원문을 복사했습니다.'); }}
              onShowFile={(id) => call('showNoteFile', id)}
            />
          ) : old ? (
            <OldNote
              key={old.archived}
              note={old}
              patterns={old.patterns}
              backLabel={paneLabel}
              onBack={() => setOld(null)}
              onCopy={async (text) => { if (await call('writeClipboard', text)) say('원문을 복사했습니다.'); }}
              onRestore={restoreOld}
            />
          ) : pane === 'files' ? (
            <Suspense fallback={null}><FileBox call={call} say={say} boxId={boxId} setBoxId={setBoxId} hoverId={dropping?.over ?? null} onBoxes={onBoxes} onClose={() => setPane(null)} hasAiKey={Boolean(settings?.ai.hasKey)} onMakeSlides={makeSlides} /></Suspense>
          ) : pane === 'search' ? (
            <SearchPanel
              call={call}
              query={query}
              setQuery={setQuery}
              lastId={lastFound.current}
              onOpenNote={(id, patterns) => { lastFound.current = id; openNote(id, null, patterns); }}
              onOpenOld={(archived, patterns) => { lastFound.current = archived; openOld(archived, patterns); }}
              onOpenEvent={(e) => showDate(e.date, e.id)}
              onOpenArchive={() => openPane('archive')}
              onClose={() => setPane(null)}
            />
          ) : pane === 'snippets' ? (
            <SnippetPane call={call} say={say} onClose={() => setPane(null)} />
          ) : pane === 'depts' ? (
            <Suspense fallback={null}><DeptPane call={call} say={say} terms={terms} today={now.today} onChanged={reload} onClose={() => setPane(null)} /></Suspense>
          ) : pane === 'archive' ? (
            <Archive call={call} onOpen={openOld} onRestore={restoreOld} onClose={() => setPane(null)} />
          ) : selected ? (
            <DayPanel
              key={selected.date}
              date={selected.date}
              focusId={selected.focusId}
              mode={dayMode}
              setMode={setDayMode}
              draft={drafts[selected.date] ?? ''}
              setDraft={(text) => setDrafts(({ [selected.date]: _old, ...rest }) => (text ? { ...rest, [selected.date]: text } : rest))}
              notes={notes}
              events={events}
              reminders={settings?.reminders}
              today={now.today}
              onDone={setDone}
              onClose={closeSide}
              onOpenNote={openNote}
              onSaveText={saveText}
              onDropText={dropText}
              senders={senders}
              onSetSender={setSender}
              onForgetSender={forgetSender}
              onArchiveNote={archiveNote}
              extEvents={extEvents}
              onPasteClipboard={pasteClipboard}
              onAddEvent={addEvent}
              onUpdateEvent={updateEvent}
              onRemoveEvent={removeEvent}
              onSkipDay={skipDay}
            />
          ) : (
            <SummaryList view={view} today={now.today} notes={notes} hasTerms={terms.length > 0} onSelect={showDate} onArchive={archiveNotes} onOpenArchive={() => openPane('archive')} onOpenDepts={() => openPane('depts')} hasAiKey={Boolean(settings?.ai.hasKey)} onMakeSlides={makeSlides} />
          )}
        </aside>

        <Splitter
          direction="vertical"
          label="담벼락 너비"
          value={panes.side}
          min={SIDE[0]}
          max={SIDE[1]}
          step={2}
          onChange={(v) => setPanes((p) => ({ ...p, side: within(v, SIDE) }))}
          onReset={() => setPanes((p) => ({ ...p, side: PANES.side }))}
          fromPointer={(e) => {
            const r = mainRef.current.getBoundingClientRect();
            return ((e.clientX - r.left) / r.width) * 100;
          }}
        />

        <div className="stage" ref={stageRef}>
          <Calendar
            view={view}
            today={now.today}
            selected={selected?.date}
            notes={notes}
            events={[...events].sort(compareEvents)}
            onSelect={showDate}
            onMove={actions.moveMonth}
            onToday={() => setView(monthOf(now.today))}
            onMoveItem={moveItem}
            onDropText={dropText}
            onExport={exportMonth}
            extEvents={extEvents}
          />
          <Splitter
            direction="horizontal"
            label="임박 일정 높이"
            value={panes.upcoming ?? 120}
            min={UPCOMING[0]}
            max={UPCOMING[1]}
            step={16}
            onChange={(v) => setPanes((p) => ({ ...p, upcoming: within(Math.round(v), UPCOMING) }))}
            onReset={() => setPanes((p) => ({ ...p, upcoming: null }))}
            fromPointer={(e) => stageRef.current.getBoundingClientRect().bottom - e.clientY - 6}
          />
          <Upcoming events={nearEvents} today={now.today} nowTime={now.time} height={panes.upcoming} onSelect={showDate} onDone={setDone} />
        </div>
      </main>
      </div>

      {dropping?.over === 'fav' && (
        <div className="drop-hint fav-hint" aria-hidden="true">
          <p>놓으면 즐겨찾기에 바로 가기로 넣습니다<br /><span>파일·폴더는 옮기거나 복사하지 않고, 누르면 그 자리에서 엽니다</span></p>
        </div>
      )}
      {dropping && dropping.over !== 'fav' && (
        <div className={shownPane === 'files' ? 'drop-hint beside' : 'drop-hint'} aria-hidden="true">
          <p>{dropTarget(dropping.over) ? `놓으면 '${boxNames[dropTarget(dropping.over)] ?? '파일함'}'에 복사합니다` : '놓으면 규칙에 맞는 파일함에 복사합니다'}<br /><span>원본은 그대로 남습니다{shownPane === 'files' ? ' · 왼쪽 파일함 이름 위에 놓으면 그곳에 들어갑니다' : ''}</span></p>
        </div>
      )}

      {(dragItem?.kind === 'note' || dragItem?.kind === 'event') && (
        <div className={trashOver ? 'trash-zone over' : 'trash-zone'} {...trash}>
          {dragItem.kind === 'note' ? '여기에 놓으면 보관함으로 치우기' : '여기에 놓으면 일정 지우기'}
          <span>되돌리기 할 수 있습니다</span>
        </div>
      )}

      {textDrag && !dropping && (
        <div className="drop-hint text" aria-hidden="true">
          <p>달력의 날짜 위에 놓으면 그날 기록으로 저장합니다{selected && !note && !old && !pane ? ` · 열려 있는 ${dayLabel(selected.date)} 창에 놓아도 됩니다` : ''}</p>
        </div>
      )}

      {toast && (
        // 설정 창이 열려 있어도 그 위에 보이게 한다.
        <div className={`toast ${toast.tone || ''}`} role="status" key={toast.key} popover="manual" ref={(el) => { if (el && !el.matches(':popover-open')) el.showPopover(); }}>
          <span>{toast.text}</span>
          {toast.action && (
            <button type="button" onClick={() => { const { run } = toast.action; setToast(null); run(); }}>{toast.action.label}</button>
          )}
        </div>
      )}

      {settings && !settings.maximized && !settings.pinned && <ResizeGrips />}


      {dialog === 'settings' && settings && (
        <Suspense fallback={null}><Settings
          calendar={{ call, say }}
          state={settings}
          focus={part}
          onClose={() => setDialog(null)}
          onChooseRoot={async () => {
            if (!canLeave()) return;
            if (await change('chooseRoot')) {
              closeSide();
              reload();
            }
          }}
          onOpenRoot={() => call('openRoot')}
          onPinned={setPinned}
          onAutoStart={async (value) => {
            if (await change('setAutoStart', value)) say(value ? '윈도우를 켜면 담벼락도 켜집니다.' : '자동 시작을 껐습니다.');
          }}
          onTrimMemory={async (value) => {
            if (await change('setTrimMemory', value)) say(value ? '쓰지 않을 때 메모리를 돌려줍니다.' : '메모리 돌려주기를 껐습니다.');
          }}
          onQuickPaste={async (value) => {
            const res = await change('setQuickPaste', value);
            if (!res) return;
            const k = (a) => keyText(res.value, a);
            if (!value) say(`${k('quickPaste')} 바로 저장을 껐습니다. ${k('quickSave')}는 그대로 됩니다.`);
            else if (res.value.globalKeys.quickPaste) say(`이제 글을 복사하고 ${k('quickPaste')}를 누르면 오늘 날짜에 저장됩니다.`);
            else say(`다른 프로그램이 ${k('quickPaste')}를 쓰고 있어 켜지 못했습니다. ${k('quickSave')}를 쓰거나 키를 바꾸세요.`, { tone: 'bad' });
          }}
          onSnippetKey={async (value) => {
            const res = await change('setSnippetKey', value);
            if (!res) return;
            const k = keyText(res.value, 'snippets');
            if (!value) say(`${k} 문구 상자 키를 껐습니다. 작업 표시줄 아이콘 메뉴에서는 그대로 열 수 있습니다.`);
            else if (res.value.globalKeys.snippets) say(`이제 ${k}를 누르면 문구 상자가 뜹니다.`);
            else say(`다른 프로그램이 ${k}를 쓰고 있어 켜지 못했습니다. 키를 바꿔 보세요.`, { tone: 'bad' });
          }}
          onQuickMemo={async (value) => {
            const res = await change('setQuickMemo', value);
            if (!res) return;
            const k = keyText(res.value, 'quickMemo');
            if (!value) say(`${k} 빠른 메모 키를 껐습니다. 작업 표시줄 아이콘 메뉴에서는 그대로 열 수 있습니다.`);
            else if (res.value.globalKeys.quickMemo) say(`이제 ${k}를 누르면 빠른 메모 창이 뜹니다.`);
            else say(`다른 프로그램이 ${k}를 쓰고 있어 켜지 못했습니다. 키를 바꿔 보세요.`, { tone: 'bad' });
          }}
          onReminders={(patch) => change('setReminders', patch)}
          onShortcut={async (action, accel) => {
            const r = await board.setShortcut(action, accel);
            if (!r.ok) return r.message;
            setSettings(r.value);
            return null;
          }}
          onPauseShortcuts={(on) => board.pauseShortcuts(on)}
          onAppKey={async (id, accel) => {
            const r = await board.setAppKey(id, accel);
            if (!r.ok) return r.message;
            setSettings(r.value);
            return null;
          }}
          phrase={{
            setKey: (n, id) => change('setPhraseKey', n, id),
            setMod: (mod) => change('setPhraseMod', mod),
            setFont: async (font) => { if (await change('setPasteFont', font)) say(font === 'none' ? '붙여 넣는 곳의 글꼴을 그대로 씁니다.' : `문구를 ${font}로 붙여 넣습니다.`); },
            setOn: async (on) => { if (await change('setPhraseOn', on)) say(on ? '문구 숫자 키를 켰습니다.' : '문구 숫자 키를 껐습니다. 기호를 그대로 칠 수 있습니다.'); },
          }}
          onResetAppKeys={async () => { if (await change('resetAppKeys')) say('담벼락 안 단축키를 모두 처음대로 되돌렸습니다.'); }}
          messenger={{
            onUseDetected: async () => { if (await change('useMessengerDir')) say('쿨메신저 받은 파일 폴더를 연결했습니다. 파일함에도 보입니다.'); },
            onChoose: async () => { const res = await change('chooseMessengerDir'); if (res?.value.messenger.path) say('받은 파일 폴더를 연결했습니다.'); },
            onClear: async () => { if (await change('clearMessengerDir')) say('연결을 끊었습니다. 파일함과 파일은 그대로 있습니다.'); },
            onOpenDepts: () => { setDialog(null); openPane('depts'); },
          }}
          onTestReminder={async () => { if (await call('testReminder')) say('시험 알림을 보냈습니다.'); }}
          backup={{
            onToggle: async (value) => { if (await change('setBackup', value)) say(value ? '하루에 한 번 백업합니다.' : '자동 백업을 껐습니다. 이미 백업한 것은 그대로 있습니다.'); },
            onChoose: () => change('chooseBackupDir'),
            onReset: () => change('resetBackupDir'),
            onNow: async () => {
              const res = await change('backupNow');
              if (res) say(`백업했습니다. 파일 ${res.value.backup.last.total}개`);
            },
            onOpen: () => call('openBackup'),
          }}
          onSetAiKey={async (key) => {
            const ok = Boolean(await change('setAiKey', key));
            if (ok) say('API 키를 저장했습니다.');
            return ok;
          }}
          onClearAiKey={async () => { if (await change('clearAiKey')) say('API 키를 지웠습니다.'); }}
          onOpenAiKeyPage={() => call('openAiKeyPage')}
          onLayout={actions.layout}
          onNextDisplay={actions.nextDisplay}
          onZoom={(step) => change('changeZoom', step)}
          onResetPanes={() => setPanes(PANES)}
          launcher={{
            make: async (where) => {
              const res = await call('makeLauncher', where);
              if (!res) return;
              setSettings(res.value.state);
              const r = res.value.made[0]?.result;
              say(r === 'moved' ? '옮긴 담벼락 폴더로 바로 가기를 고쳤습니다.' : r === 'same' ? '이미 바로 가기가 있습니다.' : `${where === 'desktop' ? '바탕화면' : '시작 메뉴'}에 바로 가기를 만들었습니다.`);
            },
          }}
          about={{
            setCheck: (value) => change('setUpdateCheck', value),
            checkNow: async () => {
              const r = await call('checkUpdateNow');
              if (!r) return;
              setSettings(r.value.state);
              const how = r.value.state.install?.why ? '‘받는 곳 열기’에서 받으세요.' : '‘지금 바꾸기’를 누르면 받아서 바꿉니다.';
              say(r.value.found ? `새 버전 ${r.value.found.version}이 있습니다. ${how}` : '지금 쓰는 것이 최신 버전입니다(인터넷이 막혀 있으면 확인하지 못할 수 있습니다).');
            },
            open: () => call('openUpdatePage'),
            install: async () => { const res = await call('installUpdate'); if (res) setSettings(res.value); },
          }}
        /></Suspense>
      )}
    </div>
  );
}
