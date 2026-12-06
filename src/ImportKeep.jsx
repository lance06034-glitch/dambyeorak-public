// 학사일정·당번표를 다시 넣을 때: 담벼락에서 직접 고친 일정과 지운 일정을 그대로 둘지 고르는 줄과 알림 말

// preview: { replacing, edited, dismissed } — 고친 것·지운 것이 없으면 아무것도 보이지 않는다.
export function KeepEdits({ preview, keep, onChange }) {
  const edited = preview?.edited ?? 0;
  const dismissed = preview?.dismissed ?? 0;
  if (!edited && !dismissed) return null;
  const what = [edited && `직접 고친 ${edited}건`, dismissed && `지운 ${dismissed}건`].filter(Boolean).join(', ');
  return (
    <label className="check keep-edits">
      <input type="checkbox" checked={keep} onChange={(e) => onChange(e.target.checked)} />
      <span>담벼락에서 {what}은 그대로 두기 <span className="quiet">(끄면 문서대로 모두 다시 넣습니다)</span></span>
    </label>
  );
}

// 미리 보기의 한 줄이 '그대로 두기'로 넣지 않을 줄인지(직접 고친 일정의 원래 줄, 지운 일정)
export const heldSet = (preview, keep) => new Set(keep ? preview?.heldKeys ?? [] : []);
export const rowKey = (e) => `${e.date}|${e.time ?? ''}|${e.title}`;

// 넣은 뒤 알림 말의 괄호 안: '전에 넣은 3건은 바꿈, 직접 고친 1건은 그대로 둠, …'
export function importedNote({ removed = 0, kept = 0, skipped = 0 }) {
  const parts = [removed && `전에 넣은 ${removed}건은 바꿈`, kept && `직접 고친 ${kept}건은 그대로 둠`, skipped && `고치거나 지운 일정에 해당하는 ${skipped}건은 넣지 않음`].filter(Boolean);
  return parts.length ? `(${parts.join(', ')})` : '';
}
