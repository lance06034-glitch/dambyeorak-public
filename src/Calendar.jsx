import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { monthGrid, WEEKDAYS, dayLabel, compareEvents } from './dates.mjs';
import { expandEvents, covers } from './recur.mjs';
import { holidaysOf } from './holidays.mjs';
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

export default function Calendar({ view, today, selected, notes, events, extEvents = [], onSelect, onMove, onToday, onMoveItem, onDropText, onExport }) {
  const [over, setOver] = useState(null); // 끌고 온 것을 올려 둔 날짜
  const [exportOpen, setExportOpen] = useState(false); // 인쇄·내보내기 고르기
  const since = useRef(0);
  const cells = monthGrid(view);
  const weeks = cells.length / 7;
  const [ref, lines] = useLinesPerCell(weeks);
  const first = cells[0].key;
  const last = cells[cells.length - 1].key;
  // 이 달 화면에 보이는 날짜만큼 반복·여러 날 일정을 펼친다.
  const shown = useMemo(() => expandEvents(events, first, last), [events, first, last]);
  // 공휴일(설·추석 같은 음력 공휴일과 대체공휴일 포함)
  const off = useMemo(() => {
    const map = new Map();
    for (let y = Number(first.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) for (const [k, v] of holidaysOf(y)) map.set(k, v);
    return map;
  }, [first, last]);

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
        {onExport && (
          <div className="export-wrap">
            <button type="button" aria-expanded={exportOpen} title="이 달 달력을 인쇄용 PDF나 엑셀로 만듭니다" onClick={() => setExportOpen((o) => !o)}>인쇄·내보내기</button>
            {exportOpen && (
              <div className="export-menu card" role="menu" onMouseLeave={() => setExportOpen(false)}>
                <button type="button" role="menuitem" onClick={() => { setExportOpen(false); onExport('pdf'); }}>인쇄용 PDF <span className="quiet">A4 가로 한 장</span></button>
                <button type="button" role="menuitem" onClick={() => { setExportOpen(false); onExport('xlsx'); }}>엑셀 <span className="quiet">달력 + 일정 목록</span></button>
              </div>
            )}
          </div>
        )}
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
          // 여러 날 일정은 칸마다 이어지는 막대로(시작 날·주의 첫 칸에만 제목), 먼저 시작한 것이 위에 오게 맨 앞에 둔다.
          const here = shown.filter((e) => covers(e, cell.key));
          const spans = here.filter((e) => e.until).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
          const singles = here.filter((e) => !e.until).sort(compareEvents);
          const names = off.get(cell.key);
          const items = [
            ...[...spans, ...singles].map((e) => {
              const part = !e.until ? '' : cell.key === e.date ? 'start' : cell.key === e.until ? 'end' : 'mid';
              const head = !part || part === 'start' || cell.weekday === 0;
              return { id: e.id, key: `${e.id}|${e.date}`, kind: 'event', time: part && part !== 'start' ? null : e.time, text: head ? e.title : '', full: e.title, todo: e.todo, done: Boolean(e.doneAt), from: String(e.source ?? '').startsWith('당번') ? 'duty' : e.source ? 'school' : '', part, series: e.series };
            }),
            ...notes.filter((n) => n.date === cell.key).map((n) => ({ id: n.id, kind: 'note', text: n.summary })),
            // 구글 캘린더 등에서 읽어 온 일정은 끌거나 고칠 수 없고, 보기만 한다.
            ...extEvents.filter((e) => e.date === cell.key).map((e) => ({ id: e.id, kind: 'ext', time: e.time, text: e.title, color: e.color, calendar: e.calendar })),
          ];
          const visible = items.length > lines ? items.slice(0, Math.max(lines - 1, 0)) : items;
          const hidden = items.length - visible.length;
          const classes = ['cell', dayTone(cell.weekday), names ? 'holiday' : '', cell.inMonth ? '' : 'out', cell.key === today ? 'today' : '', cell.key === selected ? 'selected' : '', cell.key === over ? 'over' : ''];
          return (
            <div key={cell.key} title={lines === 0 && items.length ? items.map((i) => i.full ?? i.text).join('\n') : undefined} className={classes.filter(Boolean).join(' ')} data-date={cell.key} {...drop(cell.key)} onClick={() => onSelect(cell.key, null)}>
              <div className="day-row">
                <button type="button" className="day" aria-label={`${dayLabel(cell.key)}${names ? ` ${names.join('·')}` : ''}, ${items.length}건`} aria-current={cell.key === today ? 'date' : undefined}>
                  {cell.day}
                </button>
                {names && <span className="holiday-name" title={names.join('·')}>{names.join('·')}</span>}
              </div>
              {visible.map((item) => (
                <button
                  type="button"
                  key={item.key ?? item.id}
                  className={`chip ${item.kind}${item.todo ? ' todo' : ''}${item.done ? ' done' : ''}${item.from ? ` ${item.from}` : ''}${item.part ? ` span span-${item.part}` : ''}${item.series ? ' series' : ''}`}
                  {...(item.kind === 'ext'
                    ? { style: { '--cal': item.color } }
                    : { 'data-kind': item.kind, 'data-id': item.id, ...dragSource({ kind: item.kind, id: item.id, date: cell.key }) })}
                  title={`${item.time ? `${item.time} ` : ''}${item.full ?? item.text}${item.calendar ? ` · ${item.calendar}` : ''}${item.series ? ' · 반복 일정' : ''}`}
                  onClick={(ev) => { ev.stopPropagation(); onSelect(cell.key, item.kind === 'ext' ? null : item.id); }}
                >
                  {item.todo && (item.done ? '☑ ' : '☐ ')}{item.series && item.text && '↻'}{item.time && <b>{item.time}</b>} {item.text || ' '}
                </button>
              ))}
              {hidden > 0 && <span className={lines === 0 ? 'more inline' : 'more'}>{visible.length === 0 ? `${hidden}건` : `+${hidden}건 더`}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
