// 앱 안에서 끌어서 옮기기. 다른 프로그램이나 다른 창에는 아무것도 넘기지 않는다.
const TYPE = `application/x-wall-${Math.random().toString(36).slice(2)}`; // 창마다 다르다.
let current = null; // 지금 끌고 있는 것 { kind, ... }

// 끌 수 있는 것에 붙인다. item.kind: 'event' | 'note' | 'link' | 'file'
export function dragSource(item) {
  return {
    draggable: true,
    onDragStart: (e) => {
      e.stopPropagation();
      current = item;
      window.dispatchEvent(new CustomEvent('wall-drag', { detail: item })); // 치우기 칸을 띄운다.
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(TYPE, '1');
      const el = e.currentTarget;
      setTimeout(() => el.setAttribute('data-dragging', ''), 0); // 끌리는 그림을 만든 뒤에 흐리게 한다.
    },
    onDragEnd: (e) => {
      current = null;
      window.dispatchEvent(new CustomEvent('wall-drag', { detail: null }));
      e.currentTarget.removeAttribute('data-dragging');
    },
  };
}

// 이 창에서 끌고 있는, 받을 수 있는 것. 아니면 null
export function dragged(e, ...kinds) {
  return e.dataTransfer.types.includes(TYPE) && current && kinds.includes(current.kind) ? current : null;
}

export const leaving = (e) => !e.currentTarget.contains(e.relatedTarget);

// 다른 프로그램(쿨메신저 쪽지, 메모장, 웹 페이지 등)에서 긁어 끌고 온 글.
// 이 창 안에서 글을 긁어 끄는 것은 받지 않는다(잘못 놓아 글이 생기지 않게).
let inside = false;
if (typeof window !== 'undefined') {
  window.addEventListener('dragstart', () => { inside = true; }, true);
  window.addEventListener('dragend', () => { inside = false; }, true);
  window.addEventListener('drop', () => { inside = false; }); // 놓을 곳이 먼저 받은 뒤
  window.addEventListener('pointerdown', () => { inside = false; }, true); // dragend를 못 받았을 때
}

export function outsideText(e) {
  const types = [...(e.dataTransfer?.types ?? [])];
  return !inside && !types.includes(TYPE) && !types.includes('Files') && (types.includes('text/plain') || types.includes('text/html'));
}

// 끌고 온 글. 보통 글이 없으면 HTML에서 글만 꺼낸다.
export function textFromDrop(plain, html) {
  const text = String(plain ?? '');
  if (text.trim()) return text.replace(/\r\n?/g, '\n');
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const droppedText = (dt) => textFromDrop(dt.getData('text/plain'), dt.getData('text/html'));

// from번째 것을 over번째 것의 앞(또는 뒤)에 놓을 때의 새 자리
export function landing(from, over, after) {
  const to = over + (after ? 1 : 0);
  return from < to ? to - 1 : to;
}
