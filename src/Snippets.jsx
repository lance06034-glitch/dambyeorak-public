import { useEffect, useMemo, useState } from 'react';
import { AUTO_NAMES, blanks, fill } from './snippet-fill.mjs';
import { nameMatches } from './names.mjs';
import { keyText, prettyKey } from './keys.mjs';

const PHRASE_NUMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

export const SNIPPET_GROUPS = ['쿨메신저', '공문 양식', '담임 양식', '문서 양식'];

// 찾기: 이름·묶음·내용에 그 글자가 있거나, 이름의 초성이 맞으면
export function matchSnippet(item, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  return [item.name, item.group, item.body].some((t) => String(t ?? '').toLowerCase().includes(q)) || nameMatches(item.name, q);
}

export const groupsOf = (items) => [...new Set([...SNIPPET_GROUPS, ...items.map((i) => i.group).filter(Boolean)])];

// 빈칸 채우기. onDone(완성된 글, 'paste' | 'copy')
export function FillForm({ item, canPaste = false, onDone, onCancel }) {
  const fields = useMemo(() => blanks(item.body), [item.body]);
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.name, f.value])));
  const text = fill(item.body, values);
  const submit = (mode) => onDone(text, mode);

  return (
    <form
      className="fill-form"
      onSubmit={(e) => { e.preventDefault(); submit(canPaste ? 'paste' : 'copy'); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(canPaste ? 'paste' : 'copy'); }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
      }}
    >
      <h3>{item.name} <span className="quiet">빈칸 채우기</span></h3>
      {fields.map((f, i) => (
        <label key={f.name}>
          {f.name}
          <input
            autoFocus={i === 0}
            value={values[f.name] ?? ''}
            onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
            onKeyDown={(e) => {
              // Enter: 마지막 칸이 아니면 다음 칸으로, 마지막 칸이면 붙여넣기(또는 복사)
              if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (i < fields.length - 1) e.currentTarget.closest('form').querySelectorAll('input')[i + 1]?.focus();
              else submit(canPaste ? 'paste' : 'copy');
            }}
          />
        </label>
      ))}
      <pre className="fill-preview" aria-label="미리 보기">{text}</pre>
      <div className="actions">
        {canPaste && <button type="submit" className="primary" title="쓰던 곳에 바로 붙여 넣기 (Enter)">붙여넣기</button>}
        <button type={canPaste ? 'button' : 'submit'} className={canPaste ? '' : 'primary'} onClick={canPaste ? () => submit('copy') : undefined}>복사만</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

function EditForm({ item, groups, onSave, onCancel, onPickFile, phrases, items = [] }) {
  const startNum = phrases && item?.id ? PHRASE_NUMS.find((n) => phrases.keys[n] === item.id) ?? '' : '';
  const [form, setForm] = useState({ name: item?.name ?? '', group: item?.group ?? (item?.file ? '문서 양식' : '쿨메신저'), body: item?.body ?? '', file: item?.file ?? '', num: startNum });
  const isFile = Boolean(item?.file) || item?.kind === 'file';
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  return (
    <form className="card form" onSubmit={async (e) => { e.preventDefault(); await onSave({ id: item?.id, name: form.name, group: form.group, ...(isFile ? { file: form.file } : { body: form.body }) }, { from: startNum, to: form.num }); }}>
      <div className="two">
        <label>
          이름
          <input autoFocus maxLength={100} value={form.name} onChange={set('name')} placeholder={isFile ? '비우면 파일 이름' : '비우면 첫 줄'} />
        </label>
        <label>
          묶음
          <input list="snippet-groups" maxLength={20} value={form.group} onChange={set('group')} />
          <datalist id="snippet-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </label>
      </div>
      {isFile ? (
        <>
          <label>
            양식 파일
            <input required value={form.file} onChange={set('file')} placeholder="C:\업무\양식\가정통신문.hwp" spellCheck={false} />
          </label>
          <div className="actions">
            <button type="button" className="small" onClick={async () => { const p = await onPickFile(); if (p) setForm((f) => ({ ...f, file: p })); }}>파일 고르기</button>
          </div>
          <p className="quiet">누르면 원본은 그대로 두고 ‘문서 &gt; 담벼락 문서’ 폴더에 날짜를 붙인 사본을 만들어 엽니다.</p>
        </>
      ) : (
        <>
          <label className="grow">
            내용
            <textarea rows={8} value={form.body} onChange={set('body')} placeholder="[{부서}] {회의} 안내&#10;- 일시: {날짜} {시간}&#10;- 장소: {장소=도서실}" spellCheck={false} />
          </label>
          {String(item?.id ?? '').startsWith('00000000-0000-4000-a000-') && (
            <div className="actions">
              <button type="button" className="small" title="담벼락에 처음 들어 있던 양식으로 되돌립니다(저장해야 바뀝니다)" onClick={async () => { const r = await window.board.defaultSnippet(item.id); if (r.ok && r.value) setForm((f) => ({ ...f, body: r.value.body })); }}>처음 양식으로</button>
            </div>
          )}
          <p className="quiet">{'{장소}'}처럼 중괄호로 쓰면 쓸 때 채우는 빈칸이 됩니다. {'{장소=도서실}'}은 미리 채워 둔 값입니다. 저절로 채워지는 말: {AUTO_NAMES.map((n) => `{${n}}`).join(' ')}</p>
        </>
      )}
      {phrases && (
        <label>
          숫자 키
          <select value={form.num} onChange={set('num')}>
            <option value="">없음</option>
            {PHRASE_NUMS.map((n) => {
              const other = items.find((i) => i.id === phrases.keys[n] && i.id !== item?.id);
              return <option key={n} value={n}>{prettyKey(`${phrases.mod}+${n}`)}{other ? ` (지금 ‘${other.name}’ → 바꾸기)` : ''}</option>;
            })}
          </select>
        </label>
      )}
      <div className="actions">
        <button type="submit" className="primary">저장</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

// 담벼락 안의 문구·양식 관리 화면
export default function SnippetPane({ call, say, onClose }) {
  const [items, setItems] = useState([]);
  const [group, setGroup] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // null | { new: true, kind } | item
  const [filling, setFilling] = useState(null);
  const [appState, setAppState] = useState(null);

  const reload = async () => {
    const res = await call('listSnippets');
    if (res) setItems(res.value);
  };
  useEffect(() => {
    reload();
    const loadState = () => window.board.getState().then((r) => { if (r.ok) setAppState(r.value); });
    loadState();
    return window.board.onChanged(loadState); // 숫자 키를 다른 곳에서 바꾸면 따라간다
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = groupsOf(items);
  const shown = items.filter((i) => (!group || i.group === group) && matchSnippet(i, query));

  async function save(value, num = {}) {
    const res = await call('saveSnippet', value);
    if (!res) return;
    // 숫자 키를 바꿨으면 번호에 넣거나 뺀다.
    if (num.to !== num.from) {
      const r = await call('setPhraseKey', num.to || num.from, num.to ? res.value.id : null);
      if (r) setAppState(r.value);
    }
    setEditing(null);
    await reload();
    say(`‘${res.value.name}’ 문구를 저장했습니다.`);
  }

  async function remove(item) {
    const res = await call('removeSnippet', item.id);
    if (!res) return;
    await reload();
    say(`‘${item.name}’ 문구를 지웠습니다.`, { action: { label: '되돌리기', run: async () => { if (await call('saveSnippet', res.value)) { await reload(); say('되돌렸습니다.'); } } } });
  }

  async function copyText(text, name) {
    if (await call('useSnippet', { text, paste: false })) say(`‘${name}’을(를) 복사했습니다. 붙여 넣을 곳에서 Ctrl + V를 누르세요.`);
  }

  async function use(item) {
    if (item.file) {
      const res = await call('openTemplateCopy', item.id);
      if (res) say(`사본을 만들어 열었습니다: ${res.value.name}`, { action: { label: '폴더 열기', run: () => call('showTemplateFolder') } });
      return;
    }
    if (blanks(item.body).length) setFilling(item);
    else copyText(fill(item.body), item.name);
  }

  return (
    <div className="side-body snippets">
      <header className="side-head">
        <h2>문구·양식</h2>
        <button type="button" onClick={onClose}>닫기</button>
      </header>
      {editing ? (
        <div className="scroll">
          <EditForm item={editing.new ? { kind: editing.kind } : editing} groups={groups} phrases={appState?.phrases} items={items} onSave={save} onCancel={() => setEditing(null)} onPickFile={async () => (await call('pickTemplateFile'))?.value ?? null} />
        </div>
      ) : filling ? (
        <div className="scroll card">
          <FillForm item={filling} onCancel={() => setFilling(null)} onDone={(text) => { setFilling(null); copyText(text, filling.name); }} />
        </div>
      ) : (
        <>
          <input className="snippet-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="찾기 (초성도 됩니다)" aria-label="문구 찾기" />
          <div className="group dept-filter" role="group" aria-label="묶음">
            <button type="button" className="small" aria-pressed={!group} onClick={() => setGroup('')}>전체</button>
            {groups.map((g) => <button type="button" key={g} className="small" aria-pressed={group === g} onClick={() => setGroup(g)}>{g}</button>)}
          </div>
          <ul className="scroll snippet-list">
            {shown.map((item) => (
              <li key={item.id} className="card">
                <div className="snippet-head">
                  <b className="one-line">{item.file ? '📄 ' : ''}{item.name}</b>
                  {(() => {
                    const n = appState?.phrases && PHRASE_NUMS.find((k) => appState.phrases.keys[k] === item.id);
                    return n ? <span className="chip phrase-key" title="이 키를 누르면 쓰던 칸에 바로 넣습니다">{prettyKey(`${appState.phrases.mod}+${n}`)}</span> : null;
                  })()}
                  <span className="chip dept">{item.group}</span>
                </div>
                <p className="snippet-preview" title={item.file ?? item.body}>{item.file ?? item.body.split('\n').slice(0, 2).join(' / ')}</p>
                <div className="actions">
                  <button type="button" className="small primary" onClick={() => use(item)}>{item.file ? '사본 만들어 열기' : blanks(item.body).length ? '채워서 복사' : '복사'}</button>
                  <button type="button" className="link" onClick={() => setEditing(item)}>고치기</button>
                  <button type="button" className="link muted end" onClick={() => remove(item)}>지우기</button>
                </div>
              </li>
            ))}
            {shown.length === 0 && <p className="quiet">맞는 문구가 없습니다.</p>}
          </ul>
        </>
      )}
      {!editing && !filling && (
        <footer className="side-foot">
          <div className="two">
            <button type="button" onClick={() => setEditing({ new: true, kind: 'text' })}>새 문구</button>
            <button type="button" onClick={() => setEditing({ new: true, kind: 'file' })}>한글 양식 파일 추가</button>
          </div>
          <p className="quiet">{appState?.snippetKey === false ? '문구 상자 키는 설정에서 꺼 두었습니다. 작업 표시줄 아이콘 메뉴의 ‘문구 상자’로 열 수 있습니다.' : <>어느 프로그램에서든 <kbd>{keyText(appState, 'snippets')}</kbd>를 누르면 문구 상자가 떠서, 고르면 쓰던 칸에 바로 붙여 넣습니다.</>}</p>
        </footer>
      )}
    </div>
  );
}
