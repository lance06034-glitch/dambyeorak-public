import { useEffect, useState } from 'react';
import { fullDayLabel } from './dates.mjs';

const EXAMPLE = '교무부: 홍길동, 김철수\n학생부: 이영희, 박민수\n연구부: 최지원';

// 오늘 기준으로 새로 만들 학기. 1학기는 3월 1일, 2학기는 8월 16일에 시작한다고 보고, 날짜는 바꿀 수 있다.
function nextTerm(today, terms) {
  const [y, m, d] = today.split('-').map(Number);
  const year = m < 3 ? y - 1 : y;
  const spring = m >= 3 && (m < 8 || (m === 8 && d < 16));
  let t = spring ? { year, half: 1 } : { year, half: 2 };
  const startOf = ({ year: yy, half }) => (half === 1 ? `${yy}-03-01` : `${yy}-08-16`);
  while (terms.some((x) => x.start === startOf(t))) t = t.half === 1 ? { year: t.year, half: 2 } : { year: t.year + 1, half: 1 };
  return { id: null, name: `${t.year}학년도 ${t.half}학기`, start: startOf(t), roster: terms[0]?.roster ?? '' };
}

// 학기별 부서 명단. 보낸 사람 이름으로 부서를 나눌 때 쓴다.
export default function DeptPane({ call, say, terms, today, onChanged, onClose }) {
  const [pick, setPick] = useState(() => terms[0]?.id ?? 'new');
  const current = terms.find((t) => t.id === pick) ?? null;
  const blank = () => (current ? { id: current.id, name: current.name, start: current.start, roster: current.roster } : nextTerm(today, terms));
  const [form, setForm] = useState(blank);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setForm(blank()); }, [pick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const timer = setTimeout(async () => {
      const res = await call('previewRoster', form.roster);
      if (res) setPreview(res.value);
    }, 250);
    return () => clearTimeout(timer);
  }, [form.roster, call]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const people = preview?.depts.reduce((n, d) => n + d.people.length, 0) ?? 0;

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await call('saveTerm', form);
    setBusy(false);
    if (!res) return;
    await onChanged();
    setPick(res.value);
    say(`${form.name || '학기'} 명단을 저장했습니다. 이 학기 쪽지는 보낸 사람 이름으로 부서가 나뉩니다.`);
  }

  async function remove() {
    const res = await call('removeTerm', current.id);
    if (!res) return;
    await onChanged();
    setPick('new');
    say(`${res.value.name} 명단을 지웠습니다.`, {
      action: { label: '되돌리기', run: async () => { if (await call('saveTerm', res.value)) { await onChanged(); say('되돌렸습니다.'); } } },
    });
  }

  return (
    <form className="side-body" onSubmit={save}>
      <header className="side-head">
        <h2>부서 명단</h2>
        <button type="button" onClick={onClose}>닫기</button>
      </header>
      <div className="scroll form">
        <p className="quiet">학기마다 부서와 선생님 이름을 적어 두면, 쪽지를 보낸 사람 이름으로 부서를 나눕니다. 쪽지 글에 적힌 부서 이름은 보지 않습니다.</p>
        <div className="group" role="tablist" aria-label="학기 고르기">
          {terms.map((t) => <button type="button" role="tab" key={t.id} className="small" aria-selected={pick === t.id} onClick={() => setPick(t.id)}>{t.name}</button>)}
          <button type="button" role="tab" className="small add" aria-selected={pick === 'new'} onClick={() => setPick('new')}>+ 새 학기</button>
        </div>
        <div className="two">
          <label>
            학기 이름
            <input value={form.name} maxLength={30} onChange={set('name')} placeholder="2026학년도 2학기" />
          </label>
          <label>
            이날부터 이 명단
            <input type="date" required value={form.start} onChange={set('start')} />
          </label>
        </div>
        <label className="grow">
          부서와 이름 (한 줄에 한 부서)
          <textarea value={form.roster} onChange={set('roster')} placeholder={EXAMPLE} spellCheck={false} />
        </label>
        <p className="quiet">‘부서: 이름, 이름’처럼 적습니다. 엑셀에서 ‘부서 / 이름’ 두 칸을 복사해 붙여넣어도 됩니다. 이름 뒤의 부장·선생님은 빼고 읽습니다.</p>
        {preview && (
          <div className="explain">
            <h3>{preview.depts.length > 0 ? `${preview.depts.length}개 부서, ${people}명` : '아직 읽은 이름이 없습니다'}</h3>
            {preview.depts.length > 0 && <p>{preview.depts.map((d) => `${d.name} ${d.people.length}`).join(' · ')}</p>}
            {preview.problems.map((p) => <p key={p}>{p}</p>)}
          </div>
        )}
        {pick === 'new' && terms.length > 0 && <p className="quiet">지난 학기 명단을 가져왔습니다. 바뀐 사람만 고치면 됩니다.</p>}
        {current && <p className="quiet">{fullDayLabel(current.start)}부터 다음 학기 전까지의 쪽지에 씁니다.</p>}
      </div>
      <footer className="side-foot">
        <div className="two">
          <button type="submit" className="primary" disabled={busy}>명단 저장</button>
          {current ? <button type="button" onClick={remove}>이 학기 명단 지우기</button> : <button type="button" onClick={onClose}>취소</button>}
        </div>
      </footer>
    </form>
  );
}
