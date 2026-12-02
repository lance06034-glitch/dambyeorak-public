import { useState } from 'react';
import { dragged, dragSource, leaving } from './drag.mjs';
import { appKey } from './keys.mjs';
import { arrangeLinks } from './links.mjs';

// 사이트 아이콘을 인터넷에서 받아오지 않고, 이름 첫 글자로 표시한다.
function tone(text) {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) % 997;
  return h % 5;
}

// 파일·폴더·프로그램 즐겨찾기는 글자 대신 모양으로 구분한다.
const KIND_ICON = { folder: '📁', file: '📄', program: '💻' };
const KIND_NAME = { folder: '폴더', file: '파일', program: '프로그램' };
const where = (l) => l.path ?? l.url;
// CSV(예산 장부 등)는 담벼락 안 표로 열린다
const iconOf = (l) => (/\.csv$/i.test(l.path ?? '') ? '📊' : KIND_ICON[l.kind] ?? '📄');
const GROUP_MAX = 20;

function LinkForm({ link, groups, startGroup, onSubmit, onCancel, onPick }) {
  const [mode, setMode] = useState(link?.path ? 'path' : 'url'); // 'url' 홈페이지 | 'path' 파일·폴더·프로그램
  const [url, setUrl] = useState(link?.url ?? '');
  const [target, setTarget] = useState(link?.path ?? '');
  const [name, setName] = useState(link?.name ?? '');
  const [group, setGroup] = useState(link ? (link.group ?? '') : startGroup);
  const [busy, setBusy] = useState(false);
  const value = mode === 'url' ? url : target;

  async function submit(e) {
    e.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true);
    if (!(await onSubmit({ ...(mode === 'url' ? { url } : { path: target }), name, group }))) setBusy(false);
  }

  async function pick(kind) {
    const picked = await onPick(kind);
    if (picked) setTarget(picked);
  }

  return (
    <form className="card form" onSubmit={submit}>
      <div className="group link-kind" role="group" aria-label="무엇을 넣을지">
        <button type="button" className="small" aria-pressed={mode === 'url'} onClick={() => setMode('url')}>홈페이지</button>
        <button type="button" className="small" aria-pressed={mode === 'path'} onClick={() => setMode('path')}>파일·폴더·프로그램</button>
      </div>
      {mode === 'url' ? (
        <label>
          홈페이지 주소
          <input autoFocus required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="naver.com" />
        </label>
      ) : (
        <>
          <label>
            경로
            <input autoFocus required value={target} onChange={(e) => setTarget(e.target.value)} placeholder="C:\업무\양식 또는 \\서버\공유폴더" spellCheck={false} />
          </label>
          <div className="actions">
            <button type="button" className="small" onClick={() => pick('file')}>파일·프로그램 고르기</button>
            <button type="button" className="small" onClick={() => pick('folder')}>폴더 고르기</button>
          </div>
          <p className="quiet">탐색기에서 파일이나 폴더를 즐겨찾기 칸에 끌어다 놓아도 됩니다. 파일은 옮기지 않고 그 자리에서 엽니다.</p>
        </>
      )}
      <label>
        이름 (비우면 {mode === 'url' ? '주소' : '파일·폴더 이름'}로 표시)
        <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder={mode === 'url' ? '네이버' : '학년 공유 폴더'} />
      </label>
      {groups.length > 0 && (
        <label>
          묶음
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">묶음 없음</option>
            {groups.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
          </select>
        </label>
      )}
      <div className="actions">
        <button type="submit" className="primary">즐겨찾기 저장</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

// 묶음 이름 바꾸기·새 묶음 칸
function GroupName({ value = '', label, submitText, onSubmit, onCancel }) {
  const [name, setName] = useState(value);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="fav-group-name"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !name.trim()) return;
        setBusy(true);
        const ok = await onSubmit(name);
        setBusy(false);
        if (ok && !onCancel) setName('');
      }}
    >
      <input aria-label={label} placeholder={label} maxLength={GROUP_MAX} value={name} autoFocus={Boolean(onCancel)} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && onCancel) { e.stopPropagation(); onCancel(); } }} />
      <button type="submit" className="small">{submitText}</button>
      {onCancel && <button type="button" className="small" onClick={onCancel}>취소</button>}
    </form>
  );
}

export default function Bookmarks({ links, groups = [], form, setForm, onOpen, onAdd, onUpdate, onMove, onRemove, onPick, onShow, group }) {
  const [editing, setEditing] = useState(false);
  const [over, setOver] = useState(null); // 끌고 온 것이 놓일 자리 { id, after }
  const [overGroup, setOverGroup] = useState(null); // 끌고 온 것을 넣을 묶음(''은 묶음 밖)
  const [renaming, setRenaming] = useState(null);
  const isNew = typeof form === 'string' && form.startsWith('new');
  const startGroup = isNew && form.startsWith('new:') ? form.slice(4) : '';
  const editLink = form && !isNew ? links.find((l) => l.id === form) : null;
  const { loose, sections, visible } = arrangeLinks(links, groups);
  const number = new Map(visible.slice(0, 9).map((l, i) => [l.id, i]));
  const hasGroups = groups.length > 0;

  const clearDrop = () => { setOver(null); setOverGroup(null); };

  // 끌어서 순서를 바꾼다. 위쪽 절반에 놓으면 앞, 아래쪽 절반에 놓으면 뒤에 들어간다. 다른 묶음의 즐겨찾기 곁에 놓으면 그 묶음으로 간다.
  function sortable(l) {
    const lower = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      return e.clientY > r.top + r.height / 2;
    };
    return {
      ...dragSource({ kind: 'link', id: l.id }),
      'data-drop': over?.id === l.id ? (over.after ? 'after' : 'before') : undefined,
      onDragOver: (e) => {
        if (!dragged(e, 'link')) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        const after = lower(e);
        setOverGroup(null);
        setOver((o) => (o && o.id === l.id && o.after === after ? o : { id: l.id, after }));
      },
      onDragLeave: (e) => { if (leaving(e)) setOver((o) => (o?.id === l.id ? null : o)); },
      onDrop: (e) => {
        const item = dragged(e, 'link');
        clearDrop();
        if (!item) return;
        e.preventDefault();
        e.stopPropagation();
        if (item.id !== l.id) group.near(item.id, l.id, lower(e));
      },
    };
  }

  // 묶음(또는 묶음 밖 칸)에 끌어다 놓으면 그 묶음의 맨 뒤로 넣는다.
  function dropZone(name) {
    return {
      'data-drop': overGroup === name ? 'into' : undefined,
      onDragOver: (e) => {
        if (!dragged(e, 'link')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setOver(null);
        setOverGroup(name);
      },
      onDragLeave: (e) => { if (leaving(e)) setOverGroup((g) => (g === name ? null : g)); },
      onDrop: (e) => {
        const item = dragged(e, 'link');
        clearDrop();
        if (!item) return;
        e.preventDefault();
        const link = links.find((x) => x.id === item.id);
        if (link && (link.group ?? '') !== name) group.set(item.id, name);
      },
    };
  }

  const tile = (l) => {
    const n = number.get(l.id);
    return (
      <button type="button" key={l.id} className={l.path ? 'fav local' : 'fav'} {...sortable(l)} title={`${l.path ? `${KIND_NAME[l.kind] ?? '파일'}: ` : ''}${where(l)}${n !== undefined ? ` (Ctrl + ${n + 1})` : ''}`} onClick={() => onOpen(l.id)}>
        {l.path
          ? <span className="fav-icon kind" aria-hidden="true">{iconOf(l)}</span>
          : <span className={`fav-icon t${tone(l.name)}`} aria-hidden="true">{Array.from(l.name)[0].toUpperCase()}</span>}
        <span className="one-line">{l.name}</span>
        {n !== undefined && <kbd>{n + 1}</kbd>}
      </button>
    );
  };

  // 편집 줄: 한 줄에 이름과 작은 단추. 칸이 좁으면 단추는 마우스를 댔을 때만 이름 위에 나온다.
  // 묶음 옮기기는 끌어다 놓거나 '고치기'에서 묶음을 고른다.
  const row = (l, i, list) => (
    <li key={l.id} className="fav-row" {...sortable(l)}>
      <span className="name one-line" title={`${l.name}\n${where(l)}`}>{l.path && `${iconOf(l)} `}{l.name}</span>
      <span className="tools">
        <button type="button" className="icon" title="앞으로" aria-label={`${l.name} 앞으로`} disabled={i === 0} onClick={() => onMove(l.id, -1)}>↑</button>
        <button type="button" className="icon" title="뒤로" aria-label={`${l.name} 뒤로`} disabled={i === list.length - 1} onClick={() => onMove(l.id, 1)}>↓</button>
        {l.path && onShow && <button type="button" className="icon" title="탐색기에서 이 파일·폴더가 있는 곳 열기" aria-label={`${l.name} 위치 열기`} onClick={() => onShow(l.id)}>📂</button>}
        <button type="button" className="icon" title="고치기 (이름·주소·묶음)" aria-label={`${l.name} 고치기`} onClick={() => setForm(l.id)}>✎</button>
        <button type="button" className="icon bad" title="지우기" aria-label={`${l.name} 지우기`} onClick={() => onRemove(l.id)}>✕</button>
      </span>
    </li>
  );

  return (
    <section className="favs" aria-label="즐겨찾기">
      <header className="side-head">
        <h2>즐겨찾기</h2>
        <div className="group">
          <button type="button" className="small" title={`즐겨찾기 추가 (${appKey('addLink')})`} onClick={() => setForm('new')}>추가</button>
          <button type="button" className="small" aria-pressed={editing} title="순서 바꾸기, 묶음 만들기·고치기" onClick={() => { setEditing(!editing); setForm(null); setRenaming(null); }}>
            {editing ? '완료' : '편집'}
          </button>
        </div>
      </header>

      {(isNew || editLink) && (
        <LinkForm
          key={form}
          link={editLink}
          groups={groups}
          startGroup={startGroup}
          onPick={onPick}
          onCancel={() => setForm(null)}
          onSubmit={async (value) => {
            const ok = await (editLink ? onUpdate(editLink.id, value) : onAdd(value));
            if (ok) setForm(null);
            return ok;
          }}
        />
      )}

      {links.length === 0 && !hasGroups && !isNew && !editing && <p className="quiet">자주 가는 홈페이지나 자주 여는 폴더·파일·프로그램을 추가하면 여기서 바로 열 수 있습니다. 탐색기에서 끌어다 놓아도 됩니다. ‘편집’에서 업무·구매 같은 묶음을 먼저 만들어 둘 수도 있습니다.</p>}

      {editing ? (
        <div className="fav-list editing">
          <p className="quiet fav-hint">줄을 끌어 옮깁니다.<span className="when-narrow"> 마우스를 대면 단추가 나옵니다.</span></p>
          {loose.length > 0 && <ul className={hasGroups ? 'fav-edit loose' : 'fav-edit'} {...(hasGroups ? dropZone('') : {})}>{loose.map(row)}</ul>}
          {hasGroups && loose.length === 0 && <p className="quiet fav-out" {...dropZone('')}>여기 놓으면 묶음 밖으로</p>}
          {sections.map((s, gi) => (
            <div className="fav-group edit" key={s.name} {...dropZone(s.name)}>
              {renaming === s.name ? (
                <GroupName value={s.name} label="묶음 이름" submitText="저장" onCancel={() => setRenaming(null)} onSubmit={async (name) => { const ok = await group.rename(s.name, name); if (ok) setRenaming(null); return ok; }} />
              ) : (
                <div className="fav-group-head fav-row">
                  <span className="name one-line" title={s.name}><b>{s.name}</b> <span className="count">{s.links.length}</span></span>
                  <span className="tools">
                    <button type="button" className="icon" title="묶음 위로" aria-label={`${s.name} 묶음 위로`} disabled={gi === 0} onClick={() => group.move(s.name, -1)}>↑</button>
                    <button type="button" className="icon" title="묶음 아래로" aria-label={`${s.name} 묶음 아래로`} disabled={gi === sections.length - 1} onClick={() => group.move(s.name, 1)}>↓</button>
                    <button type="button" className="icon" title="묶음 이름 바꾸기" aria-label={`${s.name} 묶음 이름 바꾸기`} onClick={() => setRenaming(s.name)}>✎</button>
                    <button type="button" className="icon bad" title="묶음 지우기 (안의 즐겨찾기는 묶음 밖으로)" aria-label={`${s.name} 묶음 지우기`} onClick={() => group.remove(s.name)}>✕</button>
                  </span>
                </div>
              )}
              {s.links.length ? <ul className="fav-edit">{s.links.map(row)}</ul> : <p className="quiet fav-empty">비어 있습니다. 즐겨찾기를 끌어다 놓으세요.</p>}
            </div>
          ))}
          <GroupName label="새 묶음 이름 (예: 업무, 구매)" submitText="묶음 추가" onSubmit={(name) => group.add(name)} />
        </div>
      ) : (
        <div className="fav-list">
          {loose.length > 0 && <div className="fav-grid" {...(hasGroups ? dropZone('') : {})}>{loose.map(tile)}</div>}
          {sections.map((s) => (
            <div className="fav-group" key={s.name} {...dropZone(s.name)}>
              <div className="fav-group-head">
                <button type="button" className="fav-group-toggle" aria-expanded={!s.closed} title={s.closed ? '펼치기' : '접기'} onClick={() => group.toggle(s.name, !s.closed)}>
                  <span className="caret" aria-hidden="true">{s.closed ? '▸' : '▾'}</span>
                  <span className="one-line">{s.name}</span>
                  <span className="count">{s.links.length}</span>
                </button>
                <button type="button" className="small fav-group-add" title={`‘${s.name}’에 즐겨찾기 추가`} aria-label={`${s.name} 묶음에 즐겨찾기 추가`} onClick={() => setForm(`new:${s.name}`)}>+</button>
              </div>
              {!s.closed && (s.links.length
                ? <div className="fav-grid">{s.links.map(tile)}</div>
                : <p className="quiet fav-empty">비어 있습니다. 즐겨찾기를 끌어다 놓거나 +로 추가하세요.</p>)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
