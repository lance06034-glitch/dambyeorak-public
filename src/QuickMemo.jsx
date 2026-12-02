import { useEffect, useRef, useState } from 'react';

const board = window.board;
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// 쓰던 글은 창 밖에 둔다. 오래 숨어 있던 메모 창은 메모리를 돌려주려고 없어지는데, 다시 열면 그대로 이어 쓴다.
const DRAFT_KEY = 'wall.memoDraft';
function readDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (d && typeof d.text === 'string' && d.text.trim() && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) return d;
  } catch {
    // 깨졌으면 새로 쓴다.
  }
  return null;
}
function writeDraft(text, date) {
  try {
    if (text.trim()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, date }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // 저장 공간이 없어도 메모는 쓸 수 있다.
  }
}

// 빠른 메모 창: 적고 Ctrl + Enter를 누르면 기록으로 저장된다. Esc로 닫으면 쓰던 글은 다음에 그대로 있다.
export default function QuickMemo() {
  const [text, setText] = useState(() => readDraft()?.text ?? '');
  const [date, setDate] = useState(() => readDraft()?.date ?? todayKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef(null);
  const textRef = useRef(text);
  textRef.current = text;
  const today = todayKey();
  useEffect(() => { writeDraft(text, date); }, [text, date]);

  useEffect(() => {
    document.title = '담벼락 빠른 메모';
    const off = board.onMemoOpen(() => {
      setError('');
      if (!textRef.current.trim()) setDate(todayKey()); // 비어 있으면 날짜는 늘 오늘부터
      setTimeout(() => box.current?.focus(), 0);
    });
    box.current?.focus();
    return off;
  }, []);

  async function save() {
    if (busy) return;
    if (!text.trim()) {
      setError('적을 내용을 먼저 써 주세요.');
      return;
    }
    setBusy(true);
    const res = await board.saveMemo({ text, date });
    setBusy(false);
    if (res.ok) {
      setText('');
      setDate(todayKey());
      setError('');
    } else setError(res.message);
  }

  const close = () => board.closeMemo();

  return (
    <div
      className="memo"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          save();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
    >
      <header className="memo-bar">
        <span className="memo-title">빠른 메모</span>
        <label className="memo-date" title="저장할 날짜">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayKey())} />
          {date === today && <span>오늘</span>}
        </label>
        <button type="button" className="small" aria-label="닫기" title="닫기 (Esc) · 쓰던 글은 남습니다" onClick={close}>×</button>
      </header>
      <textarea
        ref={box}
        value={text}
        onChange={(e) => { setText(e.target.value); if (error) setError(''); }}
        placeholder="적을 내용을 쓰세요. 첫 줄이 제목이 됩니다."
        spellCheck={false}
        aria-label="메모 내용"
      />
      {error && <p className="memo-error" role="alert">{error}</p>}
      <footer className="memo-foot">
        <span className="quiet"><kbd>Ctrl + Enter</kbd> 저장 · <kbd>Esc</kbd> 닫기</span>
        <button type="button" className="primary" disabled={busy || !text.trim()} onClick={save}>저장</button>
      </footer>
    </div>
  );
}
