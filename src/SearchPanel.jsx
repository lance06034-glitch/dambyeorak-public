import { useCallback, useEffect, useRef, useState } from 'react';
import Marked from './Marked.jsx';
import { fullDayLabel } from './dates.mjs';

const board = window.board;

function Row({ id, date, time, text, snippet, patterns, onClick }) {
  return (
    <li>
      <button type="button" className="found" data-found={id} onClick={onClick}>
        <span className="line-date">{fullDayLabel(date)}{time ? ` ${time}` : ''}</span>
        <span className="found-title"><Marked text={text} patterns={patterns} /></span>
        {snippet && snippet !== text && <span className="found-text"><Marked text={snippet} patterns={patterns} /></span>}
      </button>
    </li>
  );
}

// 찾기: 모든 글과 일정, 보관한 글에서 찾는다.
// lastId: 방금 보고 돌아온 결과. 그 줄에서 이어서 볼 수 있게 한다.
export default function SearchPanel({ call, query, setQuery, lastId, onOpenNote, onOpenEvent, onOpenOld, onOpenArchive, onClose }) {
  const [result, setResult] = useState(null); // { query, patterns, notes, events, archived, more }
  const input = useRef(null);
  const list = useRef(null);
  const turn = useRef(0);
  const back = useRef(lastId);

  const run = useCallback(async (text) => {
    const mine = ++turn.current;
    if (!text.trim()) {
      setResult(null);
      return;
    }
    const res = await call('search', text);
    if (res && mine === turn.current) setResult({ query: text, ...res.value });
  }, [call]);

  // 처음에는 바로, 글자를 칠 때는 조금 기다렸다가 찾는다.
  const first = useRef(true);
  useEffect(() => {
    const timer = setTimeout(() => run(query), first.current ? 0 : 200);
    first.current = false;
    return () => clearTimeout(timer);
  }, [query, run]);
  useEffect(() => board.onChanged(() => run(query)), [query, run]);

  useEffect(() => {
    if (back.current) return;
    input.current.focus();
    input.current.select();
  }, []);
  useEffect(() => {
    if (!result || !back.current) return;
    const row = list.current.querySelector(`[data-found="${CSS.escape(back.current)}"]`);
    back.current = null;
    if (row) {
      row.scrollIntoView({ block: 'center' });
      row.focus({ preventScroll: true });
    } else input.current.focus();
  }, [result]);

  const count = result ? result.notes.length + result.events.length + result.archived.length : 0;

  // 위아래 방향키로 찾을 말과 결과 사이를 움직이고, 찾을 말에서 Enter를 누르면 첫 결과를 연다.
  function onKeyDown(e) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key === 'Enter' && e.target === input.current) {
      if (result?.query === query) list.current.querySelector('[data-found]')?.click();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const stops = [input.current, ...list.current.querySelectorAll('[data-found]')];
    const at = stops.indexOf(document.activeElement);
    const next = stops[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (at < 0 || !next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
  }

  return (
    <div className="side-body" onKeyDown={onKeyDown}>
      <header className="side-head">
        <h2>찾기</h2>
        <button type="button" title="닫기 (Esc)" onClick={onClose}>닫기</button>
      </header>
      <input
        ref={input}
        type="search"
        data-search=""
        aria-label="글과 일정에서 찾을 말"
        placeholder="찾을 말 (예: 학부모 총회)"
        maxLength={200}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {result && <p className="rule-line" role="status">{count === 0 ? '찾은 것이 없습니다.' : `${count}건${result.more ? ' 넘게 찾아 최근 것부터 일부만 보여 줍니다.' : ''}`}</p>}
      <div className="scroll founds" ref={list}>
        {result?.events.length > 0 && (
          <section>
            <h3>일정 <span className="quiet">{result.events.length}</span></h3>
            <ul>{result.events.map((e) => <Row key={e.id} id={e.id} date={e.date} time={e.time} text={e.title} patterns={result.patterns} onClick={() => onOpenEvent(e)} />)}</ul>
          </section>
        )}
        {result?.notes.length > 0 && (
          <section>
            <h3>글 <span className="quiet">{result.notes.length}</span></h3>
            <ul>{result.notes.map((n) => <Row key={n.id} id={n.id} date={n.date} text={n.summary} snippet={n.snippet} patterns={result.patterns} onClick={() => onOpenNote(n.id, result.patterns)} />)}</ul>
          </section>
        )}
        {result?.archived.length > 0 && (
          <section>
            <h3>보관함 <span className="quiet">{result.archived.length}</span></h3>
            <ul>{result.archived.map((n) => <Row key={n.archived} id={n.archived} date={n.date} text={n.summary} snippet={n.snippet} patterns={result.patterns} onClick={() => onOpenOld(n.archived, result.patterns)} />)}</ul>
          </section>
        )}
        {!query.trim() && (
          <div className="empty">
            <p className="quiet">모든 글과 일정, 보관한 글에서 찾습니다. 여러 낱말을 적으면 모두 들어 있는 것만 나옵니다.</p>
          </div>
        )}
      </div>
      <footer className="side-foot">
        <button type="button" onClick={onOpenArchive}>보관함 보기</button>
      </footer>
    </div>
  );
}
