import { useEffect, useState } from 'react';
import { describe, earlierTaker, isConditional, KINDS, levelLabel, LEVELS, levelsOf, placeChoices, PRESETS } from './boxPresets.mjs';

const GROUPS = [['folder', '폴더별'], ['kind', '종류별'], ['date', '날짜별']];
const board = window.board;

const draftOf = (box, preset) => {
  const p = preset?.set ?? {};
  return {
    name: box?.name ?? preset?.name ?? '',
    outside: preset?.outside ?? null,
    renameFolder: true,
    kinds: box?.rules.kinds ?? p.kinds ?? [],
    exts: (box?.rules.exts ?? []).join(', '),
    include: (box?.rules.include ?? []).join(', '),
    exclude: (box?.rules.exclude ?? []).join(', '),
    days: box?.rules.days || '',
    sub: box?.rules.sub ?? true,
    place: box?.place ?? p.place ?? 'none',
    pattern: box?.pattern ?? '',
    datePrefix: box?.datePrefix ?? false,
    auto: box?.auto ?? p.auto ?? false,
    group: box?.group ?? p.group ?? 'folder',
  };
};

const settingsOf = (d) => ({
  rules: { kinds: d.kinds, exts: d.exts, include: d.include, exclude: d.exclude, days: Number(d.days) || 0, sub: d.sub },
  place: d.place,
  pattern: d.place === 'custom' ? d.pattern : '',
  datePrefix: d.datePrefix,
  auto: d.auto && Boolean(isConditional(d)),
  group: d.group,
});

// Esc는 파일함 전체가 아니라 지금 화면만 닫는다.
function useEscape(onEscape) {
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      onEscape();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onEscape]);
}

// 새로 만들 때 먼저 예시를 고르는 화면
export function BoxStart({ call, onPick, onCancel }) {
  useEscape(onCancel);
  async function link() {
    const res = await call('chooseBoxFolder');
    if (res?.value) onPick({ key: 'link', name: res.value.split(/[\\/]/).filter(Boolean).pop() || '', outside: res.value, set: {} });
  }
  return (
    <div className="side-body">
      <header className="side-head">
        <h2>어떤 파일함을 만들까요?</h2>
        <button type="button" onClick={onCancel}>취소</button>
      </header>
      <div className="scroll presets">
        {PRESETS.map((p) => (
          <button type="button" key={p.key} className="preset" onClick={() => onPick(p)}>
            <b>{p.title}</b>
            <span className="quiet">{p.text}</span>
          </button>
        ))}
        <button type="button" className="preset" onClick={link}>
          <b>이미 있는 폴더 보기</b>
          <span className="quiet">쓰던 폴더를 골라 담벼락에서 봅니다. 파일은 옮기지 않습니다.</span>
        </button>
      </div>
      <p className="quiet small-text">고른 다음에 이름과 규칙을 바꿀 수 있습니다.</p>
    </div>
  );
}

// 파일 이름을 넣어 보면 어떻게 되는지 알려 준다.
function TryIt({ d }) {
  const [name, setName] = useState('');
  const [result, setResult] = useState(null);
  const settings = JSON.stringify(settingsOf(d));
  useEffect(() => {
    if (!name.trim()) {
      setResult(null);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(async () => {
      const r = await board.tryBox(JSON.parse(settings), name);
      if (live) setResult(r.ok ? r.value : { error: r.message });
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [name, settings]);

  return (
    <div className="try">
      <label>
        시험해 보기: 파일 이름을 적어 보세요
        <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="예: 2학기 공모전 요강.pdf" />
      </label>
      {result && (
        <p className={result.error || !result.visible ? 'result no' : 'result yes'} role="status">
          {result.error ?? (result.visible
            ? <>✓ 보입니다 <span>놓일 곳: {result.path}</span>{settingsOf(d).auto && <span>담벼락에 놓으면 {result.takes ? '알아서 받습니다' : '알아서 받지 않습니다'}</span>}</>
            : <>✕ 목록에서 숨겨집니다 <span>이유: {result.why}</span></>)}
        </p>
      )}
    </div>
  );
}

// 누르기만 하면 되는 폴더 순서 정하기
function Levels({ pattern, onChange }) {
  const [own, setOwn] = useState('');
  const levels = levelsOf(pattern);
  const add = (level) => { if (level && levels.length < 6) onChange([...levels, level].join('/')); };
  return (
    <div className="levels">
      <p className="small-left">왼쪽부터 차례로 폴더 안에 폴더를 만듭니다. 누르면 빠집니다.</p>
      <div className="kinds">
        {levels.length === 0 && <span className="quiet small-left">아래에서 골라 주세요.</span>}
        {levels.map((l, i) => (
          <button type="button" key={`${i}-${l}`} className="small" title="빼기" onClick={() => onChange(levels.filter((_x, j) => j !== i).join('/'))}>{i > 0 ? '› ' : ''}{levelLabel(l)} ✕</button>
        ))}
      </div>
      <div className="kinds">
        {LEVELS.map(([v, label]) => <button type="button" key={v} className="small add" disabled={levels.length >= 6} onClick={() => add(v)}>+ {label}</button>)}
      </div>
      <div className="box-tools">
        <input value={own} maxLength={40} aria-label="직접 정한 폴더 이름" placeholder="직접 정한 폴더 이름" onChange={(e) => setOwn(e.target.value.replace(/[{}\\/]/g, ''))} />
        <button type="button" className="small" disabled={!own.trim() || levels.length >= 6} onClick={() => { add(own.trim()); setOwn(''); }}>넣기</button>
      </div>
    </div>
  );
}

// 파일함의 이름과 규칙을 정하는 화면. 쉬운 질문 세 개가 먼저이고, 자세한 규칙은 접어 둔다.
export default function BoxForm({ box, preset, boxes, first, last, call, onSave, onCancel, onRemove, onMove }) {
  const [d, setD] = useState(() => draftOf(box, preset));
  const [busy, setBusy] = useState(false);
  const set = (patch) => setD((old) => ({ ...old, ...patch }));
  const toggle = (k) => set({ kinds: d.kinds.includes(k) ? d.kinds.filter((x) => x !== k) : [...d.kinds, k] });
  useEscape(onCancel);

  async function submit(e) {
    e.preventDefault();
    if (busy || !d.name.trim()) return;
    setBusy(true);
    const ok = await onSave({ name: d.name, ...(box ? { renameFolder: d.renameFolder && !box.outside && !box.fixed } : { outside: d.outside }), ...settingsOf(d) });
    if (!ok) setBusy(false);
  }

  const places = placeChoices();
  const conditional = Boolean(isConditional(d));
  const at = box ? boxes.findIndex((b) => b.id === box.id) : boxes.length;
  const taker = d.auto && conditional ? earlierTaker(d, boxes.slice(0, at)) : null;
  // 자세한 규칙을 이미 쓰고 있으면 펼쳐 둔다.
  const [detail] = useState(() => Boolean(d.exts || d.include || d.exclude || d.days || !d.sub || d.datePrefix || !places.find((p) => p.value === d.place)?.basic));
  return (
    <form className="side-body" onSubmit={submit}>
      <header className="side-head"><h2>{box ? '파일함 바꾸기' : '새 파일함'}</h2></header>
      <div className="scroll form box-form">
        <label>
          이름
          <input autoFocus required maxLength={40} value={d.name} onFocus={(e) => { if (!box) e.target.select(); }} onChange={(e) => set({ name: e.target.value })} placeholder="예: 수업 자료" />
        </label>
        {(box || d.outside) && <p className="path">{box?.path ?? d.outside}</p>}
        {box && !box.outside && !box.fixed && (
          <label className="check"><input type="checkbox" checked={d.renameFolder} onChange={(e) => set({ renameFolder: e.target.checked })} /> 이름을 바꾸면 폴더 이름도 함께 바꾸기</label>
        )}

        <fieldset>
          <legend>1. 어떤 파일을 모을까요?</legend>
          <div className="kinds" role="group" aria-label="모을 파일">
            <button type="button" className="small" aria-pressed={d.kinds.length === 0} onClick={() => set({ kinds: [] })}>모든 파일</button>
            {KINDS.map(([k, hint]) => <button type="button" key={k} className="small" title={hint} aria-pressed={d.kinds.includes(k)} onClick={() => toggle(k)}>{k}</button>)}
          </div>
          <p className="quiet small-left">{d.kinds.length === 0 ? '여러 개를 고를 수 있습니다.' : d.kinds.map((k) => `${k}: ${KINDS.find(([n]) => n === k)[1]}`).join(' / ')}</p>
        </fieldset>

        <fieldset>
          <legend>2. 넣을 때 폴더를 나눌까요?</legend>
          {places.filter((p) => p.basic || p.value === d.place).map((p) => (
            <label className="check choice" key={p.value}>
              <input type="radio" name="place" checked={d.place === p.value} onChange={() => set({ place: p.value })} />
              <span>{p.label}<span className="quiet example">{p.example}</span></span>
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend>3. 알아서 받을까요?</legend>
          <label className="check">
            <input type="checkbox" checked={d.auto && conditional} disabled={!conditional} onChange={(e) => set({ auto: e.target.checked })} />
            <span>담벼락에 맞는 파일을 놓으면 여기로 넣기 ⚡</span>
          </label>
          {!conditional && <p className="quiet small-left">모든 파일을 모을 때는 쓸 수 없습니다. 1번에서 종류를 골라 주세요.</p>}
          {taker && <p className="ai-warn">‘{taker.name}’ 파일함이 먼저 받습니다. {box ? '아래에서 이 파일함을 앞으로 옮기면 먼저 받습니다.' : '만든 다음 앞으로 옮기면 먼저 받습니다.'}</p>}
        </fieldset>

        <section className="explain" aria-label="이렇게 됩니다">
          <h3>이렇게 됩니다</h3>
          <dl>
            {describe(d).map(([title, text]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <TryIt d={d} />
        </section>

        <details open={detail}>
          <summary>더 자세한 규칙 (몰라도 됩니다)</summary>
          <div className="form">
            <label>이 말이 들어간 것만 <input value={d.include} onChange={(e) => set({ include: e.target.value })} placeholder="공모전, 2학기 (쉼표로 나누기)" /></label>
            <label>이 말이 들어간 것은 빼기 <input value={d.exclude} onChange={(e) => set({ exclude: e.target.value })} placeholder="임시, 백업" /></label>
            <label>최근 며칠 것만 <input type="number" min="1" max="36500" value={d.days} onChange={(e) => set({ days: e.target.value })} placeholder="비우면 전부" /></label>
            <label>확장자로 고르기 (파일 이름 끝의 점 뒤 글자) <input value={d.exts} onChange={(e) => set({ exts: e.target.value })} placeholder="hwp, pdf" /></label>
            <label className="check"><input type="checkbox" checked={d.sub} onChange={(e) => set({ sub: e.target.checked })} /> 하위 폴더 안의 파일도 보기</label>
            <label className="check"><input type="checkbox" checked={d.datePrefix} onChange={(e) => set({ datePrefix: e.target.checked })} /> 파일 이름 앞에 넣은 날짜 붙이기</label>
            <label>
              폴더 나누기
              <select value={d.place} onChange={(e) => set({ place: e.target.value })}>{places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
            </label>
            {d.place === 'custom' && <Levels pattern={d.pattern} onChange={(pattern) => set({ pattern })} />}
            <label>
              열었을 때 먼저 보기
              <select value={d.group} onChange={(e) => set({ group: e.target.value })}>{GROUPS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
            </label>
          </div>
        </details>

        {box && (
          <div className="actions">
            <button type="button" className="small" disabled={first} onClick={() => onMove(box.id, -1)}>앞으로</button>
            <button type="button" className="small" disabled={last} onClick={() => onMove(box.id, 1)}>뒤로</button>
            {!box.fixed && <button type="button" className="small" onClick={() => onRemove(box)}>이 파일함 없애기</button>}
          </div>
        )}
        {box && !box.fixed && <p className="quiet small-left">없애도 폴더와 파일은 그대로 남습니다.</p>}
      </div>
      <footer className="side-foot">
        <div className="two">
          <button type="submit" className="primary" disabled={busy || !d.name.trim()}>{box ? '저장' : '만들기'}</button>
          <button type="button" onClick={onCancel}>{box ? '취소' : '뒤로'}</button>
        </div>
      </footer>
    </form>
  );
}
