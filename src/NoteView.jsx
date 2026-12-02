import { useCallback, useEffect, useRef, useState } from 'react';
import SlideMaker, { isDoc } from './SlideMaker.jsx';
import { dayLabel } from './dates.mjs';
import Marked from './Marked.jsx';
import EventForm from './EventForm.jsx';
import { Attachments, FoundDates, Sender, openFound } from './NoteExtras.jsx';
import { appKey } from './keys.mjs';

const normalize = (text) => text.replace(/\r\n?/g, '\n');
// 발표 자료 재료: 쪽지에 딸린 받은 문서(있으면 먼저 골라 둠), 이 글, 다른 문서 고르기
const NOTE_SOURCES = [{ key: 'note', label: '이 글(쪽지·메모)' }, { key: 'pick', label: '다른 문서 고르기… (한글·워드·PDF 등)' }];

export default function NoteView({ note, mode, setMode, setDirty, patterns, backLabel, onShowDay, summarizing, reminders, events, onSummarize, onBack, onSave, onArchive, onCopy, onShowFile, onAddEvent, onAddFound, onDismissFound, onOpenDepts, onForgetSender, onFindFiles, onOpenFile, onShowAttached, hasAiKey, onMakeSlides }) {
  const [draft, setDraft] = useState(null); // 찾은 날짜를 고쳐서 넣을 때 미리 채울 값
  const [title, setTitle] = useState(note.title);
  const [summary, setSummary] = useState(note.summary);
  const [text, setText] = useState(note.text);
  const editing = mode === 'edit';
  const body = useRef(null);
  const loadSlideSources = useCallback(async () => {
    const found = await onFindFiles(note.id).catch(() => null);
    const docs = found ? [...found.byName, ...found.byTime].filter((f) => isDoc(f.name)) : [];
    return [...docs.map((f) => ({ key: `file:${f.id}`, label: `받은 문서: ${f.name}`, title: f.id, doc: true, file: { box: found.box, id: f.id } })), ...NOTE_SOURCES];
  }, [note.id, onFindFiles]);

  // 찾기에서 열었으면 찾은 낱말이 있는 곳부터 보여 준다.
  useEffect(() => { body.current?.querySelector('mark')?.scrollIntoView({ block: 'center' }); }, []);

  // 고치기를 시작할 때마다 저장된 내용에서 출발한다.
  useEffect(() => {
    if (!editing) return;
    setTitle(note.title);
    setSummary(note.summary);
    setText(note.text);
  }, [editing, note]);

  const patch = {};
  if (title !== note.title) patch.title = title;
  if (summary !== note.summary) patch.summary = summary;
  if (normalize(text) !== normalize(note.text)) patch.text = text;
  const dirty = editing && Object.keys(patch).length > 0;

  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);

  async function save(e) {
    e.preventDefault();
    if (!dirty || (await onSave(note.id, patch))) setMode(null);
  }

  if (editing) {
    return (
      <form className="side-body" onSubmit={save}>
        <header className="side-head"><h2>원문 고치기</h2></header>
        <div className="scroll form">
          <label>
            한 줄 요약 (비우면 자동)
            <input value={summary} maxLength={100} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <label>
            제목
            <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="grow">
            원문
            <textarea value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        </div>
        <footer className="side-foot">
          <div className="two">
            <button type="submit" className="primary">저장 <kbd>{appKey('save')}</kbd></button>
            <button type="button" onClick={() => setMode(null)}>취소</button>
          </div>
        </footer>
      </form>
    );
  }

  return (
    <div className="side-body">
      <header className="side-head">
        <button type="button" className="link" title="뒤로 (Esc)" onClick={onBack}>‹ {backLabel}</button>
        {patterns.length > 0 && <button type="button" className="link" onClick={() => onShowDay(note)}>달력에서 보기</button>}
      </header>
      <div className="scroll">
        <h2 className="note-title">{note.summary}</h2>
        <p className="meta">{dayLabel(note.date)} · {note.fileName}</p>
        <Sender note={note} onChange={(from) => onSave(note.id, { from })} onForget={onForgetSender} onOpenDepts={onOpenDepts} />
        {mode === 'event' && (
          <EventForm
            key={draft?.key ?? 'plain'}
            date={draft?.date ?? note.date}
            title={draft ? (draft.place ? `${draft.title} (${draft.place})` : draft.title) : note.summary}
            time={draft?.time ?? ''}
            todo={draft?.kind === 'deadline'}
            noteId={note.id}
            reminders={reminders}
            onCancel={() => { setMode(null); setDraft(null); }}
            onSubmit={async (event) => {
              const ok = await onAddEvent(event);
              if (ok) { setMode(null); setDraft(null); }
              return ok;
            }}
          />
        )}
        {mode !== 'event' && <FoundDates list={openFound(note, events)} onAdd={(f, todo) => onAddFound(note, f, todo)} onEdit={(f) => { setDraft(f); setMode('event'); }} onDismiss={(f) => onDismissFound(note, f)} />}
        <section className="ai card" aria-label="AI 요약" aria-busy={summarizing}>
          <header>
            <h3>AI 요약</h3>
            <button type="button" className="small" disabled={summarizing} onClick={() => onSummarize(note.id)}>
              {summarizing ? '요약하는 중…' : note.ai ? '다시 요약' : 'AI 요약'}
            </button>
          </header>
          {note.ai && (
            <>
              {note.ai.headline !== note.summary && <p className="ai-head">{note.ai.headline}</p>}
              <ul>{note.ai.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
            </>
          )}
          {note.ai?.stale && <p className="ai-stale">요약한 뒤에 글이 바뀌었습니다. 다시 요약해 주세요.</p>}
          <p className="quiet">누르면 이 글이 Google(Gemini)로 전송됩니다.</p>
        </section>
        <div className="original card" ref={body}><Marked text={note.text} patterns={patterns} /></div>
        <Attachments noteId={note.id} onFind={onFindFiles} onOpen={onOpenFile} onShow={onShowAttached} />
      </div>
      <footer className="side-foot">
        <div className="two">
          <button type="button" onClick={() => onCopy(note.text)}>복사</button>
          <button type="button" onClick={() => setMode('edit')}>고치기 <kbd>{appKey('edit')}</kbd></button>
          <button type="button" onClick={() => setMode('event')}>일정 추가 <kbd>{appKey('event')}</kbd></button>
          <button type="button" onClick={() => onShowFile(note.id)}>파일 위치 열기</button>
        </div>
        <SlideMaker
          hasKey={hasAiKey}
          sources={NOTE_SOURCES}
          loadSources={loadSlideSources}
          onMake={(ai, src) => (src?.file ? onMakeSlides({ files: [src.file], ai }) : src?.key === 'pick' ? onMakeSlides({ pick: true, ai }) : onMakeSlides({ ids: [note.id], ai }))}
        />
        <button type="button" className="link muted" onClick={() => onArchive(note.id)}>보관함으로 치우기</button>
      </footer>
    </div>
  );
}
