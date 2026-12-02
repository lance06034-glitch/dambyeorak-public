import { useLayoutEffect, useRef, useState } from 'react';
import { monthGrid, WEEKDAYS, dayLabel, compareEvents } from './dates.mjs';
import { dragged, dragSource, droppedText, leaving, outsideText } from './drag.mjs';
import { appKey } from './keys.mjs';

const dayTone = (weekday) => (weekday === 0 ? ' sun' : weekday === 6 ? ' sat' : '');

// 한 칸에 몇 줄까지 들어가는지 (날짜 숫자 줄과 여백을 뺀 높이 / 한 줄 높이)
const HEAD = 34;
const LINE = 23;
const GAP = 4;

function useLinesPerCell(weeks) {
  const ref = useRef(null);
  const [lines, setLines] = useState(4);
  useLayoutEffect(() => {
    const el = ref.current;
    const measure = () => {
      const row = (el.clientHeight - GAP * (weeks - 1)) / weeks;
      setLines(Math.max(0, Math.floor((row - HEAD) / LINE)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [weeks]);
  return [ref, lines];
}

export default function Calendar({ view, today, selected, notes, events, extEvents = [], onSelect, onMove, onToday, onMoveItem, onDropText }) {
  const [over, setOver] = useState(null); // 끌고 온 것을 올려 둔 날짜
  const since = useRef(0);
  const cells = monthGrid(view);
  const weeks = cells.length / 7;
  const [ref, lines] = useLinesPerCell(weeks);

  // 끌고 온 채로 ‹ › 위에 잠시 있으면 달을 넘긴다.
  const flip = (by) => ({
    onDragEnter: () => { since.current = Date.now(); },
    onDragOver: (e) => {
      if (!(dragged(e, 'event', 'note') || outsideText(e)) || Date.now() - since.current < 700) return;
      since.current = Date.now();
      onMove(by);
    },
  });

  // 앱 안의 일정·글은 그 날짜로 옮기고, 다른 프로그램에서 끌고 온 글은 그 날짜의 기록으로 저장한다.
  const drop = (date) => ({
    onDragOver: (e) => {
      if (outsideText(e)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(date);
        return;
      }
      const item = dragged(e, 'event', 'note');
      if (!item || item.date === date) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOver(date);
    },
    onDragLeave: (e) => { if (leaving(e)) setOver((o) => (o === date ? null : o)); },
    onDrop: (e) => {
      setOver(null);
      if (outsideText(e)) {
        e.preventDefault();
        onDropText(date, droppedText(e.dataTransfer));
        return;
      }
      const item = dragged(e, 'event', 'note');
      if (!item || item.date === date) return;
      e.preventDefault();
      onMoveItem(item, date);
    },
  });

  return (
    <section className="calendar panel" aria-label="달력">
      <header className="calendar-head">
        <h1>{view.year}년 {view.month}월</h1>
        <div className="group">
          <button type="button" {...flip(-1)} onClick={() => onMove(-1)} aria-label="이전 달" title="이전 달 (Page Up)">‹</button>
          <button type="button" onClick={onToday} title={`오늘로 가기 (${appKey('today')})`}>오늘</button>
          <button type="button" {...flip(1)} onClick={() => onMove(1)} aria-label="다음 달" title="다음 달 (Page Down)">›</button>
        </div>
        <div className="legend">
          <span className="chip event">일정</span>
          <span className="chip note">한 줄 요약</span>
          {extEvents.length > 0 && <span className="chip ext" style={{ '--cal': extEvents[0].color }}>다른 캘린더</span>}
        </div>
      </header>
      <div className="weekdays" aria-hidden="true">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={dayTone(i)}>{w}</span>
        ))}
      </div>
      <div className="cells" ref={ref} style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}>
        {cells.map((cell) => {
          const items = [
            ...events.filter((e) => e.date === cell.key).sort(compareEvents).map((e) => ({ id: e.id, kind: 'event', time: e.time, text: e.title, todo: e.todo, done: Boolean(e.doneAt), from: String(e.source ?? '').startsWith('당번') ? 'duty' : e.source ? 'school' : '' })),
            ...notes.filter((n) => n.date === cell.key).map((n) => ({ id: n.id, kind: 'note', text: n.summary })),
            // 구글 캘린더 등에서 읽어 온 일정은 끌거나 고칠 수 없고, 보기만 한다.
            ...extEvents.filter((e) => e.date === cell.key).map((e) => ({ id: e.id, kind: 'ext', time: e.time, text: e.title, color: e.color, calendar: e.calendar })),
          ];
          const shown = items.length > lines ? items.slice(0, Math.max(lines - 1, 0)) : items;
          const hidden = items.length - shown.length;
          const classes = ['cell', dayTone(cell.weekday), cell.inMonth ? '' : 'out', cell.key === today ? 'today' : '', cell.key === selected ? 'selected' : '', cell.key === over ? 'over' : ''];
          return (
            <div key={cell.key} title={lines === 0 && items.length ? items.map((i) => i.text).join('\n') : undefined} className={classes.filter(Boolean).join(' ')} data-date={cell.key} {...drop(cell.key)} onClick={() => onSelect(cell.key, null)}>
              <button type="button" className="day" aria-label={`${dayLabel(cell.key)}, ${items.length}건`} aria-current={cell.key === today ? 'date' : undefined}>
                {cell.day}
              </button>
              {shown.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`chip ${item.kind}${item.todo ? ' todo' : ''}${item.done ? ' done' : ''}${item.from ? ` ${item.from}` : ''}`}
                  {...(item.kind === 'ext'
                    ? { style: { '--cal': item.color } }
                    : { 'data-kind': item.kind, 'data-id': item.id, ...dragSource({ kind: item.kind, id: item.id, date: cell.key }) })}
                  title={`${item.time ? `${item.time} ` : ''}${item.text}${item.calendar ? ` · ${item.calendar}` : ''}`}
                  onClick={(ev) => { ev.stopPropagation(); onSelect(cell.key, item.kind === 'ext' ? null : item.id); }}
                >
                  {item.todo && (item.done ? '☑ ' : '☐ ')}{item.time && <b>{item.time}</b>} {item.text}
                </button>
              ))}
              {hidden > 0 && <span className={lines === 0 ? 'more inline' : 'more'}>{shown.length === 0 ? `${hidden}건` : `+${hidden}건 더`}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
