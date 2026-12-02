import { useCallback, useEffect, useState } from 'react';
import FileBox from './FileBox.jsx';
import SearchPanel from './SearchPanel.jsx';
import SnippetPane from './Snippets.jsx';

const board = window.board;
export const PANEL_NAMES = { snippets: '문구·양식', files: '파일함', search: '찾기' };
const sideName = (side) => (side === 'left' ? '왼쪽' : '오른쪽');
const isField = (el) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

// 담벼락에서 떼어 낸 기능 창(문구, 파일함, 찾기). 즐겨찾기 창처럼 옮기고, 화면 끝에 붙이고, 다시 붙인다.
export default function FloatPanel({ name }) {
  const [toast, setToast] = useState(null);
  const [near, setNear] = useState(false);
  const [edge, setEdge] = useState({ edge: null, auto: false, collapsed: false });
  const [edgeHint, setEdgeHint] = useState(null);
  const [state, setState] = useState(null);
  const [boxId, setBoxId] = useState(null);
  const [query, setQuery] = useState('');
  const [fileOver, setFileOver] = useState(false);

  const say = useCallback((text, options = {}) => setToast({ text, key: Date.now(), ...options }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.action ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const call = useCallback(async (method, ...args) => {
    const result = await board[method](...args);
    if (result.ok) return { value: result.value };
    say(result.message, { tone: 'bad' });
    return null;
  }, [say]);

  useEffect(() => {
    document.title = `담벼락 ${PANEL_NAMES[name] ?? ''}`;
    const offHint = board.onDockHint(setNear);
    const offEdge = board.onEdgeState(setEdge);
    const offEdgeHint = board.onEdgeHint(setEdgeHint);
    board.panelEdge(name, 'state').then((res) => { if (res.ok && res.value) setEdge(res.value); });
    const loadState = () => board.getState().then((res) => { if (res.ok) setState(res.value); });
    loadState();
    const offChanged = board.onChanged(loadState);
    // 글을 쓰는 동안은 '숨기기'를 켜 두었어도 숨지 않게 알린다.
    const focus = () => board.panelEdge(name, isField(document.activeElement) ? 'busy' : 'idle');
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', () => setTimeout(focus, 0));
    return () => {
      offHint();
      offEdge();
      offEdgeHint();
      offChanged();
      document.removeEventListener('focusin', focus);
    };
  }, [name]);

  // 파일함 창: 탐색기에서 끌어다 놓으면 지금 보는 파일함에 복사한다.
  useEffect(() => {
    if (name !== 'files') return undefined;
    const hasFiles = (e) => Boolean(e.dataTransfer?.types?.includes('Files'));
    const over = (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setFileOver(true); };
    const leave = (e) => { if (!e.relatedTarget) setFileOver(false); };
    const drop = async (e) => {
      setFileOver(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      const paths = [...e.dataTransfer.files].map((f) => board.filePath(f)).filter(Boolean);
      if (!paths.length) return;
      const target = e.target?.closest?.('[data-box]')?.dataset.box ?? boxId;
      const res = await call('addFiles', paths, target);
      if (res) say('파일을 복사했습니다. 원본은 그대로 있습니다.');
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [name, boxId, call, say]);

  const dock = () => call('dockPanel', name);
  const edgeDo = async (action, done) => {
    const res = await call('panelEdge', name, action);
    if (res?.value) setEdge(res.value);
    if (res && done) say(done);
  };
  const show = (item) => call('showInMain', item);

  if (edge.collapsed) return <div className={`edge-strip bar-${edge.bar ?? 'left'}`} aria-label={`${PANEL_NAMES[name]} (화면 끝에 마우스를 대면 나옵니다)`} />;

  const barText = fileOver
    ? '놓으면 파일함에 복사합니다'
    : near
      ? '놓으면 담벼락에 붙습니다'
      : edgeHint
        ? `놓으면 이 화면 ${sideName(edgeHint)} 끝에 붙습니다`
        : edge.edge
          ? (edge.auto ? '마우스를 떼면 숨습니다' : `${PANEL_NAMES[name]} · 화면 ${sideName(edge.edge)} 끝`)
          : `${PANEL_NAMES[name]} · 끌어서 옮기기`;

  let body = null;
  if (name === 'snippets') body = <SnippetPane call={call} say={say} onClose={dock} />;
  else if (name === 'files') body = <FileBox call={call} say={say} boxId={boxId} setBoxId={setBoxId} hoverId={null} onBoxes={() => {}} onClose={dock} />;
  else if (name === 'search') {
    body = (
      <SearchPanel
        call={call}
        query={query}
        setQuery={setQuery}
        lastId={null}
        onOpenNote={(id, patterns) => show({ kind: 'note', id, patterns })}
        onOpenOld={(archived, patterns) => show({ kind: 'old', id: archived, patterns })}
        onOpenEvent={(e) => show({ kind: 'event', id: e.id, date: e.date })}
        onOpenArchive={() => show({ kind: 'archive' })}
        onClose={dock}
      />
    );
  }

  return (
    <div className={['float', 'panel-float', near || edgeHint || fileOver ? 'near' : '', edge.edge ? `edge ${edge.edge}` : ''].filter(Boolean).join(' ')}>
      <div className="drawer-bar">
        <span className="dots" aria-hidden="true">⠿</span>
        <span className="bar-text">{barText}</span>
        {edge.edge ? (
          <>
            <button type="button" className="small" aria-pressed={edge.auto} title={edge.auto ? '늘 보이게 두기' : '평소엔 숨기고, 화면 끝에 마우스를 대면 나오기'} onClick={() => edgeDo(edge.auto ? 'auto-off' : 'auto-on', edge.auto ? '늘 보이게 두었습니다.' : '이제 마우스를 떼면 숨고, 화면 끝에 대면 나옵니다.')}>{edge.auto ? '늘 보이기' : '숨기기'}</button>
            <button type="button" className="small" title="화면 끝에서 떼어 원래 자리로" onClick={() => edgeDo('release')}>풀기</button>
          </>
        ) : (
          <button type="button" className="small" title="이 화면의 가까운 끝(왼쪽·오른쪽)에 위아래로 꽉 차게 붙이기" onClick={() => edgeDo('snap')}>화면 끝</button>
        )}
        <button type="button" className="small" title="담벼락에 다시 붙이기 (담벼락 왼쪽 가장자리에 끌어다 놓아도 됩니다)" onClick={dock}>붙이기</button>
      </div>
      <div className="panel-body">{body}</div>
      {toast && (
        <div className={`toast ${toast.tone || ''}`} role="status" key={toast.key}>
          <span>{toast.text}</span>
          {toast.action && <button type="button" onClick={() => { const { run } = toast.action; setToast(null); run(); }}>{toast.action.label}</button>}
        </div>
      )}
    </div>
  );
}
