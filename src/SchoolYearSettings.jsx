import { useMemo, useState } from 'react';
import { KeepEdits, heldSet, importedNote, rowKey } from './ImportKeep.jsx';

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const label = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return `${m}. ${d}.(${DAYS[new Date(y, m - 1, d).getDay()]})`;
};
// 9월부터는 다음 학년도를 준비하는 때로 본다.
const defaultYear = (now = new Date()) => (now.getMonth() + 1 >= 9 ? now.getFullYear() + 1 : now.getFullYear());

// 설정 › 일정·알림 › 학사일정: 엑셀 달력 양식 만들기, 다 쓴 양식 넣기(미리 보고 고른 것만 달력에)
export default function SchoolYearSettings({ call, say }) {
  const base = defaultYear();
  const [year, setYear] = useState(base);
  const [preview, setPreview] = useState(null); // { name, year, months, events, replacing }
  const [skip, setSkip] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(true); // 다시 넣을 때 직접 고친·지운 일정은 그대로

  const byMonth = useMemo(() => {
    if (!preview) return [];
    const groups = new Map();
    preview.events.forEach((e, i) => {
      const m = Number(e.date.slice(5, 7));
      if (!groups.has(m)) groups.set(m, []);
      groups.get(m).push({ ...e, i });
    });
    return [...groups];
  }, [preview]);

  async function make() {
    setBusy(true);
    const res = await call('makeSchoolForm', year);
    setBusy(false);
    if (!res) return;
    say(`‘${res.value.name}’을 만들었습니다${res.value.opened ? '(엑셀로 열림)' : ''}. ‘연간’ 시트의 날짜 칸에 일정을 적어 저장한 뒤 ‘다 쓴 양식 넣기’를 누르세요.`, { action: { label: '폴더 열기', run: () => call('openSchoolFolder') } });
  }

  async function pick() {
    setBusy(true);
    const res = await call('pickSchoolForm');
    setBusy(false);
    if (!res?.value) return;
    if (res.value.events.length === 0) {
      say(`‘${res.value.name}’에 적힌 일정이 없습니다. ‘연간’ 시트의 날짜 칸에 적고 저장했는지 확인해 주세요.`, { tone: 'bad' });
      return;
    }
    setSkip(new Set());
    setKeep(true);
    setPreview(res.value);
  }

  async function apply() {
    const chosen = preview.events.filter((e, i) => !skip.has(i) && !held.has(rowKey(e)));
    setBusy(true);
    const res = await call('applySchoolForm', preview.year, chosen, keep);
    setBusy(false);
    if (!res) return;
    const { added, token } = res.value;
    setPreview(null);
    say(`${preview.year}학년도 학사일정 ${added}건을 달력에 넣었습니다${importedNote(res.value)}.`, { action: { label: '되돌리기', run: () => call('undoSchoolForm', token) } });
  }

  const toggle = (i) => setSkip((old) => { const next = new Set(old); if (next.has(i)) next.delete(i); else next.add(i); return next; });
  const held = heldSet(preview, keep);
  const count = preview ? preview.events.filter((e, i) => !skip.has(i) && !held.has(rowKey(e))).length : 0;

  return (
    <div className="school-form">
      <p className="quiet">학년도를 고르고 양식을 만들면 엑셀이 열립니다. 첫 시트 ‘연간’은 3월 ~ 이듬해 2월을 A4 가로 한 장에 보는 표(공휴일 표시)이고, 여기에 적은 일정은 달별 달력 시트에도 저절로 나타납니다. 적어 저장한 뒤 넣으세요.</p>
      <div className="actions">
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="학년도">
          {[base - 1, base, base + 1].map((y) => <option key={y} value={y}>{y}학년도</option>)}
        </select>
        <button type="button" className="primary" disabled={busy} onClick={make}>양식 만들기</button>
        <button type="button" disabled={busy} onClick={pick}>다 쓴 양식 넣기</button>
        <button type="button" className="link" onClick={() => call('openSchoolFolder')}>폴더 열기</button>
      </div>
      {preview && (
        <div className="school-preview">
          <p>
            <b>{preview.name}</b> · {preview.year}학년도 · {preview.events.length}건
            {preview.replacing - (keep ? preview.edited ?? 0 : 0) > 0 && <span className="quiet"> · 전에 넣은 {preview.replacing - (keep ? preview.edited ?? 0 : 0)}건은 이것으로 바뀝니다</span>}
          </p>
          <KeepEdits preview={preview} keep={keep} onChange={setKeep} />
          <div className="school-list">
            {byMonth.map(([m, list]) => (
              <section key={m}>
                <h4>{m}월 <span className="quiet">{list.length}건</span></h4>
                {list.map((e) => (
                  <label key={e.i} className={skip.has(e.i) || held.has(rowKey(e)) ? 'off' : undefined} title={held.has(rowKey(e)) ? '담벼락에서 직접 고치거나 지운 일정이라 넣지 않습니다' : undefined}>
                    <input type="checkbox" checked={!skip.has(e.i) && !held.has(rowKey(e))} disabled={held.has(rowKey(e))} onChange={() => toggle(e.i)} />
                    <span className="school-date">{label(e.date)}</span>
                    {e.time && <b>{e.time}</b>}
                    <span>{e.title}{held.has(rowKey(e)) && <span className="quiet"> · 고치거나 지운 일정이라 그대로 둠</span>}</span>
                  </label>
                ))}
              </section>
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
