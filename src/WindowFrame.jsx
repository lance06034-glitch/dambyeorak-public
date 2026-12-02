import { appKey } from './keys.mjs';
const board = window.board;

// 최소화 · 최대화 · 닫기
export function WindowButtons({ maximized, pinned, onMinimize, onMaximize, onClose }) {
  const hint = pinned ? `숨기기 (${appKey('hide')})` : '작업 표시줄로 내리기';
  const maxHint = maximized ? '원래 크기로' : '화면에 꽉 채우기';
  return (
    <div className="win-buttons">
      <button type="button" aria-label={hint} title={hint} onClick={onMinimize}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8" /></svg>
      </button>
      <button type="button" disabled={pinned} aria-label={maxHint} title={pinned ? '고정을 끄면 크기를 바꿀 수 있습니다' : `${maxHint} (${appKey('maximize')})`} onClick={onMaximize}>
        {maximized ? (
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4h6v6H2zM4 4V2h6v6H8" /></svg>
        ) : (
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2h8v8H2z" /></svg>
        )}
      </button>
      <button type="button" className="close" aria-label="담벼락 닫기" title={`담벼락 닫기 (${appKey('quit')})`} onClick={onClose}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" /></svg>
      </button>
    </div>
  );
}

const EDGES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

// 창 가장자리와 모서리 어디서든 끌어서 크기를 바꾼다.
export function ResizeGrips() {
  function start(edge, e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    board.gripStart(edge);
    const end = () => {
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      el.removeEventListener('lostpointercapture', end);
      board.gripEnd();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }
  return EDGES.map((edge) => <div key={edge} className={`grip ${edge}`} aria-hidden="true" onPointerDown={(e) => start(edge, e)} />);
}

// 담벼락과 달력, 달력과 임박 일정 사이를 끌어서 나누는 막대
export function Splitter({ direction, label, value, min, max, step, onChange, onReset, fromPointer }) {
  const vertical = direction === 'vertical';
  function start(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => onChange(fromPointer(ev));
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  function key(e) {
    const less = vertical ? 'ArrowLeft' : 'ArrowDown';
    const more = vertical ? 'ArrowRight' : 'ArrowUp';
    if (e.key !== less && e.key !== more) return;
    e.preventDefault();
    e.stopPropagation(); // 달력의 날짜 이동과 겹치지 않게
    onChange(value + (e.key === more ? step : -step));
  }
  return (
    <div
      className={`splitter ${direction}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={direction}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      title={`${label}: 끌어서 조절, 두 번 눌러 처음 크기로`}
      onPointerDown={start}
      onDoubleClick={onReset}
      onKeyDown={key}
    />
  );
}
