import { useMemo, useState } from 'react';
import { KeepEdits, heldSet, importedNote, rowKey } from './ImportKeep.jsx';

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const NAME_KEY = 'wall.myName';
const pad = (n) => String(n).padStart(2, '0');
const label = (key) => { const [y, m, d] = key.split('-').map(Number); return `${m}. ${d}.(${DAYS[new Date(y, m - 1, d).getDay()]})`; };
// 기본 기간: 다음 달 1일 ~ 말일
function nextMonth(now = new Date()) {
  const y = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  const m = (now.getMonth() + 1) % 12 + 1;
  return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}` };
}

// 설정 › 일정·알림 › 당번: (담당자) 양식 만들기 → 배정하기, (모두) 당번표에서 내 당번만 달력에
export default function DutySettings({ call, say }) {
  const [range, setRange] = useState(nextMonth);
  const [result, setResult] = useState(null);
  const [me, setMe] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [preview, setPreview] = useState(null);
  const [skip, setSkip] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(true); // 다시 넣을 때 직접 고친·지운 당번은 그대로
  const run = async (fn) => { setBusy(true); try { return await fn(); } finally { setBusy(false); } };

  async function make() {
    const res = await run(() => call('makeDutyForm', range.start, range.end));
    if (res) say(`‘${res.value.name}’을 만들었습니다${res.value.opened ? '(엑셀로 열림)' : ''}. 교사 명단·시간표, 당번 종류, 근무 날짜를 채워 저장한 뒤 ‘배정하기’를 누르세요.`, { action: { label: '폴더 열기', run: () => call('openDutyFolder') } });
  }
  async function assign() {
    const res = await run(() => call('assignDuty'));
    if (res?.value) { setResult(res.value); say(`‘${res.value.name}’을 만들었습니다${res.value.opened ? '(엑셀로 열림)' : ''}.`); }
  }
  async function pick() {
    const name = me.trim();
    localStorage.setItem(NAME_KEY, name);
    const res = await run(() => call('pickRoster', name));
    if (!res?.value) return;
    if (res.value.events.length === 0) {
      const sample = res.value.people.slice(0, 12).join(', ');
      say(`당번표에 ‘${res.value.me}’ 이름이 없습니다.${sample ? ` 당번표의 이름: ${sample}${res.value.people.length > 12 ? ' …' : ''}` : ''}`, { tone: 'bad' });
      return;
    }
    setSkip(new Set());
    setKeep(true);
    setPreview(res.value);
  }
  async function apply() {
    const chosen = preview.events.filter((e, i) => !skip.has(i) && !held.has(rowKey(e)));
    const res = await run(() => call('applyRoster', preview.source, chosen, keep));
    if (!res) return;
    const { added, token } = res.value;
    setPreview(null);
    say(`${preview.title} 당번 ${added}건을 달력에 넣었습니다${importedNote(res.value)}.`, { action: { label: '되돌리기', run: () => call('undoSchoolForm', token) } });
  }
  const toggle = (i) => setSkip((old) => { const next = new Set(old); if (next.has(i)) next.delete(i); else next.add(i); return next; });
  const held = heldSet(preview, keep);
  const count = preview ? preview.events.filter((e, i) => !skip.has(i) && !held.has(rowKey(e))).length : 0;
  const people = useMemo(() => (result ? result.counts.filter((c) => !c.skip) : []), [result]);

  return (
    <div className="duty-form">
      <h4>당번 배정하기 <span className="quiet">당번 담당 선생님</span></h4>
      <p className="quiet">기간을 정해 양식을 만들고, 엑셀에서 교사 명단·시간표·당번 종류·근무 날짜를 채워 저장한 뒤 ‘배정하기’로 그 파일을 고르면 횟수가 고르게 배정된 당번표(엑셀)가 새로 만들어집니다.</p>
      <div className="actions">
        <input type="date" value={range.start} aria-label="시작 날짜" onChange={(e) => setRange((r) => ({ ...r, start: e.target.value }))} />
        <span className="quiet">~</span>
        <input type="date" value={range.end} aria-label="끝 날짜" onChange={(e) => setRange((r) => ({ ...r, end: e.target.value }))} />
        <button type="button" className="primary" disabled={busy} onClick={make}>양식 만들기</button>
        <button type="button" disabled={busy} onClick={assign}>배정하기</button>
        <button type="button" className="link" onClick={() => call('openDutyFolder')}>폴더 열기</button>
      </div>
      {result && (
        <div className="duty-result">
          <p>
            <b>{result.name}</b> · 근무 {result.days}일 · {result.slots}자리 · 사람마다 {result.min === result.max ? `${result.min}번` : `${result.min} ~ ${result.max}번`}
            {result.emptyCount > 0 ? <span className="bad-text"> · 빈 자리 {result.emptyCount}</span> : ' · 빈 자리 없음'}
          </p>
          <p className="duty-counts">{people.map((c) => <span key={c.name}>{c.name} <b>{c.total}</b></span>)}</p>
          {result.empty.length > 0 && <p className="bad-text">할 수 있는 사람이 모자란 날: {result.empty.map((e) => `${label(e.date)} ${e.kind}`).join(', ')}</p>}
          {result.problems.map((p) => <p key={p} className="quiet">· {p}</p>)}
        </div>
      )}

      <h4>내 당번 달력에 넣기 <span className="quiet">모든 선생님</span></h4>
      <p className="quiet">받은 당번표(엑셀)를 고르면 내 이름이 있는 당번만 달력에 들어갑니다. 고친 당번표를 다시 넣으면 그 당번표의 일정만 새것으로 바뀝니다.</p>
      <div className="actions">
        <input className="duty-name" value={me} maxLength={20} placeholder="내 이름" aria-label="내 이름" onChange={(e) => setMe(e.target.value)} />
        <button type="button" className="primary" disabled={busy || !me.trim()} onClick={pick}>당번표 넣기</button>
      </div>
      {preview && (
        <div className="school-preview">
          <p>
            <b>{preview.name}</b> · {preview.me} 선생님 당번 {preview.events.length}건
            {preview.replacing - (keep ? preview.edited ?? 0 : 0) > 0 && <span className="quiet"> · 전에 넣은 {preview.replacing - (keep ? preview.edited ?? 0 : 0)}건은 이것으로 바뀝니다</span>}
          </p>
          <KeepEdits preview={preview} keep={keep} onChange={setKeep} />
          <div className="school-list">
            {preview.events.map((e, i) => (
              <label key={i} className={skip.has(i) || held.has(rowKey(e)) ? 'off' : undefined} title={held.has(rowKey(e)) ? '담벼락에서 직접 고치거나 지운 당번이라 넣지 않습니다' : undefined}>
                <input type="checkbox" checked={!skip.has(i) && !held.has(rowKey(e))} disabled={held.has(rowKey(e))} onChange={() => toggle(i)} />
                <span className="school-date">{label(e.date)}</span>
                {e.time && <b>{e.time}</b>}
                <span>{e.title}{held.has(rowKey(e)) && <span className="quiet"> · 고치거나 지운 당번이라 그대로 둠</span>}</span>
              </label>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="primary" disabled={busy || count === 0} onClick={apply}>달력에 넣기({count}건)</button>
            <button type="button" onClick={() => setPreview(null)}>취소</button>
          </div>
        </div>
      )}
    </div>
  );
}
