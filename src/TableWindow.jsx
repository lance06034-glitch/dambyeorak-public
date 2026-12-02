import { useCallback, useEffect, useRef, useState } from 'react';
import { columnTotals, numberOf, MAX_COLS, MAX_ROWS } from './csv.mjs';
import { parseBudget, budgetRow } from './budget-parse.mjs';

const NAMES = { date: '날짜', project: '사업명', subject: '예산 과목', item: '내용', amount: '품의액', spent: '지출액', memo: '메모' };
const todayText = () => { const d = new Date(); return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`; };

const board = window.board;
const blankRow = (width) => Array(width).fill('');
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const W_MIN = 60;
const W_MAX = 800;
const W_AUTO = 340; // 처음 열 너비를 내용에 맞출 때 가장 넓게
const widthKey = (id) => `wall.table.widths.${id}`;
const MONEY_HEAD = /액|금액|원$/; // 품의액·지출액·금액 열은 숫자를 48,000 꼴로

let measure = null;
function textWidth(texts, bold = false) {
  measure ??= document.createElement('canvas').getContext('2d');
  measure.font = `${bold ? 600 : 400} 13px ${getComputedStyle(document.body).fontFamily}`;
  let w = 0;
  for (const t of texts) for (const line of String(t ?? '').split('\n')) w = Math.max(w, measure.measureText(line).width);
  return w;
}
// 머리줄은 글자 + 양옆 여백 + 지우기(✕) 자리, 값 칸은 글자 + 양옆 여백
const fitWidth = (rows, c, max) => clamp(Math.ceil(Math.max(textWidth([rows[0]?.[c]], true) + 46, textWidth(rows.slice(1).map((r) => r[c])) + 24)), 70, max);
const fitAll = (rows, max = W_AUTO) => (rows[0] ?? []).map((_, c) => fitWidth(rows, c, max));

// 즐겨찾기·책등의 CSV(예산 장부 등)를 담벼락 안 표로 보고 고친다. 엑셀처럼 칸을 골라 고치고, 고치면 잠시 뒤 저절로 저장한다.
export default function TableWindow({ id }) {
  const [info, setInfo] = useState(null); // { name, path }
  const [rows, setRowsRaw] = useState(null);
  const [widths, setWidths] = useState(null);
  const [sel, setSel] = useState({ r: 1, c: 0 });
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState({ text: '여는 중…' });
  const [note, setNote] = useState(null); // 제목 옆에 잠깐 보이는 한 줄 알림
  const latest = useRef(null);
  const saved = useRef(null);
  const timer = useRef(null);
  const history = useRef([]);
  const editor = useRef(null);
  const scroller = useRef(null);
  const commitRef = useRef(() => {}); // 창을 떠나거나 닫을 때 쓰던 칸을 먼저 넣는다
  latest.current = rows;

  const say = useCallback((text, options = {}) => setNote({ text, key: Date.now(), ...options }), []);
  useEffect(() => {
    if (!note) return undefined;
    const t = setTimeout(() => setNote(null), note.action ? 5000 : 3000);
    return () => clearTimeout(t);
  }, [note]);

  // 표를 바꾸면 되돌리기(Ctrl + Z)용으로 바로 앞 모양을 남긴다.
  const change = useCallback((fn) => setRowsRaw((old) => {
    const next = typeof fn === 'function' ? fn(old) : fn;
    if (next !== old) {
      history.current.push(old);
      if (history.current.length > 100) history.current.shift();
    }
    return next;
  }), []);

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    const now = latest.current;
    if (!now || now === saved.current) return true;
    setStatus({ text: '저장하는 중…' });
    const res = await board.writeTable(id, now);
    if (!res.ok) { setStatus({ text: res.message, bad: true }); return false; }
    saved.current = now;
    if (latest.current === now) setStatus({ text: `저장했습니다 (${new Date(res.value.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })})` });
    return true;
  }, [id]);

  useEffect(() => {
    (async () => {
      const res = await board.readTable(id);
      if (!res.ok) { setStatus({ text: res.message, bad: true }); return; }
      const loaded = res.value.rows.length ? res.value.rows : [['날짜', '내용', '금액']];
      setInfo({ name: res.value.name, path: res.value.path });
      document.title = `${res.value.name} - 담벼락`;
      saved.current = res.value.rows.length ? loaded : null;
      let kept = null;
      try { kept = JSON.parse(localStorage.getItem(widthKey(id)) ?? 'null'); } catch { kept = null; }
      setWidths(Array.isArray(kept) && kept.length === loaded[0].length ? kept : fitAll(loaded));
      setRowsRaw(loaded);
      setSel({ r: loaded.length > 1 ? 1 : 0, c: 0 });
      setStatus({ text: '두 번 누르거나 바로 입력해 고칩니다 · 저절로 저장' });
    })();
  }, [id]);
  useEffect(() => { if (widths) localStorage.setItem(widthKey(id), JSON.stringify(widths)); }, [id, widths]);

  // 고친 뒤 0.5초, 창을 떠날 때, 닫기 직전에 저장한다.
  useEffect(() => {
    if (!rows || rows === saved.current) return undefined;
    setStatus({ text: '고치는 중…' });
    timer.current = setTimeout(save, 500);
    return () => clearTimeout(timer.current);
  }, [rows, save]);
  useEffect(() => {
    const settle = () => new Promise((done) => setTimeout(done, 60));
    const flush = async () => { commitRef.current(); await settle(); save(); };
    window.addEventListener('blur', flush);
    const off = board.onTableFlush(async () => { commitRef.current(); await settle(); await save(); board.tableSaved(id); });
    return () => { window.removeEventListener('blur', flush); off(); };
  }, [id, save]);

  // 고른 칸으로 글쇠 입력을 받는다(한글 입력도 그 칸의 숨은 입력 칸으로 바로 들어간다).
  useEffect(() => {
    if (!rows || editing) return;
    const el = editor.current;
    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
    el?.closest('td, th')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel, editing, rows]);

  if (!rows) return <div className="table-page"><p className={status.bad ? 'bad-text' : 'quiet'}>{status.text}</p></div>;

  const width = rows[0].length;
  const ws = Array.from({ length: width }, (_, c) => widths?.[c] ?? 110);
  const totals = columnTotals(rows);
  const money = rows[0].map((h, c) => totals[c] !== null || MONEY_HEAD.test(String(h)));
  const r = clamp(sel.r, 0, rows.length - 1);
  const c = clamp(sel.c, 0, width - 1);

  const withCell = (rr, cc, value) => rows.map((row, i) => (i === rr ? row.map((v, j) => (j === cc ? value : v)) : row));
  // 넣은 글이 칸보다 넓으면 그 열을 글에 맞게 넓힌다(좁히지는 않고, 340px까지. 그보다 긴 글은 칸 안에서 줄바꿈).
  //   방금 넣은 칸만 보고 정하므로, 사용자가 좁혀 둔 열이 다른 줄의 긴 글 때문에 다시 넓어지지는 않는다.
  const growTo = (cells) => setWidths((old) => {
    const n = [...(old ?? ws)];
    let grew = false;
    for (const { rr, cc, text } of cells) {
      while (n.length <= cc) n.push(110);
      if (!text) continue;
      const want = clamp(Math.ceil(textWidth([text], rr === 0) + (rr === 0 ? 46 : 24)), 70, W_AUTO);
      if (want > n[cc]) { n[cc] = want; grew = true; }
    }
    return grew ? n : old;
  });
  const setCell = (rr, cc, value) => { change(withCell(rr, cc, value)); growTo([{ rr, cc, text: value }]); };
  const autosize = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };

  function commit() {
    const el = editor.current;
    if (!editing || !el) return;
    let v = el.value;
    if (r > 0 && money[c] && v.trim() && numberOf(v) !== null) v = numberOf(v).toLocaleString('ko-KR');
    if (v !== rows[r][c]) setCell(r, c, v);
    setEditing(false);
  }
  commitRef.current = commit;
  function cancel() {
    if (editor.current) editor.current.value = '';
    setEditing(false);
  }
  function startEdit() {
    const el = editor.current;
    if (!el) return;
    el.value = rows[r][c];
    setEditing(true);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(el.value.length, el.value.length); autosize(el); });
  }
  // 칸 옮기기. grow: 마지막 줄에서 아래로 가면 새 줄을 만든다.
  function move(dr, dc, grow = false) {
    let nr = r + dr;
    let nc = c + dc;
    if (dc && nc >= width) { nc = 0; nr = r + 1; }
    if (dc && nc < 0) { nc = width - 1; nr = r - 1; }
    if (grow && nr > rows.length - 1 && rows.length < MAX_ROWS) change((old) => [...old, blankRow(old[0].length)]);
    setSel({ r: clamp(nr, 0, grow ? rows.length : rows.length - 1), c: clamp(nc, 0, width - 1) });
  }
  function select(nr, nc) {
    if (editing) commit();
    setSel({ r: nr, c: nc });
  }
  function undo() {
    const prev = history.current.pop();
    if (prev) { setRowsRaw(prev); say('되돌렸습니다.'); } else say('더 되돌릴 것이 없습니다.');
  }
  // 엑셀에서 복사한 여러 칸(탭·줄바꿈)은 고른 칸부터 차례로 채운다.
  function pasteGrid(text) {
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const out = rows.map((row) => [...row]);
    const needCols = Math.min(MAX_COLS, Math.max(out[0].length, c + Math.max(...lines.map((l) => l.length))));
    for (const row of out) while (row.length < needCols) row.push(row === out[0] ? `열 ${row.length + 1}` : '');
    lines.forEach((cells, i) => {
      const rr = r + i;
      if (rr >= MAX_ROWS) return;
      while (out.length <= rr) out.push(blankRow(needCols));
      cells.forEach((v, j) => { if (c + j < needCols) out[rr][c + j] = v; });
    });
    change(out);
    growTo(lines.flatMap((cells, i) => cells.map((text, j) => ({ rr: r + i, cc: c + j, text }))).filter((x) => x.cc < needCols && x.rr < MAX_ROWS));
    say(`${lines.length}줄 붙여 넣었습니다.`, { action: { label: '되돌리기', run: undo } });
  }

  function onKey(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (editing) {
      if (e.key === 'Enter' && e.altKey) {
        e.preventDefault();
        const el = e.currentTarget;
        const at = el.selectionStart;
        el.value = `${el.value.slice(0, at)}\n${el.value.slice(el.selectionEnd)}`;
        el.setSelectionRange(at + 1, at + 1);
        autosize(el);
      } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commit(); move(1, 0, true); }
      else if (e.key === 'Tab') { e.preventDefault(); commit(); move(0, e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
      return;
    }
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (step) { e.preventDefault(); move(...step); }
    else if (e.key === 'Tab') { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (rows[r][c]) setCell(r, c, ''); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  }
  // 고르기만 한 칸에 글자를 치면(한글 포함) 그 글자로 새로 쓰기 시작한다.
  const beginTyping = () => { if (!editing) setEditing(true); };

  const addRow = (at = rows.length) => {
    if (rows.length >= MAX_ROWS) return say(`줄은 ${MAX_ROWS}개까지 됩니다.`, { tone: 'bad' });
    change((old) => [...old.slice(0, at), blankRow(width), ...old.slice(at)]);
    setEditing(false);
    setSel({ r: at, c: 0 });
  };
  const addCol = () => {
    if (width >= MAX_COLS) return say(`열은 ${MAX_COLS}개까지 됩니다.`, { tone: 'bad' });
    change((old) => old.map((row, i) => [...row, i === 0 ? `열 ${width + 1}` : '']));
    setWidths((old) => [...(old ?? ws), 110]);
  };
  const removeRow = (rr) => {
    change((old) => old.filter((_, i) => i !== rr));
    say('줄을 지웠습니다.', { action: { label: '되돌리기', run: undo } });
  };
  const removeCol = (cc) => {
    if (width <= 1) return;
    const name = rows[0][cc];
    change((old) => old.map((row) => row.filter((_, j) => j !== cc)));
    setWidths((old) => (old ?? ws).filter((_, j) => j !== cc));
    say(`‘${name || `${cc + 1}번째`}’ 열을 지웠습니다.`, { action: { label: '되돌리기', run: () => { undo(); setWidths((old) => { const n = [...(old ?? ws)]; n.splice(cc, 0, 110); return n; }); } } });
  };
  // 열 너비: 머리줄 오른쪽 경계를 끌어 조절, 두 번 누르면 내용에 맞춘다.
  const startResize = (e, cc) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const startX = e.clientX;
    const startW = ws[cc];
    el.setPointerCapture(e.pointerId);
    const onMove = (ev) => setWidths((old) => { const n = [...(old ?? ws)]; while (n.length < width) n.push(110); n[cc] = clamp(Math.round(startW + ev.clientX - startX), W_MIN, W_MAX); return n; });
    const end = () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  // 두 번 누르면 내용에 맞추되, 창 너비 안에 들어가게(그보다 긴 글은 줄바꿈) 한다.
  const fitColumn = (cc) => setWidths((old) => {
    const n = [...(old ?? ws)];
    const others = n.reduce((sum, w, j) => (j === cc ? sum : sum + w), 0);
    const box = scroller.current;
    const inner = box ? box.clientWidth - 28 - 2 : window.innerWidth - 60; // 표 둘레 여백(14px씩)과 테두리를 뺀 너비
    n[cc] = fitWidth(rows, cc, clamp(inner - 36 - 30 - others, 160, W_MAX));
    return n;
  });

  // 복사한 품의 글에서 날짜·사업명·예산 과목·내용·금액·메모를 찾아 맨 아래에 한 줄 넣는다.
  const fromClipboard = async () => {
    const res = await board.readClipboard();
    if (!res.ok) return say(res.message, { tone: 'bad' });
    if (!res.value.trim()) return say('복사한 글이 없습니다. 품의 글을 먼저 복사하세요.', { tone: 'bad' });
    const parsed = parseBudget(res.value, todayText());
    const row = budgetRow(rows[0], parsed);
    if (!row || parsed.found.length === 0) return say('복사한 글에서 금액·사업명을 찾지 못했습니다.', { tone: 'bad' });
    if (rows.length >= MAX_ROWS) return say(`줄은 ${MAX_ROWS}개까지 됩니다.`, { tone: 'bad' });
    const at = rows.length;
    change([...rows, row]);
    growTo(row.map((text, cc) => ({ rr: at, cc, text })));
    setEditing(false);
    setSel({ r: at, c: 0 });
    const got = Object.keys(NAMES).filter((k) => parsed.found.includes(k)).map((k) => NAMES[k]).join('·');
    say(`${at}번째 줄에 넣었습니다(${got}).`, { action: { label: '되돌리기', run: undo } });
  };

  const cell = (rr, cc, v) => {
    const isSel = rr === r && cc === c;
    const Tag = rr === 0 ? 'th' : 'td';
    return (
      <Tag
        key={cc}
        data-cell={`${rr}-${cc}`}
        title={rr === 0 ? v : undefined}
        className={[isSel && 'sel', isSel && editing && 'editing-cell', rr > 0 && money[cc] && 'num', rr > 0 && money[cc] && v.trim() && numberOf(v) === null && 'not-number'].filter(Boolean).join(' ') || undefined}
        onMouseDown={(e) => {
          if (e.target.closest('button, .col-resize') || (isSel && editing)) return;
          e.preventDefault();
          select(rr, cc);
        }}
        onDoubleClick={(e) => { if (!e.target.closest('button, .col-resize') && isSel) startEdit(); }}
      >
        <div className="cell-text">{v || ' '}</div>
        {isSel && (
          <textarea
            key={`${rr}-${cc}`}
            ref={editor}
            className={editing ? 'cell-editor editing' : 'cell-editor'}
            defaultValue=""
            rows={1}
            spellCheck={false}
            aria-label={`${rr === 0 ? '열 이름' : `${rr}번째 줄`} ${rows[0][cc] || `${cc + 1}번째 열`}`}
            onKeyDown={onKey}
            onInput={(e) => { beginTyping(); autosize(e.currentTarget); }}
            onCompositionStart={beginTyping}
            onBlur={() => { if (editing) commit(); }}
            onPaste={(e) => {
              if (editing) return;
              const text = e.clipboardData.getData('text');
              e.preventDefault();
              if (/[\t\n]/.test(text.replace(/\r?\n$/, ''))) pasteGrid(text);
              else setCell(rr, cc, text.replace(/\r?\n$/, ''));
            }}
            onCopy={(e) => { if (!editing) { e.preventDefault(); e.clipboardData.setData('text/plain', rows[rr][cc]); } }}
            onCut={(e) => { if (!editing) { e.preventDefault(); e.clipboardData.setData('text/plain', rows[rr][cc]); setCell(rr, cc, ''); } }}
          />
        )}
        {rr === 0 && (
          <>
            {width > 1 && <button type="button" className="icon col-x" tabIndex={-1} title="이 열 지우기" aria-label={`${v || `${cc + 1}번째`} 열 지우기`} onClick={() => removeCol(cc)}>✕</button>}
            <span className="col-resize" title="끌어서 너비 조절 · 두 번 누르면 내용에 맞추기" onPointerDown={(e) => startResize(e, cc)} onDoubleClick={() => fitColumn(cc)} />
          </>
        )}
      </Tag>
    );
  };
  const totalLabelAt = money.findIndex((m) => !m);
  const tableWidth = 36 + 30 + ws.reduce((a, b) => a + b, 0);

  return (
    <div className="table-page">
      <header className="table-bar">
        <h1 className="one-line" title={info?.path}>{info?.name}</h1>
        {note ? (
          <span className={note.tone === 'bad' ? 'table-status table-note bad-text' : 'table-status table-note'} role="status" key={note.key}>
            {note.text}
            {note.action && <button type="button" className="link" onClick={() => { const { run } = note.action; setNote(null); run(); }}>{note.action.label}</button>}
          </span>
        ) : <span className={status.bad ? 'table-status bad-text' : 'table-status'}>{status.text}</span>}
        <button type="button" className="primary" title="품의 글이나 에듀파인·S2B에서 복사한 내용에서 날짜·사업명·예산 과목·내용·금액을 찾아 한 줄로 넣습니다" onClick={fromClipboard}>클립보드에서 넣기</button>
        <button type="button" onClick={() => addRow()}>줄 추가</button>
        <button type="button" onClick={addCol}>열 추가</button>
        <button type="button" title="모든 열 너비를 내용에 맞춥니다" onClick={() => setWidths(fitAll(rows))}>열 너비 맞추기</button>
        <button type="button" title="같은 파일을 엑셀·한셀로 엽니다" onClick={async () => { if (editing) commit(); await save(); const res = await board.openTableOutside(id); if (!res.ok) say(res.message, { tone: 'bad' }); }}>엑셀로 열기</button>
      </header>
      <p className="table-help">칸을 누르고 바로 입력하거나 두 번 눌러 고칩니다 · Enter 아래로 · Tab 오른쪽 · Alt+Enter 칸 안 줄바꿈 · Esc 취소 · Delete 지우기 · Ctrl+Z 되돌리기 · 엑셀에서 복사한 칸은 그대로 붙여 넣기</p>
      <div className="table-scroll" ref={scroller}>
        <table className="csv-table" style={{ width: tableWidth }}>
          <colgroup>
            <col style={{ width: 36 }} />
            {ws.map((w, cc) => <col key={cc} style={{ width: w }} />)}
            <col style={{ width: 30 }} />
          </colgroup>
          <thead>
            <tr>
              <th className="row-no" aria-hidden="true" />
              {rows[0].map((v, cc) => cell(0, cc, v))}
              <th className="row-tools" aria-hidden="true" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((row, i) => {
              const rr = i + 1;
              return (
                <tr key={rr}>
                  <td className="row-no">{rr}</td>
                  {row.map((v, cc) => cell(rr, cc, v))}
                  <td className="row-tools"><button type="button" className="icon" tabIndex={-1} title="이 줄 지우기" aria-label={`${rr}번째 줄 지우기`} onClick={() => removeRow(rr)}>✕</button></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th className="row-no" />
              {totals.map((t, cc) => (
                <th key={cc} className={t !== null ? 'num' : undefined}>{t !== null ? t.toLocaleString('ko-KR') : cc === totalLabelAt ? '합계' : ''}</th>
              ))}
              <th className="row-tools" />
            </tr>
          </tfoot>
        </table>
        {rows.length === 1 && <p className="quiet table-empty">품의 글을 복사하고 ‘클립보드에서 넣기’를 누르거나, ‘줄 추가’로 직접 적으세요. 금액 열은 아래에 합계가 나옵니다.</p>}
      </div>
    </div>
  );
}
