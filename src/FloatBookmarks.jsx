import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Bookmarks from './Bookmarks.jsx';
import { arrangeLinks, linkActions } from './links.mjs';
import { actionFor } from './shortcuts.mjs';
import { appKey, buildAppKeymap, setAppKeys } from './keys.mjs';

const board = window.board;
const isTyping = (el) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

// 담벼락에서 떼어 낸 즐겨찾기 창
export default function FloatBookmarks() {
  const [links, setLinks] = useState([]);
  const [groups, setGroups] = useState([]);
  const [form, setForm] = useState(null);
  const [near, setNear] = useState(false);
  const [toast, setToast] = useState(null);
  const [edge, setEdge] = useState({ edge: null, auto: false, collapsed: false }); // 화면 끝에 붙었는지
  const [edgeHint, setEdgeHint] = useState(null); // 끄는 동안 놓으면 붙을 화면 끝

  const say = useCallback((text, options = {}) => setToast({ text, key: Date.now(), ...options }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.action ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const call = useCallback(async (name, ...args) => {
    const result = await board[name](...args);
    if (result.ok) return { value: result.value };
    say(result.message, { tone: 'bad' });
    return null;
  }, [say]);

  // 담벼락에서 바꾼 단축키(즐겨찾기 추가·붙이기)를 이 창에서도 쓴다.
  const [appKeys, setAppKeysHere] = useState(null);
  setAppKeys(appKeys);
  const appKeymap = useMemo(() => buildAppKeymap(appKeys), [appKeys]);

  const reload = useCallback(async () => {
    const [res, st, g] = await Promise.all([board.listLinks(), board.getState(), board.listLinkGroups()]);
    if (res.ok) setLinks(res.value);
    if (g.ok) setGroups(g.value);
    if (st.ok) setAppKeysHere(st.value.appKeys ?? {});
  }, []);

  useEffect(() => {
    document.title = '담벼락 즐겨찾기';
    reload();
    const offChanged = board.onChanged(reload);
    const offHint = board.onDockHint(setNear);
    const offAdd = board.onFloatAdd(() => setForm('new'));
    const offEdge = board.onEdgeState(setEdge);
    const offEdgeHint = board.onEdgeHint(setEdgeHint);
    board.floatEdge('state').then((res) => { if (res.ok && res.value) setEdge(res.value); }); // 창이 뜨기 전에 보낸 상태를 놓쳤을 때
    return () => {
      offChanged();
      offHint();
      offAdd();
      offEdge();
      offEdgeHint();
    };
  }, [reload]);

  // 추가·고치기 칸이 열려 있는 동안은 숨기기를 켜 두었어도 숨지 않게 알린다.
  useEffect(() => { board.floatEdge(form ? 'busy' : 'idle'); }, [form]);

  // 탐색기에서 파일·폴더를 끌어다 놓으면 바로 가기로 넣는다(옮기거나 복사하지 않는다).
  const [fileOver, setFileOver] = useState(false);
  const onFiles = useRef(null);
  onFiles.current = async (paths) => {
    const res = await call('addPathLinks', paths);
    if (!res) return;
    await reload();
    const { added, skipped } = res.value;
    const more = skipped.length ? ` ${skipped.length}개는 넣지 못했습니다. ${skipped[0]}` : '';
    if (added.length) say(`${added.length === 1 ? `‘${added[0]}’ 바로 가기` : `바로 가기 ${added.length}개`}를 넣었습니다.${more}`, skipped.length ? { tone: 'bad' } : {});
    else if (skipped.length) say(`넣지 못했습니다. ${skipped[0]}`, { tone: 'bad' });
  };
  useEffect(() => {
    const hasFiles = (e) => Boolean(e.dataTransfer?.types?.includes('Files'));
    const over = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setFileOver(true);
    };
    const leave = (e) => { if (!e.relatedTarget) setFileOver(false); };
    const drop = (e) => {
      setFileOver(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      const paths = [...e.dataTransfer.files].map((f) => board.filePath(f)).filter(Boolean);
      if (paths.length) onFiles.current(paths);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const onKey = useRef(null);
  onKey.current = (e) => {
    const action = actionFor(e, isTyping(e.target), appKeymap);
    if (!action) return;
    const [name, value] = action;
    if (name === 'drawer') call('dock');
    else if (name === 'addLink') setForm('new');
    else if (name === 'openLink' && arrangeLinks(links, groups).visible[value]) call('openLink', arrangeLinks(links, groups).visible[value].id);
    else if (name === 'back' && form) setForm(null);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const key = (e) => onKey.current(e);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const { changeLinks, addLink, removeLink, group } = linkActions({ call, reload, say });
  const sideName = (side) => (side === 'left' ? '왼쪽' : '오른쪽');
  const edgeDo = async (action, done) => {
    const res = await call('floatEdge', action);
    if (res?.value) setEdge(res.value);
    if (res && done) say(done);
  };

  // 숨겨 둔 동안은 화면 끝의 얇은 띠만 보인다. 마우스를 대면 펼쳐진다.
  if (edge.collapsed) return <div className={`edge-strip bar-${edge.bar ?? 'left'}`} aria-label="즐겨찾기 (화면 끝에 마우스를 대면 나옵니다)" />;

  const barText = fileOver
    ? '놓으면 바로 가기로 넣습니다'
    : near
    ? '놓으면 담벼락에 붙습니다'
    : edgeHint
      ? `놓으면 이 화면 ${sideName(edgeHint)} 끝에 붙습니다`
      : edge.edge
        ? (edge.auto ? '마우스를 떼면 숨습니다' : `화면 ${sideName(edge.edge)} 끝`)
        : '끌어서 옮기기';

  return (
    <div className={['float', near || edgeHint || fileOver ? 'near' : '', edge.edge ? `edge ${edge.edge}` : ''].filter(Boolean).join(' ')}>
      <div className="drawer-bar">
        <span className="dots" aria-hidden="true">⠿</span>
        <span className="bar-text">{barText}</span>
        {edge.edge ? (
          <>
            <button type="button" className="small" aria-pressed={edge.auto} title={edge.auto ? '늘 보이게 두기' : '평소엔 숨기고, 화면 끝에 마우스를 대면 나오기'} onClick={() => edgeDo(edge.auto ? 'auto-off' : 'auto-on', edge.auto ? '늘 보이게 두었습니다.' : '이제 마우스를 떼면 숨고, 화면 끝에 대면 나옵니다.')}>{edge.auto ? '늘 보이기' : '숨기기'}</button>
            <button type="button" className="small" title="화면 끝에서 떼어 원래 자리로" onClick={() => edgeDo('release')}>풀기</button>
          </>
        ) : (
          <button type="button" className="small" title="이 화면의 가까운 끝(왼쪽·오른쪽)에 위아래로 꽉 차게 붙이기. 다른 모니터 끝에 끌어다 놓아도 붙습니다." onClick={() => edgeDo('snap')}>화면 끝</button>
        )}
        <button type="button" className="small" title={`담벼락 왼쪽에 붙이기 (${appKey('drawer')})`} onClick={() => call('dock')}>붙이기</button>
      </div>
      <Bookmarks
        links={links}
        groups={groups}
        group={group}
        form={form}
        setForm={setForm}
        onOpen={(id) => call('openLink', id)}
        onAdd={addLink}
        onUpdate={async (id, value) => Boolean(await changeLinks('updateLink', id, value))}
        onMove={(id, by) => changeLinks('moveLink', id, by)}
        onRemove={removeLink}
        onPick={async (kind) => (await call('pickLinkTarget', kind))?.value ?? null}
        onShow={(id) => call('showLinkTarget', id)}
      />
      {toast && (
        <div className={`toast ${toast.tone || ''}`} role="status" key={toast.key}>
          <span>{toast.text}</span>
          {toast.action && (
            <button type="button" onClick={() => { const { run } = toast.action; setToast(null); run(); }}>{toast.action.label}</button>
          )}
        </div>
      )}
    </div>
  );
}
