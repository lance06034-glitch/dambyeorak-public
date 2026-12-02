import { useEffect, useState } from 'react';
import { dayLabel } from './dates.mjs';
import { findDates } from './extract.mjs';
import { suggestNames, typedName } from './names.mjs';

// 쪽지에서 찾은 날짜 가운데 아직 넣지도, 무시하지도 않은 것
export function openFound(note, events) {
  const added = events.filter((e) => e.noteId === note.id);
  return findDates(note.text, note.date).filter((f) => !note.dismissed?.includes(f.key) && !added.some((e) => e.date === f.date && (!f.time || e.time === f.time)));
}

const whenText = (f) => `${dayLabel(f.date)}${f.time ? ` ${f.time}` : ''}${f.kind === 'deadline' ? '까지' : ''}`;

export function FoundDates({ list, onAdd, onEdit, onDismiss }) {
  if (list.length === 0) return null;
  return (
    <section className="found-dates card" aria-label="쪽지에서 찾은 날짜">
      <h3>쪽지에서 찾은 날짜 <span className="quiet">{list.length}</span></h3>
      <ul>
        {list.map((f) => (
          <li key={f.key}>
            <div className="found-what">
              <b>{whenText(f)}</b>
              <span>{f.title}{f.place ? ` · ${f.place}` : ''}</span>
            </div>
            <div className="found-do">
              <button type="button" className="small primary" title={f.line} onClick={() => onAdd(f, f.kind === 'deadline')}>{f.kind === 'deadline' ? '할 일로 넣기' : '일정으로 넣기'}</button>
              <button type="button" className="small" onClick={() => onEdit(f)}>고쳐서 넣기</button>
              <button type="button" className="small" aria-label={`${whenText(f)} 넣지 않기`} title="넣지 않기" onClick={() => onDismiss(f)}>×</button>
            </div>
          </li>
        ))}
      </ul>
      <p className="quiet">글에서 날짜를 찾아 본 것입니다. 맞는지 보고 넣어 주세요.</p>
    </section>
  );
}

// 보낸 사람 고르기: 최근에 고른 사람 단추, 이름 치기(초성도 됨), 자동으로, 모름.
// onPick(이름 | null(자동으로) | ''(모름))
export function SenderChooser({ recent = [], people = [], current = null, auto = false, onPick, onForget, autoFocus = false }) {
  const [q, setQ] = useState('');
  const chips = recent.filter((p) => p.name !== current).slice(0, 5);
  const list = q.trim() ? suggestNames(q, recent, people) : [];
  const typed = typedName(q);
  const pick = (value) => { setQ(''); onPick(value); };
  return (
    <div className="sender-choose">
      {chips.length > 0 && (
        <div className="sender-chips" aria-label="최근에 고른 사람">
          {chips.map((p) => (
            <span key={p.name} className="sender-chip">
              <button type="button" className="small" title={p.dept ? `${p.name} · ${p.dept}` : p.name} onClick={() => pick(p.name)}>{p.name}</button>
              {onForget && <button type="button" className="small x" aria-label={`${p.name} 최근 목록에서 빼기`} title="최근 목록에서 빼기" onClick={() => onForget(p.name)}>×</button>}
            </span>
          ))}
        </div>
      )}
      <div className="sender-find">
        <input
          value={q}
          autoFocus={autoFocus}
          maxLength={30}
          aria-label="보낸 사람 이름"
          placeholder="이름 치기 (초성도 됩니다: ㅎㄱㄷ)"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const name = list[0]?.name ?? typed;
              if (name) pick(name);
            } else if (e.key === 'Escape' && q) {
              e.stopPropagation();
              setQ('');
            }
          }}
        />
        {list.length > 0 && (
          <ul className="sender-list">
            {list.map((p, i) => (
              <li key={p.name}>
                <button type="button" className={i === 0 ? 'first' : ''} onClick={() => pick(p.name)}>{p.name}{p.dept && <span className="quiet"> · {p.dept}</span>}</button>
              </li>
            ))}
          </ul>
        )}
        {q.trim() && list.length === 0 && (typed ? <p className="quiet">Enter를 누르면 ‘{typed}’ 이름으로 정합니다.</p> : <p className="quiet">맞는 이름이 없습니다.</p>)}
      </div>
      <div className="sender-more">
        {!auto && <button type="button" className="link" onClick={() => pick(null)}>자동으로 찾기</button>}
        {(current || auto) && <button type="button" className="link" onClick={() => pick('')}>보낸 사람 없음</button>}
      </div>
    </div>
  );
}

// 쪽지 화면의 보낸 사람과 부서
export function Sender({ note, onChange, onForget, onOpenDepts }) {
  const [editing, setEditing] = useState(false);
  const who = note.sender;
  return (
    <div className="sender-box">
      <div className="sender">
        <span>보낸 사람</span>
        {who ? <b>{who}</b> : <span className="quiet">{note.senderAuto ? '못 찾음' : '없음'}</span>}
        {who && note.senderAuto && <span className="quiet">(자동)</span>}
        {note.dept && <span className="chip dept">{note.dept}</span>}
        {who && !note.dept && <button type="button" className="link" title={note.term ? `${note.term} 부서 명단` : '부서 명단'} onClick={onOpenDepts}>{note.term ? '부서 명단에 없음' : '부서 명단 적기'}</button>}
        <button type="button" className="small" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>{editing ? '닫기' : who ? '바꾸기' : '고르기'}</button>
      </div>
      {editing && (
        <SenderChooser
          recent={note.recent}
          people={note.people}
          current={who}
          auto={note.senderAuto}
          autoFocus
          onForget={onForget}
          onPick={(value) => { setEditing(false); onChange(value); }}
        />
      )}
    </div>
  );
}

// 쿨메신저에서 받은 파일 가운데 이 쪽지의 첨부로 보이는 것
export function Attachments({ noteId, onFind, onOpen, onShow }) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    let live = true;
    onFind(noteId).then((r) => { if (live) setFound(r); });
    return () => { live = false; };
  }, [noteId, onFind]);
  if (!found) return null;
  const row = (f) => (
    <li key={f.id}>
      <button type="button" className="file" title={f.id} onClick={() => onOpen(found.box, f)}>
        <span className="one-line">{f.name}</span>
      </button>
      <button type="button" className="small" title="이 파일이 있는 폴더 열기" onClick={() => onShow(found.box, f)}>위치</button>
    </li>
  );
  return (
    <section className="attach card" aria-label="받은 파일">
      <h3>받은 파일</h3>
      {found.gone && <p className="quiet">쿨메신저 받은 파일 폴더를 연결한 파일함이 없어졌습니다. 설정에서 다시 연결해 주세요.</p>}
      {found.missing && <p className="quiet">받은 파일 폴더를 찾을 수 없습니다.</p>}
      {found.byName.length > 0 && <><p className="meta">쪽지에 이름이 적힌 파일</p><ul>{found.byName.map(row)}</ul></>}
      {found.byTime.length > 0 && <><p className="meta">쪽지를 저장할 즈음 받은 파일</p><ul>{found.byTime.map(row)}</ul></>}
      {!found.gone && !found.missing && found.byName.length + found.byTime.length === 0 && <p className="quiet">이 쪽지와 이어진 받은 파일을 찾지 못했습니다.</p>}
    </section>
  );
}
