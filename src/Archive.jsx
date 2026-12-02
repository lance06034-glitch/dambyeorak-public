import { useCallback, useEffect, useRef, useState } from 'react';
import Marked from './Marked.jsx';
import { fullDayLabel, toKey } from './dates.mjs';

const board = window.board;
const when = (iso) => fullDayLabel(toKey(new Date(iso)));

// 보관함: 치워 둔 글을 보고 되돌린다.
export default function Archive({ call, onOpen, onRestore, onClose }) {
  const [content, setContent] = useState(null); // { list, more }
  const [query, setQuery] = useState('');

  const reload = useCallback(async () => {
    const res = await call('listArchived');
    if (res) setContent(res.value);
  }, [call]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => board.onChanged(reload), [reload]);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (content?.list ?? []).filter((n) => words.every((w) => `${n.date} ${fullDayLabel(n.date)} ${n.title} ${n.summary}`.toLowerCase().includes(w)));

  return (
    <div className="side-body">
      <header className="side-head">
        <h2>보관함</h2>
        <button type="button" title="닫기 (Esc)" onClick={onClose}>닫기</button>
      </header>
      {content?.list.length > 0 && <input type="search" aria-label="보관한 글의 제목이나 날짜로 찾기" placeholder="제목이나 날짜로 찾기" value={query} onChange={(e) => setQuery(e.target.value)} />}
      <div className="scroll founds">
        <ul>
          {shown.map((n) => (
            <li key={n.archived} className="old">
              <button type="button" className="found" title={`${when(n.archivedAt)}에 치움`} onClick={() => onOpen(n.archived)}>
                <span className="line-date">{fullDayLabel(n.date)} 글</span>
                <span className="found-title">{n.summary}</span>
              </button>
              <button type="button" className="small" aria-label={`${n.summary} 되돌리기`} onClick={() => onRestore(n)}>되돌리기</button>
            </li>
          ))}
        </ul>
        {content && shown.length === 0 && (
          <div className="empty">
            <p className="quiet">{words.length > 0 ? '찾는 글이 없습니다.' : '보관함이 비어 있습니다. 글을 열고 ‘보관함으로 치우기’를 누르면 여기에 모입니다.'}</p>
          </div>
        )}
        {content?.more && <p className="quiet">글이 많아 일부만 보입니다. 나머지는 ‘찾기’로 찾을 수 있습니다.</p>}
      </div>
    </div>
  );
}

// 보관한 글 하나. 고칠 수 없고, 되돌리면 다시 달력에 나온다.
export function OldNote({ note, patterns, backLabel, onBack, onCopy, onRestore }) {
  const body = useRef(null);
  useEffect(() => { body.current.querySelector('mark')?.scrollIntoView({ block: 'center' }); }, []);

  return (
    <div className="side-body">
      <header className="side-head">
        <button type="button" className="link" title="뒤로 (Esc)" onClick={onBack}>‹ {backLabel}</button>
      </header>
      <div className="scroll">
        <h2 className="note-title">{note.summary}</h2>
        <p className="meta">{fullDayLabel(note.date)} 글 · {when(note.archivedAt)}에 보관함으로 치움</p>
        {note.points.length > 0 && <ul className="points">{note.points.map((p, i) => <li key={i}>{p}</li>)}</ul>}
        <div className="original card" ref={body}><Marked text={note.text} patterns={patterns} /></div>
      </div>
      <footer className="side-foot">
        <button type="button" className="primary" onClick={() => onRestore(note)}>달력으로 되돌리기</button>
        <button type="button" onClick={() => onCopy(note.text)}>복사</button>
      </footer>
    </div>
  );
}
