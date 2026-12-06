import { upcoming, ddayLabel, dayLabel } from './dates.mjs';
import { dragSource } from './drag.mjs';

// events는 반복을 펼친 것. 여러 날 일정은 끝나는 날을 함께, 이미 시작했으면 '진행 중'
export default function Upcoming({ events, today, nowTime, height, onSelect, onDone }) {
  const list = upcoming(events, today, nowTime);
  return (
    <section className="upcoming panel" aria-label="임박 일정" style={height ? { height, maxHeight: '60%' } : undefined}>
      <h2>임박 일정 <small>30일 안</small></h2>
      {list.length === 0 ? (
        <p className="quiet">30일 안에 잡힌 일정이 없습니다. 달력에서 날짜를 눌러 일정을 추가하세요.</p>
      ) : (
        <ul>
          {list.map((e) => (
            <li key={`${e.id}|${e.date}`} className={e.todo ? 'todo' : undefined}>
              <button type="button" {...dragSource({ kind: 'event', id: e.id, date: e.date })} onClick={() => onSelect(e.ongoing ? today : e.date, e.id)}>
                <span className={`dday ${e.ongoing ? 'now' : e.days < 0 ? 'late' : e.days === 0 ? 'now' : e.days <= 3 ? 'soon' : ''}`}>{e.ongoing ? '진행 중' : ddayLabel(e.days)}</span>
                <span className="what">{e.todo ? '☐ ' : ''}{e.series ? '↻ ' : ''}{e.title}</span>
                <span className="when">{dayLabel(e.date)}{e.until ? ` ~ ${dayLabel(e.until)}` : ''}{e.time ? ` ${e.time}` : ''}</span>
              </button>
              {e.todo && <button type="button" className="small done-btn" title="끝냄으로 표시" aria-label={`${e.title} 끝냄`} onClick={() => onDone(e, true)}>✓</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
