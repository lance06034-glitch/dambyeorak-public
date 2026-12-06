import { useEffect, useRef, useState } from 'react';
import { compareEvents, dayLabel } from './dates.mjs';
import { dragSource, droppedText, leaving, outsideText } from './drag.mjs';
import EventForm from './EventForm.jsx';
import { SenderChooser } from './NoteExtras.jsx';
import { remindNote } from './remind.mjs';
import { appKey } from './keys.mjs';
import { expandEvents, covers, repeatNote, spanNote } from './recur.mjs';
import { holidaysOf } from './holidays.mjs';

const isField = (el) => Boolean(el?.closest?.('input, textarea, select, [contenteditable="true"]'));

export default function DayPanel({ date, focusId, mode, setMode, draft, setDraft, notes, events, reminders, today, onDone, onClose, onOpenNote, onSaveText, onDropText, senders, onSetSender, onForgetSender, onArchiveNote, onPasteClipboard, onAddEvent, onUpdateEvent, onRemoveEvent, onSkipDay, extEvents = [] }) {
  const list = useRef(null);
  const [over, setOver] = useState(false); // 다른 프로그램의 글을 끌고 와 올려 둠
  const [asking, setAsking] = useState(null); // 보낸 사람을 고르는 글. 없으면 방금 저장한(가리킨) 글
  const askId = asking ?? focusId;

  // 다른 프로그램의 글을 이 창에 놓으면 이 날짜의 기록으로 저장한다. 글 쓰는 칸에 놓으면 그 칸에 들어간다.
  const textDrop = {
    onDragOver: (e) => {
      if (!outsideText(e) || isField(e.target)) { setOver(false); return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setOver(true);
    },
    onDragLeave: (e) => { if (leaving(e)) setOver(false); },
    onDrop: (e) => {
      setOver(false);
      if (!outsideText(e) || isField(e.target)) return;
      e.preventDefault();
      onDropText(date, droppedText(e.dataTransfer));
    },
  };
  // 반복 일정은 이 날 것만 펼치고, 여러 날 일정은 이 날이 기간 안이면 보인다.
  const dayEvents = expandEvents(events, date, date).filter((e) => covers(e, date)).sort(compareEvents);
  const holiday = holidaysOf(Number(date.slice(0, 4))).get(date);
  const dayNotes = notes.filter((n) => n.date === date);
  const dayExt = extEvents.filter((e) => e.date === date);

  useEffect(() => {
    if (!focusId) return;
    list.current?.querySelector(`[data-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [focusId, date]);

  async function saveDraft(e) {
    e.preventDefault();
    if (!draft.trim()) return;
    if (await onSaveText(date, draft)) {
      setDraft('');
      setMode(null);
    }
  }

  return (
    <div className={over ? 'side-body text-over' : 'side-body'} {...textDrop}>
      <header className="side-head">
        <h2>{dayLabel(date)}{holiday && <span className="holiday-name"> {holiday.join('·')}</span>}</h2>
        <button type="button" onClick={onClose} title="닫기 (Esc)">닫기</button>
      </header>

      <div className="scroll" ref={list}>
        {mode === 'event' && (
          <EventForm
            date={date}
            reminders={reminders}
            onCancel={() => setMode(null)}
            onSubmit={async (event) => {
              const ok = await onAddEvent(event);
              if (ok) setMode(null);
              return ok;
            }}
          />
        )}

        {mode === 'write' && (
          <form className="card form" onSubmit={saveDraft}>
            <label>
              글 쓰기
              <textarea autoFocus rows={8} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="회의 메모, 공지, 카톡 내용 등을 적으세요" />
            </label>
            <div className="actions">
              <button type="submit" className="primary" title={`저장 (${appKey('save')})`}>기록 저장</button>
              <button type="button" onClick={() => setMode(null)}>닫기</button>
            </div>
          </form>
        )}

        {dayEvents.map((e) => (mode?.edit === e.id ? (
          <EventForm
            key={`${e.id}|${e.date}`}
            event={e}
            reminders={reminders}
            onCancel={() => setMode(null)}
            onSubmit={async (value) => {
              const ok = await onUpdateEvent(e.id, value);
              if (ok) setMode(null);
              return ok;
            }}
          />
        ) : (
          <article key={`${e.id}|${e.date}`} data-id={e.id} data-kind="event" className={`card row ${focusId === e.id ? 'focus' : ''} ${e.doneAt ? 'done' : ''}`}>
            <h3 title={`${e.title}\n끌어서 달력의 다른 날짜로 옮길 수 있습니다`} {...dragSource({ kind: 'event', id: e.id, date })}>{e.todo && (e.doneAt ? '☑ ' : '☐ ')}{e.series && '↻ '}{e.time && <b className="time">{e.time}</b>} {e.title}</h3>
            <div className="actions">
              <span className={e.todo ? 'chip todo' : 'chip event'}>{e.todo ? '할 일' : '일정'}</span>
              {e.todo && !e.doneAt && e.date < today && <span className="chip late">기한 지남</span>}
              {e.todo && <button type="button" className={e.doneAt ? 'link muted' : 'link'} onClick={() => onDone(e, !e.doneAt)}>{e.doneAt ? '다시 할 일로' : '끝냄 ✓'}</button>}
              {(repeatNote(e) || spanNote(e)) && <span className="quiet">{[spanNote(e), repeatNote(e)].filter(Boolean).join(' · ')}</span>}
              {remindNote(e) && <span className="quiet">{remindNote(e)}</span>}
              {e.noteId && <button type="button" className="link" onClick={() => onOpenNote(e.noteId)}>원문 보기</button>}
              <button type="button" className="link" title="제목·날짜·시간·알림 고치기" onClick={() => setMode({ edit: e.id })}>고치기</button>
              {e.series ? (
                <>
                  <button type="button" className="link muted" title="반복은 그대로 두고 이 날만 뺍니다" onClick={() => onSkipDay(e, e.date)}>이 날만 지우기</button>
                  <button type="button" className="link muted" onClick={() => onRemoveEvent(e.id)}>반복 전체 지우기</button>
                </>
              ) : <button type="button" className="link muted" onClick={() => onRemoveEvent(e.id)}>일정 지우기</button>}
            </div>
          </article>
        )))}

        {dayExt.map((e) => (
          <article key={e.id} className="card row ext-event" style={{ '--cal': e.color }}>
            <h3>{e.time ? <b className="time">{e.time}{e.endTime ? `~${e.endTime}` : ''}</b> : <span className="quiet">하루 종일 </span>} {e.title}</h3>
            <p className="meta">{e.location ? `${e.location} · ` : ''}{e.calendar}에서 읽어 옴 · 고치려면 그 캘린더에서 고치세요</p>
          </article>
        ))}

        {dayNotes.map((n) => (
          <article key={n.id} data-id={n.id} data-kind="note" className={`card row ${focusId === n.id ? 'focus' : ''}`}>
            <h3 className="one-line" title={`${n.summary}\n끌어서 달력의 다른 날짜로 옮길 수 있습니다`} {...dragSource({ kind: 'note', id: n.id, date })}>{n.summary}</h3>
            {n.points.length > 0 && <ul className="points">{n.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
            <div className="actions">
              <span className="chip note">{n.points.length > 0 ? 'AI 요약' : '한 줄 요약'}</span>
              {n.sender && <span className="chip who" title="보낸 사람">{n.sender}</span>}
              {n.dept && <span className="chip dept" title={n.sender ?? ''}>{n.dept}</span>}
              {!n.sender && !n.senderSet && n.id !== askId && <button type="button" className="link" onClick={() => setAsking(n.id)}>보낸 사람 고르기</button>}
              {n.found > 0 && <button type="button" className="link" title="쪽지에서 찾은 날짜를 일정이나 할 일로 넣기" onClick={() => onOpenNote(n.id)}>찾은 날짜 {n.found}</button>}
              <button type="button" className="link" title={`원문 보기 (${appKey('original')})`} onClick={() => onOpenNote(n.id)}>원문 보기</button>
              <button type="button" className="link muted end" title="보관함으로 치우기 (Delete) · 되돌리기 할 수 있습니다" onClick={() => onArchiveNote(n.id)}>치우기</button>
            </div>
            {!n.sender && !n.senderSet && n.id === askId && (
              <div className="sender-ask">
                <p className="meta">보낸 사람을 고르면 다음부터 그 이름은 자동으로 찾습니다.</p>
                <SenderChooser
                  recent={senders?.recent}
                  people={senders?.people}
                  auto
                  autoFocus={asking === n.id}
                  onForget={onForgetSender}
                  onPick={(value) => { setAsking(null); onSetSender(n.id, value); }}
                />
              </div>
            )}
          </article>
        ))}

        {dayEvents.length === 0 && dayNotes.length === 0 && dayExt.length === 0 && mode === null && (
          <p className="quiet">이 날짜에는 아직 기록이 없습니다. 글을 복사한 뒤 Ctrl + V를 누르면 바로 저장됩니다.</p>
        )}
      </div>

      <footer className="side-foot">
        <button type="button" className="paste" onClick={() => onPasteClipboard(date)}>
          복사한 글 저장 <kbd>Ctrl + V</kbd>
        </button>
        <div className="two">
          <button type="button" onClick={() => setMode('write')}>글 쓰기 <kbd>{appKey('write')}</kbd></button>
          <button type="button" onClick={() => setMode('event')}>일정 추가 <kbd>{appKey('event')}</kbd></button>
        </div>
      </footer>
    </div>
  );
}
