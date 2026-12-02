import { useEffect, useState } from 'react';

// 발표 자료로 만들 수 있는 문서(electron/doc-text.cjs와 같게)
const DOC = /\.(hwp|hwpx|docx|pptx|xlsx|pdf|txt|md|csv)$/i;
export const isDoc = (name) => DOC.test(String(name ?? ''));

// '발표 자료로 만들기' 단추. 누르면 무엇으로 만들지(글·문서) 고르고, AI로 정리할지 AI 없이 할지 고른다.
// sources: [{ key, label, doc }] 처음부터 정해진 재료, loadSources(): 열 때 찾아올 재료(쪽지의 받은 파일 등)
// onMake(ai, source) → 성공하면 true
export default function SlideMaker({ hasKey, onMake, label = '발표 자료로 만들기', small = false, disabled = false, sources: given = null, loadSources = null, startOpen = false, onCancel = null }) {
  const [open, setOpen] = useState(startOpen);
  const [busy, setBusy] = useState(false);
  const [sources, setSources] = useState(given);
  const [chosen, setChosen] = useState(given?.find((s) => s.doc)?.key ?? given?.[0]?.key ?? null);

  useEffect(() => {
    if (!open || !loadSources) return undefined;
    let live = true;
    loadSources().then((list) => {
      if (!live || !list?.length) return;
      setSources(list);
      setChosen((old) => (list.some((s) => s.key === old) ? old : (list.find((s) => s.doc) ?? list[0]).key));
    });
    return () => { live = false; };
  }, [open, loadSources]);

  async function run(ai) {
    setBusy(true);
    const ok = await onMake(ai, sources?.find((s) => s.key === chosen) ?? null);
    setBusy(false);
    if (ok) { setOpen(false); onCancel?.(); }
  }
  const close = () => { setOpen(false); onCancel?.(); };

  if (!open) {
    return <button type="button" className={small ? 'small' : undefined} disabled={disabled} title="HTML 발표 자료(슬라이드)를 만들어 브라우저로 엽니다" onClick={() => setOpen(true)}>{label}</button>;
  }
  const picked = sources?.find((s) => s.key === chosen);
  const what = picked?.doc || picked?.key === 'pick' ? '문서' : '글';
  return (
    <div className="slide-maker card">
      <p className="quiet">{busy ? '발표 자료를 만드는 중입니다…' : 'HTML 발표 자료를 만들어 브라우저로 엽니다. ← →로 넘기고 Ctrl + P로 인쇄할 수 있습니다.'}</p>
      {sources?.length > 1 && (
        <fieldset className="slide-src" disabled={busy}>
          <legend>무엇으로 만들까요?</legend>
          {sources.map((s) => (
            <label key={s.key} title={s.title ?? s.label}>
              <input type="radio" name="slide-src" checked={chosen === s.key} onChange={() => setChosen(s.key)} />
              <span className="one-line">{s.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="actions">
        <button type="button" className="small primary" disabled={busy || !hasKey} title={hasKey ? `누르면 고른 ${what}가 Google(Gemini)로 전송됩니다` : '설정에서 Gemini API 키를 넣으면 쓸 수 있습니다'} onClick={() => run(true)}>AI로 정리</button>
        <button type="button" className="small" disabled={busy} onClick={() => run(false)}>AI 없이</button>
        <button type="button" className="small" disabled={busy} onClick={close}>취소</button>
      </div>
      <p className="quiet">{hasKey ? `AI로 정리하면 고른 ${what}가 Google(Gemini)로 전송됩니다. AI 없이는 ${what === '문서' ? '문서의 번호(1., 가., □ 등)를 따라 장을 나눠' : '글을 줄 단위로 나눠'} 그대로 만듭니다.` : `AI로 정리하려면 설정에서 Gemini API 키를 넣으세요. 지금은 AI 없이 ${what === '문서' ? '문서의 번호를 따라 장을 나눠' : '글을 줄 단위로 나눠'} 만들 수 있습니다.`}</p>
    </div>
  );
}
