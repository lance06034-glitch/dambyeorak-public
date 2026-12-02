import { useEffect, useRef, useState } from 'react';
import { FillForm, matchSnippet } from './Snippets.jsx';
import { blanks, fill } from './snippet-fill.mjs';

const board = window.board;

// 문구 상자 창(Ctrl + Alt + M): 몇 글자 쳐서 고르면 쓰던 칸에 바로 붙여 넣는다.
export default function SnippetPicker() {
  const [items, setItems] = useState([]);
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState(0);
  const [filling, setFilling] = useState(null);
  const [canPaste, setCanPaste] = useState(true);
  const [message, setMessage] = useState('');
  const search = useRef(null);
  const listRef = useRef(null);

  const reload = async () => {
    const res = await board.listSnippets();
    if (res.ok) setItems(res.value);
    else setMessage(res.message);
    return res.ok ? res.value : [];
  };

  useEffect(() => {
    document.title = '담벼락 문구 상자';
    reload();
    const off = board.onSnippetsOpen(async (info) => {
      setCanPaste(Boolean(info?.canPaste));
      setQuery('');
      setSel(0);
      setFilling(null);
      setMessage('');
      const list = await reload();
      // 문구 숫자 키로 열었으면 그 문구의 빈칸 채우기를 바로 보여 준다.
      const item = info?.fill ? list.find((i) => i.id === info.fill) : null;
      if (item) setFilling({ item, mode: info.canPaste ? 'paste' : 'copy' });
      else setTimeout(() => search.current?.focus(), 0);
    });
    search.current?.focus();
    return off;
  }, []);

  const shown = items.filter((i) => matchSnippet(i, query));
  const current = shown[Math.min(sel, shown.length - 1)];

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [sel, query]);

  async function finish(text, mode) {
    const res = await board.useSnippet({ text, paste: mode === 'paste' });
    if (!res.ok) {
      setMessage(res.message);
      return;
    }
    if (mode === 'copy' || !res.value.pasted) {
      setMessage(mode === 'copy' ? '복사했습니다. 붙여 넣을 곳에서 Ctrl + V를 누르세요.' : '붙여 넣을 곳을 찾지 못해 복사만 했습니다. Ctrl + V를 누르세요.');
      setTimeout(() => board.closeSnippets(), 900);
    }
  }

  async function choose(item, mode) {
    if (!item) return;
    if (item.file) {
      const res = await board.openTemplateCopy(item.id);
      if (!res.ok) setMessage(res.message);
      return;
    }
    if (blanks(item.body).length) setFilling({ item, mode });
    else finish(fill(item.body), mode);
  }

  const defaultMode = canPaste ? 'paste' : 'copy';

  if (filling) {
    return (
      <div className="picker">
        <FillForm item={filling.item} canPaste={canPaste && filling.mode === 'paste'} onCancel={() => { setFilling(null); setTimeout(() => search.current?.focus(), 0); }} onDone={(text, mode) => finish(text, mode)} />
        {message && <p className="picker-msg">{message}</p>}
      </div>
    );
  }

  return (
    <div
      className="picker"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, shown.length - 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
        else if (e.key === 'Enter') { e.preventDefault(); choose(current, e.shiftKey ? 'copy' : defaultMode); }
        else if (e.key === 'Escape') { e.preventDefault(); board.closeSnippets(); }
      }}
    >
      <header className="memo-bar">
        <span className="memo-title">문구 상자</span>
        <button type="button" className="small" title="담벼락에서 문구 고치기·더하기" onClick={() => board.openSnippetPane()}>고치기</button>
        <button type="button" className="small" aria-label="닫기" title="닫기 (Esc)" onClick={() => board.closeSnippets()}>×</button>
      </header>
      <input ref={search} className="snippet-search" value={query} onChange={(e) => { setQuery(e.target.value); setSel(0); }} placeholder="찾을 문구 (초성도 됩니다)" aria-label="문구 찾기" />
      <ul className="picker-list" ref={listRef} role="listbox" aria-label="문구">
        {shown.map((item, i) => (
          <li key={item.id} role="option" aria-selected={item === current}>
            <button type="button" onMouseEnter={() => setSel(i)} onClick={() => choose(item, defaultMode)}>
              <span className="picker-name">{item.file ? '📄 ' : ''}{item.name}</span>
              <span className="picker-group">{item.group}</span>
              <span className="picker-preview">{item.file ? '사본을 만들어 엽니다' : item.body.split('\n')[0]}</span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="quiet">맞는 문구가 없습니다.</li>}
      </ul>
      {message && <p className="picker-msg">{message}</p>}
      <footer className="memo-foot">
        <span className="quiet"><kbd>Enter</kbd> {canPaste ? '붙여넣기' : '복사'} · <kbd>Shift + Enter</kbd> 복사만 · <kbd>Esc</kbd> 닫기</span>
      </footer>
    </div>
  );
}
