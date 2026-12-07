import { useCallback, useEffect, useRef, useState } from 'react';
import { DAYS, MAX_PERIODS, ALERT_BEFORE, cellKey, cleanTimetable, nextPeriod, classNow, classLine } from './timetable.mjs';
import { holidaysOf } from './holidays.mjs';

const board = window.board;
const pad = (n) => String(n).padStart(2, '0');
function readNow() {
  const d = new Date();
  return { today: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, weekday: d.getDay() };
}
const same = (a, b) => JSON.stringify(cleanTimetable(a)) === JSON.stringify(cleanTimetable(b));
const timeText = (at) => new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

// 내 시간표: 월~금 × 교시 칸에 반·과목을 적어 두고, 오늘·지금 수업을 표시한다. 고치면 잠시 뒤 저절로 저장한다.
export default function TimetableWindow() {
  const [tt, setTt] = useState(null);
  const [gen, setGen] = useState(0); // 바깥에서 바뀐 시간표를 받으면 칸을 새로 그린다(입력 중인 칸은 건드리지 않으려고 칸은 비제어)
  const [status, setStatus] = useState({ text: '불러오는 중…' });
  const [editTimes, setEditTimes] = useState(false);
  const [now, setNow] = useState(readNow);
  const latest = useRef(null);
  const saved = useRef(null);
  const timer = useRef(null);
  const undoTimer = useRef(null);

  const load = useCallback(async () => {
    const res = await board.getTimetable();
    if (!res.ok) { setStatus({ text: res.message, bad: true }); return; }
    // 고치는 중(아직 저장 안 함)이면 덮어쓰지 않는다. 내용이 같으면 칸도 그대로 둔다.
    if (latest.current && latest.current !== saved.current) return;
    if (latest.current && same(latest.current, res.value)) return;
    latest.current = res.value;
    saved.current = res.value;
    setTt(res.value);
    setGen((g) => g + 1);
    setStatus((s) => (s.text === '불러오는 중…' ? { text: '' } : s));
  }, []);

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    const value = latest.current;
    if (!value || value === saved.current) return true;
    setStatus((st) => (st.undo ? st : { text: '저장하는 중…' }));
    const res = await board.saveTimetable(value);
    if (!res.ok) { setStatus({ text: res.message, bad: true }); return false; }
    saved.current = value;
    // '되돌리기'가 떠 있으면 그대로 둔다(저장했다는 말로 덮지 않음).
    if (latest.current === value) setStatus((st) => (st.undo ? st : { text: `저장했습니다 (${timeText(Date.now())})` }));
    return true;
  }, []);

  const update = useCallback((fn, { soon = false } = {}) => {
    const next = fn(latest.current);
    latest.current = next;
    setTt(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, soon ? 50 : 600);
  }, [save]);

  // 크게 바꾼 것(교시 빼기·모두 지우기)은 6초 동안 되돌릴 수 있다.
  const withUndo = useCallback((fn, text) => {
    const before = latest.current;
    update(fn, { soon: true });
    setGen((g) => g + 1);
    clearTimeout(undoTimer.current);
    setStatus({ text, undo: () => { update(() => before, { soon: true }); setGen((g) => g + 1); setStatus({ text: '되돌렸습니다.' }); } });
    undoTimer.current = setTimeout(() => setStatus((s) => (s.undo ? { text: '' } : s)), 6000);
  }, [update]);

  useEffect(() => {
    load();
    const off = board.onChanged(() => load());
    const tick = setInterval(() => setNow(readNow()), 20000);
    const flush = () => save();
    window.addEventListener('blur', flush);
    const offFlush = board.onTableFlush(async () => { await save(); board.timetableSaved(); });
    return () => { off(); clearInterval(tick); window.removeEventListener('blur', flush); offFlush(); clearTimeout(timer.current); clearTimeout(undoTimer.current); };
  }, [load, save]);

  if (!tt) return <div className="table-page"><p className={status.bad ? 'bad-text tt-loading' : 'quiet tt-loading'}>{status.text}</p></div>;

  const holidays = holidaysOf(Number(now.today.slice(0, 4)));
  const holiday = holidays.get(now.today);
  const todayCol = !holiday && now.weekday >= 1 && now.weekday <= 5 ? now.weekday : 0;
  const nowInfo = classNow(tt, now.today, now.time, holidays);
  const nowNo = nowInfo?.current?.no ?? 0;

  function move(e, day, period) {
    let to = null;
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) to = e.shiftKey ? period - 1 : period + 1;
    else if (e.key === 'ArrowDown') to = period + 1;
    else if (e.key === 'ArrowUp') to = period - 1;
    if (to === null) return;
    e.preventDefault();
    document.querySelector(`[data-cell="${cellKey(day, to)}"]`)?.focus();
  }

  const setTime = (i, which, value) => update((t) => ({ ...t, periods: t.periods.map((p, j) => (j === i ? { ...p, [which]: value } : p)) }));
  const addPeriod = () => update((t) => ({ ...t, periods: [...t.periods, nextPeriod(t.periods)] }), { soon: true });
  const removePeriod = () => {
    const n = tt.periods.length;
    const filled = DAYS.some((_, d) => tt.cells[cellKey(d + 1, n)]);
    const drop = (t) => ({ ...t, periods: t.periods.slice(0, -1), cells: Object.fromEntries(Object.entries(t.cells).filter(([k]) => !k.endsWith(`-${n}`))) });
    if (filled) withUndo(drop, `${n}교시를 뺐습니다.`);
    else update(drop, { soon: true });
  };
  const filledCount = Object.values(tt.cells).filter((v) => String(v).trim()).length;

  return (
    <div className="table-page tt-page">
      <header className="table-bar">
        <h1>내 시간표</h1>
        <span className={status.bad ? 'table-status bad-text' : 'table-status'} role="status">
          {status.text}
          {status.undo && <button type="button" className="link" onClick={status.undo}>되돌리기</button>}
        </span>
        <button type="button" aria-pressed={editTimes} onClick={() => setEditTimes((v) => !v)}>{editTimes ? '시각 고치기 끝' : '교시 시각 고치기'}</button>
        <button type="button" disabled={!filledCount} onClick={() => withUndo((t) => ({ ...t, cells: {} }), '시간표 칸을 모두 비웠습니다.')}>모두 지우기</button>
      </header>
      <p className="table-help">
        {holiday ? `오늘은 ${holiday.join('·')}이라 수업 표시를 쉽니다. ` : nowInfo ? `지금: ${classLine(nowInfo)} · ` : ''}
        칸을 눌러 반·과목을 적습니다(예: 2-3 국어) · Enter 아래로 · Tab 오른쪽 · 고치면 저절로 저장
      </p>
      <div className="table-scroll tt-scroll">
        <table className="tt-grid" key={gen}>
          <thead>
            <tr>
              <th className="tt-corner">교시</th>
              {DAYS.map((d, i) => <th key={d} className={todayCol === i + 1 ? 'today' : undefined}>{d}{todayCol === i + 1 && <span className="tt-today">오늘</span>}</th>)}
            </tr>
          </thead>
          <tbody>
            {tt.periods.map((p, i) => {
              const no = i + 1;
              return (
                <tr key={no} className={nowNo === no && todayCol ? 'now' : undefined}>
                  <th className="tt-period">
                    <b>{no}교시</b>
                    {editTimes ? (
                      <span className="tt-times">
                        <input type="time" aria-label={`${no}교시 시작`} value={p.start} onChange={(e) => setTime(i, 'start', e.target.value)} />
                        <input type="time" aria-label={`${no}교시 끝`} value={p.end} onChange={(e) => setTime(i, 'end', e.target.value)} />
                      </span>
                    ) : <span className="tt-time">{p.start}~{p.end}</span>}
                  </th>
                  {DAYS.map((d, j) => {
                    const key = cellKey(j + 1, no);
                    const cls = [todayCol === j + 1 ? 'today' : '', todayCol === j + 1 && nowNo === no ? 'now' : ''].filter(Boolean).join(' ');
                    return (
                      <td key={key} className={cls || undefined}>
                        <input
                          data-cell={key}
                          aria-label={`${d}요일 ${no}교시`}
                          maxLength={40}
                          defaultValue={tt.cells[key] ?? ''}
                          onInput={(e) => { const v = e.currentTarget.value; update((t) => ({ ...t, cells: { ...t.cells, [key]: v } })); }}
                          onKeyDown={(e) => move(e, j + 1, no)}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="tt-rows">
          <button type="button" disabled={tt.periods.length >= MAX_PERIODS} onClick={addPeriod}>교시 더하기</button>
          <button type="button" disabled={tt.periods.length <= 1} onClick={removePeriod}>마지막 교시 빼기</button>
        </div>
      </div>
      <footer className="tt-foot">
        <label className="check">
          <input type="checkbox" checked={tt.show} onChange={(e) => { const v = e.target.checked; update((t) => ({ ...t, show: v }), { soon: true }); }} />
          담벼락 위쪽에 지금·다음 수업 보이기
        </label>
        <label className="check">
          <input type="checkbox" checked={tt.alert} onChange={(e) => { const v = e.target.checked; update((t) => ({ ...t, alert: v }), { soon: true }); }} />
          수업 시작
          <select value={tt.alertBefore} aria-label="몇 분 전에 알릴지" onChange={(e) => { const v = Number(e.target.value); update((t) => ({ ...t, alertBefore: v }), { soon: true }); }}>
            {ALERT_BEFORE.map((m) => <option key={m} value={m}>{m}분</option>)}
          </select>
          전에 알림
        </label>
        <span className="quiet">주말·공휴일은 쉽니다. 방학에는 위 두 가지를 꺼 두세요.</span>
      </footer>
    </div>
  );
}
