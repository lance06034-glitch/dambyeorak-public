import { useEffect, useRef, useState } from 'react';
import CalendarSettings from './CalendarSettings.jsx';
import SchoolYearSettings from './SchoolYearSettings.jsx';
import DutySettings from './DutySettings.jsx';
import BackupSettings from './BackupSettings.jsx';
import ReminderSettings from './ReminderSettings.jsx';
import { APP_KEYS, APP_KEY_GROUPS, KEY_ORDER, accelFromEvent, appAccelFromEvent, appKey, effectiveAppKeys, keyText, prettyKey } from './keys.mjs';
import { FIXED_KEYS, MOUSE_KEYS } from './shortcuts.mjs';
import { formOnly } from './snippet-fill.mjs';

const LAYOUTS = [
  ['left-half', '왼쪽 절반'],
  ['left-wide', '왼쪽 3/4'],
  ['full', '전체'],
  ['right-wide', '오른쪽 3/4'],
  ['right-half', '오른쪽 절반'],
];

// 왼쪽 분류. hint는 이름 아래 작게 보이는 '안에 무엇이 있는지'
const TABS = [
  { id: 'screen', label: '화면·시작', hint: '창 위치, 글자 크기, 고정, 자동 시작, 메모리' },
  { id: 'quick', label: '빠른 기능', hint: '바로 저장, 문구 상자, 빠른 메모' },
  { id: 'keys', label: '단축키', hint: '모든 단축키 보기·바꾸기' },
  { id: 'calendar', label: '일정·알림', hint: '일정 알림, 다른 캘린더' },
  { id: 'messenger', label: '쿨메신저', hint: '받은 파일 폴더, 부서 명단' },
  { id: 'ai', label: 'AI 요약', hint: 'Gemini API 키' },
  { id: 'storage', label: '저장·백업', hint: '저장 폴더, 자동 백업' },
];
// 다른 곳에서 '설정의 ○○'를 열 때 쓰는 이름 → 분류
const timetableSummary = (tt) => {
  const n = Object.keys(tt?.cells ?? {}).length;
  return n ? `${n}칸 · 수업 전 알림 ${tt.alert ? `${tt.alertBefore}분 전` : '끔'}` : '비어 있음';
};
const PART_TAB = { launchers: 'screen', about: 'screen', timetable: 'calendar', screen: 'screen', quick: 'quick', snippets: 'quick', memo: 'quick', keys: 'keys', help: 'keys', reminders: 'calendar', calendars: 'calendar', messenger: 'messenger', ai: 'ai', backup: 'storage', storage: 'storage' };
let lastTab = 'screen'; // 다시 열면 지난번 분류로

function AiKey({ ai, onSet, onClear, onOpenPage }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [logNote, setLogNote] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (busy || !key.trim()) return;
    setBusy(true);
    if (await onSet(key)) setKey('');
    setBusy(false);
  }

  if (!ai.available) return <p className="quiet">이 PC에서는 API 키를 안전하게 저장할 수 없어 AI 요약을 쓸 수 없습니다.</p>;
  return (
    <>
      <p>{ai.hasKey ? 'API 키가 저장되어 있습니다.' : 'Gemini API 키를 넣으면 글을 열었을 때 AI 요약을 쓸 수 있습니다.'}</p>
      <form className="key-form" onSubmit={submit}>
        <input type="password" autoComplete="off" spellCheck={false} aria-label="Gemini API 키" placeholder={ai.hasKey ? '새 키로 바꾸기' : 'Gemini API 키 붙여넣기'} value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit" className="primary" disabled={busy || !key.trim()}>{busy ? '확인하는 중…' : '저장'}</button>
      </form>
      <div className="actions">
        <button type="button" onClick={onOpenPage}>키 만드는 곳 열기</button>
        {ai.hasKey && <button type="button" onClick={onClear}>키 지우기</button>}
        <button type="button" className="link" title="AI 요약·발표 자료가 안 될 때 까닭을 적어 둔 파일" onClick={() => window.board.openAiLog().then((r) => setLogNote(r.ok ? '' : r.message))}>오류 기록 보기</button>
      </div>
      {logNote && <p className="quiet">{logNote}</p>}
      <p className="quiet">키는 이 PC에만 암호화해 저장합니다. 'AI 요약'이나 발표 자료의 'AI로 정리'를 누른 글·문서만 Google(Gemini)로 전송됩니다.</p>
      <p className="ai-warn">무료로 쓰는 키로 보낸 글은 Google이 서비스 개선에 쓰고 사람이 볼 수도 있습니다. 학생 이름, 연락처처럼 개인정보가 있는 글은 보내지 마세요.</p>
    </>
  );
}

// 단축키 한 줄: 지금 키, 바꾸기(새 키 받기), 처음대로.
// fromEvent는 누른 키를 { accel | wait | error }로 바꾸고, onApply(키 또는 null)는 실패하면 까닭을 돌려준다.
function KeyRow({ id, label, accel, def, changed, note, fromEvent, onApply, onPause }) {
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const btn = useRef(null);
  const live = useRef(false);
  live.current = listening;
  // 받는 중에 설정 창을 닫으면 놓아 둔 키를 다시 잡는다.
  useEffect(() => () => { if (live.current) onPause(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setMsg(null);
    await onPause(true);
    setListening(true);
    btn.current?.focus();
  }
  function cancel() {
    if (!live.current) return;
    setListening(false);
    onPause(false);
  }
  async function apply(next) {
    setBusy(true);
    const err = await onApply(next);
    setBusy(false);
    setListening(false);
    onPause(false);
    if (err) setMsg({ bad: true, text: err });
    else setMsg({ text: next ? `${prettyKey(next)}(으)로 바꿨습니다.` : '처음 키로 되돌렸습니다.' });
  }
  function onKeyDown(e) {
    if (!listening || busy) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return cancel();
    if (e.repeat) return undefined;
    const r = fromEvent(e.nativeEvent);
    if (r.wait) return undefined;
    if (r.error) return setMsg({ bad: true, text: r.error });
    return apply(r.accel);
  }

  return (
    <li className={changed ? 'key-row changed' : 'key-row'} data-action={id}>
      <span className="key-label">{label}{note && <em> · {note}</em>}</span>
      <kbd className={listening ? 'key-now listening' : 'key-now'}>{listening ? '새 키를 누르세요' : prettyKey(accel)}</kbd>
      <span className="key-buttons">
        <button type="button" ref={btn} className="small" aria-pressed={listening} aria-label={listening ? '그만두기' : `${label} 키 바꾸기`} onClick={busy ? undefined : listening ? cancel : start} onKeyDown={onKeyDown} onBlur={cancel}>
          {listening ? '그만두기 (Esc)' : '바꾸기'}
        </button>
        {changed && !listening && (
          <button type="button" className="small" disabled={busy} title={`처음 키 ${prettyKey(def)}로 되돌리기`} onClick={() => apply(null)}>처음대로</button>
        )}
      </span>
      {msg && <span className={msg.bad ? 'key-msg bad' : 'key-msg'} role="status">{msg.text}</span>}
    </li>
  );
}

// 바꿀 수 없는 키도 같은 줄 모양으로 보여 준다.
function FixedRow({ label, keys }) {
  return (
    <li className="key-row fixed">
      <span className="key-label">{label}</span>
      <kbd className="key-now">{keys}</kbd>
      <span className="key-buttons"><span className="quiet">바꿀 수 없음</span></span>
    </li>
  );
}

// 문구 숫자 키: 번호마다 넣을 문구, 함께 누를 키, 켜고 끄기
const PHRASE_NUMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const SHIFT_SYMBOL = { 1: '!', 2: '@', 3: '#', 4: '$', 5: '%', 6: '^', 7: '&', 8: '*', 9: '(', 0: ')' };

const isSeed = (id) => String(id).startsWith('00000000-0000-4000-a000-');

// 숫자 키 양식 고치기: 고치는 동안 '붙여 넣으면 이렇게 들어갑니다'를 바로 보여 주고, 고친 내용은 바로 저장한다.
// (저장 단추를 누르지 않고 다른 프로그램으로 가서 숫자 키를 눌러도 고친 양식이 들어가게)
// 글자를 멈추고 잠시 뒤, 다른 창으로 넘어갈 때, 설정을 닫을 때 저장한다.
function PhraseEditor({ item, onDone }) {
  const [body, setBody] = useState(item.body);
  const [status, setStatus] = useState({ text: '고친 내용은 바로 저장됩니다.' });
  const original = useRef(item.body);
  const saved = useRef(item.body);
  const latest = useRef(item.body);
  latest.current = body;
  const timer = useRef(null);

  async function persist(text = latest.current) {
    clearTimeout(timer.current);
    if (text === saved.current) return true;
    if (!text.trim()) {
      setStatus({ bad: true, text: '양식이 비어 있으면 저장하지 않습니다.' });
      return false;
    }
    saved.current = text;
    const r = await window.board.saveSnippet({ id: item.id, name: item.name, group: item.group, body: text });
    if (!r.ok) {
      saved.current = null; // 다음에 다시 저장해 본다
      setStatus({ bad: true, text: r.message });
      return false;
    }
    if (latest.current === text) setStatus({ text: `저장했습니다 (${new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}). 다음에 누를 때부터 이 양식이 들어갑니다.` });
    return true;
  }
  const flush = () => { if (latest.current !== saved.current) persist(); };

  useEffect(() => {
    if (body === saved.current) return undefined;
    setStatus({ text: '고치는 중…' });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => persist(body), 700);
    return () => clearTimeout(timer.current);
  }, [body]); // eslint-disable-line react-hooks/exhaustive-deps
  // 다른 프로그램으로 넘어가거나(설정 창을 띄운 채로) 설정을 닫으면 바로 저장
  useEffect(() => {
    window.addEventListener('blur', flush);
    return () => {
      window.removeEventListener('blur', flush);
      flush();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function reset() {
    const r = await window.board.defaultSnippet(item.id);
    if (r.ok && r.value) setBody(r.value.body);
  }
  async function close() {
    await persist();
    onDone(saved.current !== original.current);
  }
  return (
    <div className="phrase-editor">
      <label>
        ‘{item.name}’ 양식
        <textarea rows={9} value={body} onChange={(e) => setBody(e.target.value)} onBlur={flush} spellCheck={false} />
      </label>
      <p className="quiet">늘 같은 말은 그냥 글자로 쓰면 그대로 들어갑니다. {'{관련}'}처럼 쓴 곳은 붙일 때 비워 두고, {'{제목=○○○}'}처럼 쓰면 ‘○○○’이 들어갑니다. {'{오늘}'}·{'{학년도}'}는 저절로 채웁니다.</p>
      <span className="quiet">붙여 넣으면 이렇게 들어갑니다</span>
      <pre className="fill-preview" aria-label="붙여 넣을 모양">{formOnly(body)}</pre>
      <div className="actions">
        <button type="button" className="primary" onClick={close}>다 고쳤어요</button>
        {isSeed(item.id) && <button type="button" onClick={reset} title="담벼락에 처음 들어 있던 양식으로 되돌립니다">처음 양식으로</button>}
        {body !== original.current && <button type="button" onClick={() => setBody(original.current)} title="이번에 고치기 전 양식으로 되돌립니다">고치기 전으로</button>}
      </div>
      <p className={status.bad ? 'key-msg bad' : 'key-msg'} role="status">{status.text}</p>
    </div>
  );
}

function PhraseKeys({ info, phrase }) {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null); // 고치는 번호
  const [saved, setSaved] = useState(null);
  const reload = () => window.board.listSnippets().then((r) => { if (r.ok) setItems(r.value); });
  useEffect(() => { reload(); }, []);
  const shiftOnly = info.mod === 'Shift';
  const used = PHRASE_NUMS.filter((n) => info.keys[n] && items.some((i) => i.id === info.keys[n]));
  return (
    <section data-part="phrase-keys">
      <h3>문구 바로 넣기 (숫자 키)</h3>
      <label className="check">
        <input type="checkbox" checked={info.on} onChange={(e) => phrase.setOn(e.target.checked)} />
        <span><kbd>{prettyKey(info.mod)} + 숫자</kbd>를 누르면 그 번호의 문구를 쓰던 칸에 바로 넣기</span>
      </label>
      <div className="line">
        <span>함께 누를 키</span>
        <select value={info.mod} aria-label="문구 숫자 키에 함께 누를 키" onChange={(e) => phrase.setMod(e.target.value)}>
          {info.mods.map((m) => <option key={m} value={m}>{prettyKey(m)}</option>)}
        </select>
      </div>
      {info.fonts && phrase.setFont && (
        <div className="line">
          <span>붙여 넣을 글꼴</span>
          <select value={info.font} aria-label="문구를 붙여 넣을 글꼴" onChange={(e) => phrase.setFont(e.target.value)}>
            {info.fonts.map((f) => <option key={f} value={f}>{f === 'none' ? '받는 곳 글꼴 그대로' : f}</option>)}
          </select>
        </div>
      )}
      <p className="quiet">
        누르면 묻지 않고 양식만 바로 넣습니다. 비워 둔 칸과 ○○○ 자리는 붙인 뒤 공문에서 쓰면 됩니다. 늘 같은 내용은 ‘고치기’에서 양식에 넣어 두세요. 담벼락 창을 보고 있을 때는 이 키를 쓰지 않습니다.
        {shiftOnly && used.length > 0 && ` 문구를 넣은 번호의 기호(${used.map((n) => SHIFT_SYMBOL[n]).join(' ')})는 다른 프로그램에서 칠 수 없으니, 기호를 칠 일이 많으면 잠시 끄거나 번호를 비워 두세요(작업 표시줄 아이콘 메뉴에서도 끌 수 있습니다).`}
      </p>
      <ul className="key-list">
        {PHRASE_NUMS.map((n) => {
          const id = info.keys[n] ?? '';
          const item = id ? items.find((i) => i.id === id) : null;
          const missing = id && items.length > 0 && !item;
          return (
            <li key={n} className={item ? 'key-row changed' : 'key-row'} data-phrase={n}>
              <span className="key-label">
                <select value={missing ? '' : id} aria-label={`${prettyKey(info.mod)} + ${n}에 넣을 문구`} onChange={(e) => phrase.setKey(n, e.target.value || null)}>
                  <option value="">(비어 있음{shiftOnly ? ` · ${SHIFT_SYMBOL[n]} 그대로` : ''})</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{i.file ? '📄 ' : ''}{i.name} ({i.group})</option>)}
                </select>
                {info.on && id && !missing && info.ok[n] === false && <em> · 다른 프로그램이 쓰고 있어 안 됩니다</em>}
              </span>
              <kbd className="key-now">{prettyKey(`${info.mod}+${n}`)}</kbd>
              <span className="key-buttons">
                {item && !item.file && (
                  <button type="button" className="small" aria-pressed={editing === n} aria-label={`‘${item.name}’ 양식 고치기`} onClick={() => { setSaved(null); setEditing(editing === n ? null : n); }}>고치기</button>
                )}
              </span>
              {saved === n && editing !== n && <span className="key-msg" role="status">양식을 저장했습니다. 다음에 누를 때부터 바뀐 양식이 들어갑니다.</span>}
              {editing === n && item && (
                <PhraseEditor
                  key={item.id}
                  item={item}
                  onDone={async (changed) => {
                    setEditing(null);
                    await reload();
                    if (changed) setSaved(n);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function KeysPage({ state, onShortcut, onPauseShortcuts, onAppKey, onResetAppKeys, phrase }) {
  const appKeys = effectiveAppKeys(state.appKeys);
  const appChanged = Object.keys(state.appKeys ?? {}).length > 0;
  const globalOn = (accel) => KEY_ORDER.find((a) => state.shortcuts?.[a]?.on && state.shortcuts[a].accel === accel);

  // 담벼락 안 키: 서로, 그리고 전역 키와 겹치지 않게
  async function applyApp(id, accel) {
    const target = accel ?? APP_KEYS.find((k) => k.id === id).def;
    const other = APP_KEYS.find((k) => k.id !== id && appKeys[k.id] === target);
    if (other) return accel ? `이미 ‘${other.label}’에 쓰는 키입니다.` : `처음 키(${prettyKey(target)})는 지금 ‘${other.label}’에 쓰고 있습니다. 그 키를 먼저 바꿔 주세요.`;
    const g = globalOn(target);
    if (g) return `다른 프로그램을 쓰는 중에도 먹는 ‘${state.shortcuts[g].label}’ 키와 겹칩니다.`;
    return onAppKey(id, accel);
  }
  // 전역 키: 담벼락 안 키와 겹치면 담벼락 안 키가 영영 안 먹으니 막는다(전역 키끼리는 main이 본다).
  async function applyGlobal(action, accel) {
    const target = accel ?? state.shortcuts[action].def;
    const app = APP_KEYS.find((k) => appKeys[k.id] === target);
    if (app) return `담벼락 안의 ‘${app.label}’ 키와 겹칩니다. 그 키를 먼저 바꿔 주세요.`;
    return onShortcut(action, accel);
  }

  return (
    <>
      <p className="page-lead">‘바꾸기’를 누르고 새 키를 누르면 바뀝니다. Esc는 그만두기.</p>
      {state.shortcuts && (
        <section data-part="global-keys">
          <h3>다른 프로그램을 쓰는 중에도</h3>
          <p className="quiet">담벼락이 뒤에 있어도 먹는 키입니다. 꾸밈키(Ctrl·Alt·Shift) 둘 이상 + 글자·숫자, 또는 Ctrl·Alt + F키.</p>
          <ul className="key-list">
            {KEY_ORDER.filter((a) => state.shortcuts[a]).map((a) => {
              const info = state.shortcuts[a];
              const note = !info.on ? '‘빠른 기능’에서 꺼 두었습니다' : info.ok === false ? '다른 프로그램이 쓰고 있어 지금은 안 됩니다' : null;
              return <KeyRow key={a} id={a} label={info.label} accel={info.accel} def={info.def} changed={info.changed} note={note} fromEvent={accelFromEvent} onApply={(next) => applyGlobal(a, next)} onPause={onPauseShortcuts} />;
            })}
          </ul>
        </section>
      )}
      {state.phrases && phrase && <PhraseKeys info={state.phrases} phrase={phrase} />}
      <section data-part="app-keys">
        <h3>담벼락 안에서</h3>
        <p className="quiet">담벼락 창을 보고 있을 때 먹는 키입니다.</p>
        {APP_KEY_GROUPS.map((g) => (
          <div className="key-group" key={g}>
            <h4>{g}</h4>
            <ul className="key-list">
              {APP_KEYS.filter((k) => k.group === g).map((k) => (
                <KeyRow key={k.id} id={k.id} label={k.label} accel={appKeys[k.id]} def={k.def} changed={Boolean(state.appKeys?.[k.id])} fromEvent={appAccelFromEvent} onApply={(next) => applyApp(k.id, next)} onPause={onPauseShortcuts} />
              ))}
              {FIXED_KEYS.filter((f) => f.group === g).map((f) => <FixedRow key={f.keys} {...f} />)}
            </ul>
          </div>
        ))}
        {appChanged && (
          <div className="actions">
            <button type="button" onClick={onResetAppKeys}>담벼락 안 단축키 모두 처음대로</button>
          </div>
        )}
      </section>
      <section data-part="mouse">
        <h3>마우스로 끌기</h3>
        <dl className="mouse-list">
          {MOUSE_KEYS.map((m) => (
            <div key={m.keys}>
              <dt>{m.keys}</dt>
              <dd>{m.label}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

export default function Settings({ state, onClose, onChooseRoot, onOpenRoot, onPinned, onAutoStart, onTrimMemory, onQuickPaste, onQuickMemo, onSnippetKey, onReminders, onTestReminder, onShortcut, onPauseShortcuts, onAppKey, onResetAppKeys, phrase, backup, messenger, focus, onLayout, onNextDisplay, onZoom, onResetPanes, onSetAiKey, onClearAiKey, onOpenAiKeyPage, calendar, about, launcher }) {
  const ref = useRef(null);
  const page = useRef(null);
  const tabRefs = useRef({});
  const [tab, setTab] = useState(() => PART_TAB[focus] ?? lastTab);
  const k = (action) => keyText(state, action);

  useEffect(() => {
    ref.current.showModal();
  }, []);
  // 다른 곳에서 '설정의 ○○'를 열면 그 분류로 가서 그 칸을 보여 준다.
  useEffect(() => {
    if (!focus) return;
    setTab(PART_TAB[focus] ?? 'screen');
    requestAnimationFrame(() => page.current?.querySelector(`[data-part="${focus}"]`)?.scrollIntoView({ block: 'start' }));
  }, [focus]);
  useEffect(() => {
    lastTab = tab;
  }, [tab]);

  function choose(id) {
    setTab(id);
    if (page.current) page.current.scrollTop = 0;
  }
  // 위아래 화살표로 분류 옮기기
  function onNavKey(e) {
    const i = TABS.findIndex((t) => t.id === tab);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const next = TABS[(to + TABS.length) % TABS.length].id;
    choose(next);
    tabRefs.current[next]?.focus();
  }
  const toKeys = () => choose('keys');
  const keysLink = <button type="button" className="link" onClick={toKeys}>키 바꾸기</button>;

  // 펼친 항목 하나(다른 곳에서 '설정의 ○○'로 열면 그 항목)
  const [open, setOpen] = useState(focus ?? null);
  useEffect(() => { if (focus) setOpen(focus); }, [focus]);
  const item = (id, title, status, children, tone = '') => (
    <Item key={id} id={id} title={title} status={status} tone={tone} open={open === id} onToggle={() => setOpen((o) => (o === id ? null : id))}>{children}</Item>
  );
  const onOff = (on, available = true) => (!available ? '쓸 수 없음' : on ? '켜짐' : '꺼짐');
  const busyKey = (name) => `${k(name)} · 다른 프로그램이 쓰는 중`;
  const layoutName = state.pinned ? '고정됨' : state.maximized ? '최대화' : (LAYOUTS.find(([v]) => v === state.layout)?.[1] ?? '직접 정함');
  const quickBusy = state.globalKeys.quickSave === false || (state.quickPaste && state.globalKeys.quickPaste === false);
  const lastBackup = state.backup?.last?.at ? new Date(state.backup.last.at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : null;

  return (
    <dialog ref={ref} className="settings settings-wide" onClose={onClose} aria-label="설정">
      <header className="side-head">
        <h2>설정</h2>
        <button type="button" onClick={onClose}>닫기</button>
      </header>
      <div className="settings-body">
        <nav className="settings-nav" role="tablist" aria-orientation="vertical" aria-label="설정 분류" onKeyDown={onNavKey}>
          {TABS.map((t) => (
            <button
              type="button"
              role="tab"
              key={t.id}
              id={`settings-tab-${t.id}`}
              ref={(el) => { tabRefs.current[t.id] = el; }}
              aria-selected={tab === t.id}
              aria-controls="settings-page"
              tabIndex={tab === t.id ? 0 : -1}
              title={t.hint}
              onClick={() => choose(t.id)}
            >
              <b>{t.label}</b>
            </button>
          ))}
        </nav>
        <div className="settings-page" id="settings-page" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} ref={page} data-tab={tab}>
          {tab === 'screen' && (
            <>
              {item('screen', '창 위치와 크기', layoutName, (
                <>
                  <div className="group">
                    {LAYOUTS.map(([value, label]) => (
                      <button type="button" key={value} disabled={state.pinned} aria-pressed={!state.maximized && state.layout === value} onClick={() => onLayout(value)}>{label}</button>
                    ))}
                  </div>
                  {state.displays > 1 && (
                    <div className="actions">
                      <button type="button" disabled={state.pinned} onClick={onNextDisplay}>다른 모니터로 옮기기 <kbd>{appKey('nextDisplay')}</kbd></button>
                    </div>
                  )}
                  <p className="quiet">{state.pinned ? '고정되어 있어 바꿀 수 없습니다. 바탕화면 고정을 끄면 됩니다.' : '창 가장자리를 끌어도 됩니다.'}</p>
                </>
              ))}
              {item('zoom', '글자 크기', `${Math.round(state.zoom * 100)}%`, (
                <div className="group">
                  <button type="button" aria-label="글자 작게" onClick={() => onZoom(-1)}>−</button>
                  <button type="button" onClick={() => onZoom(0)}>{Math.round(state.zoom * 100)}%</button>
                  <button type="button" aria-label="글자 크게" onClick={() => onZoom(1)}>+</button>
                  <button type="button" onClick={onResetPanes}>구역 크기 처음으로</button>
                </div>
              ))}
              {item('pin', '바탕화면 고정', onOff(state.pinned, state.pinAvailable), (
                <>
                  <label className="check">
                    <input type="checkbox" checked={state.pinned} disabled={!state.pinAvailable} onChange={(e) => onPinned(e.target.checked)} />
                    다른 창들 맨 아래에 두고 위치·크기 잠그기
                  </label>
                  {state.globalKeys.toggle && <p className="quiet"><kbd>{k('toggle')}</kbd>로 앞으로 꺼내고 다시 뒤로 보냅니다.</p>}
                </>
              ))}
              {item('autostart', '자동 시작', onOff(state.autoStart.on, state.autoStart.available), (
                <>
                  <label className="check">
                    <input type="checkbox" checked={state.autoStart.on} disabled={!state.autoStart.available} onChange={(e) => onAutoStart(e.target.checked)} />
                    윈도우를 켜면 담벼락도 켜기
                  </label>
                  {state.autoStart.on && <p className="quiet">담벼락 폴더를 옮기면 여기서 다시 켜 주세요.</p>}
                </>
              ))}
              {state.launchers && item('launchers', '바로 가기', state.launchers.available ? ([state.launchers.desktop && '바탕화면', state.launchers.startMenu && '시작 메뉴'].filter(Boolean).join(' · ') || '없음') : '이 PC에서는 쓸 수 없음', (
                <>
                  <p>바탕화면이나 시작 메뉴에 담벼락 바로 가기를 만들어, 폴더를 찾지 않고 바로 켭니다.</p>
                  <div className="actions">
                    <button type="button" disabled={!state.launchers.available || state.launchers.desktop} onClick={() => launcher?.make('desktop')}>{state.launchers.desktop ? '바탕화면에 있음' : '바탕화면에 만들기'}</button>
                    <button type="button" disabled={!state.launchers.available || state.launchers.startMenu} onClick={() => launcher?.make('startMenu')}>{state.launchers.startMenu ? '시작 메뉴에 있음' : '시작 메뉴에 만들기'}</button>
                  </div>
                  <p className="quiet">담벼락 폴더를 옮겼으면 다시 눌러 새 위치로 고칩니다.</p>
                </>
              ))}
              {item('memory', '메모리', onOff(state.trimMemory, state.trimAvailable), (
                <>
                  <label className="check">
                    <input type="checkbox" checked={state.trimMemory} disabled={!state.trimAvailable} onChange={(e) => onTrimMemory(e.target.checked)} />
                    쓰지 않을 때 메모리 돌려주기
                  </label>
                  <p className="quiet">2분쯤 쓰지 않으면 작업 관리자의 담벼락 메모리가 3분의 1쯤으로 줄어듭니다.</p>
                </>
              ))}
              {item('about', '담벼락 정보', `버전 ${state.version}${state.update ? ` · 새 버전 ${state.update.version} 있음` : ''}`, (
                <>
                  <p>지금 쓰는 버전: <b>{state.version}</b>{state.update && <> · 새 버전 <b>{state.update.version}</b>이 나왔습니다.</>}</p>
                  <label className="check">
                    <input type="checkbox" checked={state.updateCheck} onChange={(e) => about?.setCheck(e.target.checked)} />
                    새 버전이 나오면 알려 주기(하루에 한 번 깃허브의 공개 저장소를 확인)
                  </label>
                  <div className="actions">
                    {state.update && !state.install?.why && <button type="button" className="primary" disabled={['download', 'extract'].includes(state.install?.phase)} onClick={() => about?.install()}>지금 바꾸기</button>}
                    <button type="button" onClick={() => about?.checkNow()}>지금 확인</button>
                    <button type="button" className="link" onClick={() => about?.open()}>받는 곳 열기</button>
                  </div>
                  {state.install?.why ? (
                    <p className="quiet">{state.install.why} 새 버전은 zip을 받아 담벼락 폴더를 새것으로 바꾸면 됩니다. 기록(문서\담벼락기록)과 설정은 그대로 남습니다.</p>
                  ) : (
                    <p className="quiet">새 버전이 나오면 ‘지금 바꾸기’로 받아서 바꾸고 다시 켭니다. 기록(문서\담벼락기록)과 설정은 그대로 남습니다.</p>
                  )}
                </>
              ), state.update ? 'bad' : '')}
            </>
          )}

          {tab === 'quick' && (
            <>
              <p className="page-lead">담벼락이 켜져 있으면 다른 프로그램에서도 먹는 키입니다(왼쪽 Ctrl·Alt).</p>
              {item('quick', '복사한 글 바로 저장', quickBusy ? '다른 프로그램이 키를 쓰는 중' : `${k('quickSave')}${state.quickPaste ? ` · ${k('quickPaste')}` : ''}`, (
                <>
                  <p>
                    <kbd>{k('quickSave')}</kbd>{' '}
                    {state.globalKeys.quickSave ? '늘 켜져 있습니다.' : '다른 프로그램이 쓰고 있어 지금은 안 됩니다.'} {keysLink}
                  </p>
                  <label className="check">
                    <input type="checkbox" checked={state.quickPaste} onChange={(e) => onQuickPaste(e.target.checked)} />
                    <span><kbd>{k('quickPaste')}</kbd>로도 저장하기</span>
                  </label>
                  {state.quickPaste && state.globalKeys.quickPaste === false
                    ? <p className="quiet bad-text">다른 프로그램이 {k('quickPaste')}를 쓰고 있어 지금은 안 됩니다.</p>
                    : state.quickPaste && state.shortcuts?.quickPaste?.accel === 'Control+Alt+V' && <p className="quiet">엑셀·워드의 ‘선택하여 붙여넣기’(Ctrl + Alt + V)와 겹칩니다.</p>}
                </>
              ), quickBusy ? 'bad' : '')}
              {item('snippets', '문구 상자', !state.snippetKey ? '꺼짐' : state.globalKeys.snippets === false ? busyKey('snippets') : k('snippets'), (
                <>
                  <label className="check">
                    <input type="checkbox" checked={state.snippetKey} onChange={(e) => onSnippetKey(e.target.checked)} />
                    <span><kbd>{k('snippets')}</kbd>(으)로 문구 상자 열기</span>
                  </label>
                  <p className="quiet">고르면 쓰던 칸에 바로 붙여 넣습니다. {keysLink}</p>
                </>
              ), state.snippetKey && state.globalKeys.snippets === false ? 'bad' : '')}
              {state.phrases && phrase && item('phrase-quick', '문구 숫자 키', state.phrases.on ? `${prettyKey(state.phrases.mod)} + 1~0 · ${Object.keys(state.phrases.keys ?? {}).length}개` : '꺼짐', (
                <>
                  <label className="check">
                    <input type="checkbox" checked={state.phrases.on} onChange={(e) => phrase.setOn(e.target.checked)} />
                    <span><kbd>{prettyKey(state.phrases.mod)} + 1~0</kbd>(으)로 정해 둔 문구 바로 넣기</span>
                  </label>
                  <p className="quiet"><button type="button" className="link" onClick={toKeys}>번호마다 넣을 문구 정하기</button></p>
                </>
              ))}
              {item('memo', '빠른 메모', !state.quickMemo ? '꺼짐' : state.globalKeys.quickMemo === false ? busyKey('quickMemo') : k('quickMemo'), (
                <>
                  <label className="check">
                    <input type="checkbox" checked={state.quickMemo} onChange={(e) => onQuickMemo(e.target.checked)} />
                    <span><kbd>{k('quickMemo')}</kbd>(으)로 빠른 메모 창 열기</span>
                  </label>
                  <p className="quiet">Ctrl + Enter로 저장, Esc로 닫으면 쓰던 글은 남습니다. {keysLink}</p>
                </>
              ), state.quickMemo && state.globalKeys.quickMemo === false ? 'bad' : '')}
            </>
          )}

          {tab === 'keys' && <KeysPage state={state} onShortcut={onShortcut} onPauseShortcuts={onPauseShortcuts} onAppKey={onAppKey} onResetAppKeys={onResetAppKeys} phrase={phrase} />}

          {tab === 'calendar' && (
            <>
              {item('reminders', '일정 알림', state.reminders?.on ? `켜짐 · ${state.reminders.lead}분 전` : '꺼짐', (
                <ReminderSettings value={state.reminders} onChange={onReminders} onTest={onTestReminder} />
              ))}
              {calendar && item('timetable', '내 시간표', timetableSummary(state.timetable), (
                <>
                  <p>월~금 교시마다 반·과목을 적어 두면 담벼락 위쪽에 지금·다음 수업이 보이고, 수업 전에 알려 줄 수도 있습니다.</p>
                  <div className="actions">
                    <button type="button" onClick={() => calendar.call('openTimetable')}>시간표 열기</button>
                  </div>
                  <p className="quiet">왼쪽 책등의 ‘시간표’로도 엽니다. 시간표는 저장 폴더에 있어 같은 기록 폴더를 쓰는 다른 PC에서도 같습니다.</p>
                </>
              ))}
              {calendar && item('school', '학사일정', '엑셀 달력 양식 만들기 · 넣기', <SchoolYearSettings call={calendar.call} say={calendar.say} />)}
              {calendar && item('duty', '당번', '배정하기 · 내 당번 넣기', <DutySettings call={calendar.call} say={calendar.say} />)}
              {calendar && item('calendars', '다른 캘린더', '구글 캘린더 등 내보내기·가져오기', <CalendarSettings call={calendar.call} say={calendar.say} bare />)}
            </>
          )}

          {tab === 'messenger' && item('messenger', '쿨메신저', state.messenger.path ? '받은 파일 폴더 연결됨' : '연결 안 됨', (
            <>
              {state.messenger.path ? <p className="path">{state.messenger.path}</p> : <p className="quiet">받은 파일 폴더를 정하면 쪽지에 이어진 첨부 파일을 보여 줍니다.</p>}
              <div className="actions">
                {state.messenger.detected && <button type="button" className="primary" title={state.messenger.detected} onClick={messenger.onUseDetected}>찾은 폴더 쓰기</button>}
                <button type="button" onClick={messenger.onChoose}>{state.messenger.path ? '다른 폴더 고르기' : '폴더 고르기'}</button>
                {state.messenger.path && <button type="button" onClick={messenger.onClear}>연결 끊기</button>}
                <button type="button" onClick={messenger.onOpenDepts}>부서 명단</button>
              </div>
              <p className="quiet">쿨메신저 안의 기록은 읽지 않고, 받은 파일 폴더만 봅니다.</p>
            </>
          ))}

          {tab === 'ai' && item('ai', 'AI 요약', !state.ai.available ? '쓸 수 없음' : state.ai.hasKey ? '키 저장됨' : '키 없음', (
            <AiKey ai={state.ai} onSet={onSetAiKey} onClear={onClearAiKey} onOpenPage={onOpenAiKeyPage} />
          ))}

          {tab === 'storage' && (
            <>
              {item('storage', '저장 폴더', String(state.root ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '', (
                <>
                  <p className="path">{state.root}</p>
                  <div className="actions">
                    <button type="button" onClick={onChooseRoot}>폴더 바꾸기</button>
                    <button type="button" onClick={onOpenRoot}>폴더 열기</button>
                  </div>
                  <p className="quiet">바꿔도 이전 폴더의 기록은 그대로 남습니다.</p>
                </>
              ))}
              {item('backup', '자동 백업', state.backup?.error ? '백업에 문제가 있습니다' : state.backup?.on ? `켜짐${lastBackup ? ` · 마지막 ${lastBackup}` : ''}${state.backup?.sameDisk ? ' · 기록과 같은 디스크' : ''}` : '꺼짐', (
                <BackupSettings value={state.backup} {...backup} />
              ), state.backup?.error ? 'bad' : '')}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

// 설정 한 줄: 이름 · 지금 상태 · 바꾸기. 펼쳤을 때만 안의 칸을 만든다.
function Item({ id, title, status, tone, open, onToggle, children }) {
  return (
    <section className={`set-item${open ? ' open' : ''}`} data-part={id}>
      <div className="set-head">
        <h3>{title}</h3>
        <span className={`set-status ${tone}`} title={status}>{status}</span>
        <button type="button" className="small" aria-expanded={open} onClick={onToggle}>{open ? '접기' : '바꾸기'}</button>
      </div>
      {open && <div className="set-body">{children}</div>}
    </section>
  );
}
