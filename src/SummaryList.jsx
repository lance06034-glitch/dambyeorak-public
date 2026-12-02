import { useEffect, useRef, useState } from 'react';
import { fromKey, WEEKDAYS } from './dates.mjs';
import { dragSource } from './drag.mjs';
import SlideMaker from './SlideMaker.jsx';

// 담벼락: 보고 있는 달의 기록을 최근 날짜부터 한 줄씩 보여준다.
// 줄마다 × 로 바로 치우고, '여러 개 고르기'로 한꺼번에 치운다(보관함으로, 되돌리기 가능).
export default function SummaryList({ view, today, notes, hasTerms, onSelect, onArchive, onOpenArchive, onOpenDepts, hasAiKey, onMakeSlides }) {
  const [dept, setDept] = useState(''); // '' 전체, '-' 모름
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const last = useRef(null); // Shift로 이어 고를 때 처음 고른 줄
  const month = `${view.year}-${String(view.month).padStart(2, '0')}`;
  const all = notes.filter((n) => n.date.startsWith(month)).reverse();
  const depts = [...new Set(all.map((n) => n.dept).filter(Boolean))];
  const shown = dept && dept !== '-' && !depts.includes(dept) ? '' : dept;
  const list = all.filter((n) => !shown || (shown === '-' ? !n.dept : n.dept === shown));
  const chosen = list.filter((n) => picked.has(n.id));

  // 달이나 부서를 바꾸면 고른 것을 푼다(안 보이는 글을 치우지 않게).
  useEffect(() => { setPicked(new Set()); last.current = null; }, [month, shown]);

  function stopPicking() {
    setPicking(false);
    setPicked(new Set());
    last.current = null;
  }

  function toggle(i, shift) {
    const id = list[i].id;
    const from = last.current; // 아래 함수는 나중에 불리므로 지금 값을 잡아 둔다.
    setPicked((old) => {
      const next = new Set(old);
      if (shift && from !== null) {
        const on = !old.has(id);
        const [a, b] = [Math.min(from, i), Math.max(from, i)];
        for (let k = a; k <= b; k++) on ? next.add(list[k].id) : next.delete(list[k].id);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    last.current = i;
  }

  async function archivePicked() {
    if (chosen.length === 0) return;
    if (await onArchive(chosen.map((n) => n.id))) stopPicking();
  }

  return (
    <div className="side-body">
      <header className="side-head">
        <h2>{view.month}월 한 줄 요약</h2>
        <span className="quiet">{list.length}건</span>
        {list.length > 0 && (
          <button type="button" className="small" aria-pressed={picking} title="글을 여러 개 골라 한꺼번에 보관함으로 치우기" onClick={() => (picking ? stopPicking() : setPicking(true))}>
            {picking ? '그만 고르기' : '여러 개 고르기'}
          </button>
        )}
      </header>
      {hasTerms ? (
        depts.length > 0 && (
          <div className="group dept-filter" role="group" aria-label="부서별로 모아 보기">
            <button type="button" className="small" aria-pressed={!shown} onClick={() => setDept('')}>전체</button>
            {depts.map((d) => <button type="button" key={d} className="small" aria-pressed={shown === d} onClick={() => setDept(d)}>{d} {all.filter((n) => n.dept === d).length}</button>)}
            {all.some((n) => !n.dept) && <button type="button" className="small" aria-pressed={shown === '-'} onClick={() => setDept('-')}>모름 {all.filter((n) => !n.dept).length}</button>}
          </div>
        )
      ) : (
        <button type="button" className="link dept-start" title="학기마다 부서 명단을 적어 두면 보낸 사람 이름으로 부서를 나눕니다" onClick={onOpenDepts}>부서별로 모아 보기</button>
      )}
      {list.length === 0 ? (
        <div className="empty">
          <p className="quiet">이 달에는 아직 기록이 없습니다. 달력에서 날짜를 누르고 Ctrl + V로 글을 저장하세요.</p>
        </div>
      ) : (
        <ul
          className={picking ? 'scroll lines picking' : 'scroll lines'}
          onKeyDown={(e) => {
            if (!picking || e.key !== 'Delete' || chosen.length === 0) return;
            e.preventDefault();
            e.stopPropagation();
            archivePicked();
          }}
        >
          {list.map((n, i) => {
            const first = i === 0 || list[i - 1].date !== n.date;
            const d = fromKey(n.date);
            const date = <span className={`line-date ${n.date === today ? 'now' : ''}`}>{first ? `${d.getDate()}일 ${WEEKDAYS[d.getDay()]}` : ''}</span>;
            const dept = n.dept && !shown && <span className="line-dept">{n.dept}</span>;
            return (
              <li key={n.id} className={picking && picked.has(n.id) ? 'picked' : undefined}>
                {picking ? (
                  <label className="pick-row" title={n.summary}>
                    <input type="checkbox" checked={picked.has(n.id)} onChange={() => {}} onClick={(e) => toggle(i, e.shiftKey)} />
                    {date}
                    <span className="one-line">{n.summary}</span>
                    {dept}
                  </label>
                ) : (
                  <>
                    <button type="button" title={n.summary} data-kind="note" data-id={n.id} {...dragSource({ kind: 'note', id: n.id, date: n.date })} onClick={() => onSelect(n.date, n.id)}>
                      {date}
                      <span className="one-line">{n.summary}</span>
                      {dept}
                    </button>
                    <button type="button" className="line-x" aria-label={`${n.summary} 보관함으로 치우기`} title="보관함으로 치우기 (Delete) · 되돌리기 할 수 있습니다" onClick={() => onArchive([n.id])}>×</button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <footer className="side-foot">
        {picking ? (
          <div className="pick-foot">
            <button type="button" className="primary" disabled={chosen.length === 0} onClick={archivePicked}>
              {chosen.length > 0 ? `고른 글 ${chosen.length}개 치우기` : '치울 글을 고르세요'}
            </button>
            <div className="two">
              <button type="button" onClick={() => setPicked(chosen.length === list.length ? new Set() : new Set(list.map((n) => n.id)))}>{chosen.length === list.length ? '모두 풀기' : `보이는 ${list.length}개 모두 고르기`}</button>
              <button type="button" onClick={stopPicking}>취소</button>
            </div>
            <SlideMaker hasKey={hasAiKey} disabled={chosen.length === 0} label={chosen.length ? `고른 글 ${chosen.length}개로 발표 자료` : '발표 자료로 만들 글을 고르세요'} onMake={(ai) => onMakeSlides({ ids: [...chosen].reverse().map((n) => n.id), ai })} />
            <p className="quiet">Shift를 누른 채 고르면 사이의 글이 모두 골라집니다. 치운 글은 보관함에서 되돌릴 수 있습니다.</p>
          </div>
        ) : (
          <button type="button" className="link muted" title="보관함으로 치운 글을 보고 되돌리기" onClick={onOpenArchive}>보관함 보기</button>
        )}
      </footer>
    </div>
  );
}
