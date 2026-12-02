import { useCallback, useEffect, useMemo, useState } from 'react';
import BoxForm, { BoxStart } from './BoxForm.jsx';
import { KIND_NAMES, shortRule } from './boxPresets.mjs';
import { dragged, dragSource, leaving } from './drag.mjs';
import SlideMaker, { isDoc } from './SlideMaker.jsx';

const board = window.board;
const VIEWS = [['folder', '폴더'], ['kind', '종류'], ['date', '날짜']];
const MARK = { 문서: '문', 표: '표', 발표: '발', 사진: '사', '도면·3D': '도', '영상·소리': '영', 압축: '압', 기타: '기' };

function sizeLabel(n) {
  if (n < 1024) return `${n}B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)}KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)}MB`;
  return `${(n / 1024 ** 3).toFixed(1)}GB`;
}

const dayLabel = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
};
const monthLabel = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
};

function groupsOf(files, view, top) {
  const list = view === 'folder' ? files : [...files].sort((a, b) => b.modified.localeCompare(a.modified));
  const groups = new Map();
  for (const f of list) {
    const key = view === 'folder' ? f.folder.replaceAll('/', ' › ') || top : view === 'kind' ? f.kind : monthLabel(f.modified);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  return [...groups];
}

// 파일함: 폴더에 넣은 파일을 규칙대로 모아 보여 준다. 다른 파일함 이름 위로 끌어다 놓은 파일만 옮긴다.
// boxId와 hoverId: 지금 보는 파일함, 파일을 끌어다 올린 파일함
export default function FileBox({ call, say, boxId, setBoxId, hoverId, onBoxes, onClose, hasAiKey = false, onMakeSlides = null }) {
  const [slideFor, setSlideFor] = useState(null); // 발표 자료로 만들 파일 id
  const [boxes, setBoxes] = useState(null);
  const [content, setContent] = useState(null); // { id, files, more, hidden, missing }
  const [query, setQuery] = useState('');
  const [view, setView] = useState(null); // null이면 파일함이 정한 보기
  const [form, setForm] = useState(null); // null | 'start' | 'new' | 파일함 id
  const [preset, setPreset] = useState(null); // 새로 만들 때 고른 예시
  const [showHidden, setShowHidden] = useState(false); // 규칙에 안 맞아 숨긴 파일도 볼지
  const [over, setOver] = useState(null); // 목록의 파일을 끌어다 올린 파일함

  const box = boxes?.find((b) => b.id === boxId) ?? boxes?.[0] ?? null;
  const id = box?.id;

  const reloadBoxes = useCallback(async () => {
    const res = await call('listBoxes');
    if (!res) return [];
    setBoxes(res.value);
    onBoxes(res.value);
    return res.value;
  }, [call, onBoxes]);
  const reloadFiles = useCallback(async () => {
    if (!id) return;
    const res = await call('listFiles', id, showHidden);
    if (res) setContent({ id, ...res.value });
  }, [call, id, showHidden]);

  useEffect(() => { reloadBoxes(); }, [reloadBoxes]);
  useEffect(() => { reloadFiles(); }, [reloadFiles]);
  // 방금 없앤 파일함을 다시 읽으려 하지 않도록 목록부터 확인한다.
  useEffect(() => board.onChanged(async () => {
    const list = await reloadBoxes();
    if (list.some((b) => b.id === id)) reloadFiles();
  }), [reloadBoxes, reloadFiles, id]);
  useEffect(() => {
    setView(null);
    setShowHidden(false);
  }, [id]);

  const shown = content && content.id === id ? content : null;
  const found = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (shown?.files ?? []).filter((f) => words.every((w) => f.id.toLowerCase().includes(w)));
  }, [shown, query]);
  const grouping = view ?? box?.group ?? 'folder';
  const groups = useMemo(() => groupsOf(found, grouping, '맨 위'), [found, grouping]);

  async function open(f) {
    const res = await call('openFile', id, f.id);
    if (res?.value.shown) say('실행 파일은 바로 열지 않고 있는 곳을 보여 줍니다.');
  }

  async function moveFile(item, b) {
    const res = await call('moveFile', item.box, item.id, b.id);
    if (!res) return;
    await reloadFiles();
    const { boxName, hidden, copied, undo } = res.value;
    const note = hidden ? ' 그 파일함의 규칙에 안 맞아 목록에는 숨겨집니다.' : '';
    if (copied) {
      say(`다른 드라이브라서 ‘${boxName}’에 복사했습니다. 원래 파일은 그대로 있습니다.${note}`);
      return;
    }
    say(`파일을 ‘${boxName}’(으)로 옮겼습니다.${note}`, {
      action: {
        label: '되돌리기',
        run: async () => {
          if (await call('undoMoveFile', undo)) {
            await reloadFiles();
            say('되돌렸습니다.');
          }
        },
      },
    });
  }

  // 목록의 파일을 받는 파일함 이름
  const tabDrop = (b) => ({
    onDragOver: (e) => {
      const item = dragged(e, 'file');
      if (!item || item.box === b.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOver(b.id);
    },
    onDragLeave: (e) => { if (leaving(e)) setOver((o) => (o === b.id ? null : o)); },
    onDrop: (e) => {
      const item = dragged(e, 'file');
      setOver(null);
      if (!item || item.box === b.id) return;
      e.preventDefault();
      moveFile(item, b);
    },
  });

  async function saveBox(value) {
    const res = form === 'new' ? await call('createBox', value) : await call('updateBox', form, value);
    if (!res) return false;
    await reloadBoxes();
    setBoxId(res.value.id);
    setForm(null);
    setView(null);
    if (res.value.id === id) await reloadFiles();
    say(form === 'new' ? `${value.name.trim()} 파일함을 만들었습니다.` : res.value.kept ? '저장했습니다. 안의 파일을 쓰고 있어 폴더 이름은 그대로 두었습니다.' : '저장했습니다.');
    return true;
  }

  async function removeBox(b) {
    const res = await call('removeBox', b.id);
    if (!res) return;
    setForm(null);
    setBoxId('default');
    await reloadBoxes();
    say(`${b.name} 파일함을 없앴습니다. 폴더와 파일은 그대로 있습니다.`, {
      action: {
        label: '되돌리기',
        run: async () => {
          const back = await call('restoreBox', b.id);
          if (back) {
            await reloadBoxes();
            setBoxId(b.id);
          }
        },
      },
    });
  }

  if (form === 'start') {
    return (
      <BoxStart
        call={call}
        onPick={(p) => {
          setPreset(p);
          setForm('new');
        }}
        onCancel={() => setForm(null)}
      />
    );
  }

  if (form && boxes) {
    const target = form === 'new' ? null : boxes.find((b) => b.id === form);
    if (form === 'new' || target) {
      const at = boxes.findIndex((b) => b.id === form);
      return (
        <BoxForm
          key={form}
          box={target}
          preset={preset}
          boxes={boxes}
          first={at <= 0}
          last={at === boxes.length - 1}
          call={call}
          onSave={saveBox}
          onCancel={() => setForm(form === 'new' ? 'start' : null)}
          onRemove={removeBox}
          onMove={async (moveId, by) => { if (await call('moveBox', moveId, by)) await reloadBoxes(); }}
        />
      );
    }
  }

  return (
    <div className="side-body">
      <header className="side-head">
        <h2>파일함</h2>
        <button type="button" onClick={onClose}>닫기</button>
      </header>
      <div className="boxes" role="tablist" aria-label="파일함 고르기">
        {boxes?.map((b) => (
          <button
            type="button"
            role="tab"
            key={b.id}
            data-box={b.id}
            className={hoverId === b.id || over === b.id ? 'small over' : 'small'}
            {...tabDrop(b)}
            aria-selected={b.id === id}
            title={b.path}
            onClick={() => setBoxId(b.id)}
          >
            {b.name}{b.auto ? ' ⚡' : ''}
          </button>
        ))}
        <button type="button" className="small add" title="새 파일함 만들기" onClick={() => setForm('start')}>+ 새 파일함</button>
      </div>
      {box && <p className="rule-line" title="이 파일함의 규칙">{shortRule(box)}</p>}
      <div className="box-tools">
        <input type="search" aria-label="파일 이름이나 폴더로 찾기" placeholder="이름이나 폴더로 찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="small" title="이 파일함의 이름과 규칙 바꾸기" disabled={!box} onClick={() => setForm(id)}>이름·규칙</button>
      </div>
      <div className="group" role="group" aria-label="모아 보기">
        {VIEWS.map(([key, label]) => (
          <button type="button" key={key} className="small" aria-pressed={grouping === key} onClick={() => setView(key)}>{label}별</button>
        ))}
        {shown && <span className="quiet count">{found.length}개</span>}
        {shown?.hidden > 0 && <button type="button" className="link" aria-pressed={showHidden} onClick={() => setShowHidden(!showHidden)}>{showHidden ? '숨긴 파일 닫기' : `규칙에 안 맞는 ${shown.hidden}개 보기`}</button>}
      </div>
      <div className="scroll files">
        {groups.map(([title, list]) => (
          <section key={title}>
            <h3 title={title}>{title} <span className="quiet">{list.length}</span></h3>
            <ul>
              {list.map((f) => (
                <li key={f.id}>
                  <button type="button" className="file" title={f.id} {...dragSource({ kind: 'file', box: id, id: f.id })} onClick={() => open(f)}>
                    <span className={`fav-icon k${KIND_NAMES.indexOf(f.kind) % 5}`} aria-hidden="true">{MARK[f.kind]}</span>
                    <span className="file-text">
                      <span className="one-line">{f.name}</span>
                      <span className="meta one-line">{grouping !== 'folder' && f.folder ? `${f.folder} · ` : ''}{sizeLabel(f.size)} · {dayLabel(f.modified)}</span>
                    </span>
                  </button>
                  <span className="file-tools">
                    {onMakeSlides && isDoc(f.name) && <button type="button" className="small" title="이 문서로 HTML 발표 자료 만들기" aria-pressed={slideFor === f.id} onClick={() => setSlideFor(slideFor === f.id ? null : f.id)}>발표</button>}
                    <button type="button" className="small" title="이 파일이 있는 폴더 열기" onClick={() => call('showFile', id, f.id)}>위치</button>
                    <button type="button" className="small" title="전체 경로 복사" onClick={async () => { if (await call('copyFilePath', id, f.id)) say('경로를 복사했습니다.'); }}>경로</button>
                  </span>
                  {slideFor === f.id && (
                    <div className="file-slides">
                      <SlideMaker hasKey={hasAiKey} startOpen sources={[{ key: 'file', label: f.name, doc: true }]} onCancel={() => setSlideFor(null)} onMake={(ai) => onMakeSlides({ files: [{ box: id, id: f.id }], ai })} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {shown && found.length === 0 && (
          <div className="empty">
            <p className="quiet">
              {query ? '찾는 파일이 없습니다.'
                : shown.missing && box.outside ? '연결한 폴더를 찾을 수 없습니다. 옮겨졌거나 드라이브가 빠졌을 수 있습니다.'
                  : shown.hidden > 0 ? `규칙에 맞는 파일이 없고 ${shown.hidden}개가 숨겨져 있습니다. ‘이름·규칙’에서 바꿀 수 있습니다.`
                    : '아직 파일이 없습니다. 파일을 담벼락에 끌어다 놓거나 파일함 폴더에 넣어 주세요.'}
            </p>
          </div>
        )}
        {showHidden && shown?.hiddenFiles.length > 0 && (
          <section className="hidden-files">
            <h3>규칙에 안 맞아 숨긴 파일 <span className="quiet">{shown.hidden}</span></h3>
            <ul>
              {shown.hiddenFiles.map((f) => (
                <li key={f.id}>
                  <button type="button" className="file" title={f.id} onClick={() => open(f)}>
                    <span className="file-text">
                      <span className="one-line">{f.name}</span>
                      <span className="meta">이유: {f.why}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {shown?.more && <p className="quiet">파일이 많아 일부만 보입니다.</p>}
      </div>
      <footer className="side-foot">
        <button type="button" disabled={!box} onClick={() => call('openFileBox', id)}>폴더 열기</button>
        {onMakeSlides && <SlideMaker hasKey={hasAiKey} label="문서로 발표 자료 만들기" sources={[{ key: 'pick', label: '문서 고르기', doc: true }]} onMake={(ai) => onMakeSlides({ pick: true, ai })} />}
        <p className="quiet small-text">밖에서 끌어다 놓으면 복사되고 원본은 그대로 남습니다.{boxes?.length > 1 && ' 목록의 파일을 다른 파일함 이름 위로 끌면 옮겨집니다.'}</p>
      </footer>
    </div>
  );
}
