import { useState } from 'react';
import { LEADS, defaultRemind } from './remind.mjs';
import { appKey } from './keys.mjs';
import { FREQS } from './recur.mjs';

// event가 있으면 그 일정을 고친다. reminders는 설정에서 정한 알림
// 반복 일정을 고칠 때는 반복 전체(시작 날짜 = 반복이 처음 시작한 날)를 고친다.
export default function EventForm({ event = null, date, title = '', time = '', todo = false, noteId = null, reminders, onSubmit, onCancel }) {
  const start = event?.seriesDate ?? event?.date ?? date;
  const span = event?.until && event?.date ? Math.round((new Date(`${event.until}T00:00`) - new Date(`${event.date}T00:00`)) / 86400000) : 0;
  const shift = (key, n) => { const d = new Date(`${key}T00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const [form, setForm] = useState({
    title: event?.title ?? title,
    date: start,
    time: event?.time ?? time ?? '',
    remind: String(event?.remind ?? ''),
    todo: event?.todo ?? todo,
    until: span > 0 ? shift(start, span) : '',
    freq: event?.repeat?.freq ?? '',
    repeatUntil: event?.repeat?.until ?? '',
  });
  const [more, setMore] = useState(Boolean(span > 0 || event?.repeat)); // 여러 날·반복 칸 펼치기
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const timed = Boolean(form.time);
  // 시간을 비우면 '몇 분 전'은 고를 수 없으므로 설정대로 둔다.
  const remind = form.remind === 'off' || (timed && form.remind !== '') ? form.remind : '';
  const badUntil = form.until && form.until <= form.date;
  const badRepeatUntil = form.freq && form.repeatUntil && form.repeatUntil < form.date;

  async function submit(e) {
    e.preventDefault();
    if (busy || !form.title.trim() || !form.date || badUntil || badRepeatUntil) return;
    setBusy(true);
    const value = {
      title: form.title,
      date: form.date,
      time: form.time || null,
      remind: remind === '' ? null : remind === 'off' ? 'off' : Number(remind),
      todo: form.freq ? false : form.todo,
      until: form.until || null,
      repeat: form.freq ? { freq: form.freq, ...(form.repeatUntil ? { until: form.repeatUntil } : {}) } : null,
    };
    const ok = await onSubmit(event ? value : { ...value, noteId });
    if (!ok) setBusy(false);
  }

  return (
    <form className="card form" onSubmit={submit}>
      <label>
        일정 제목
        <input autoFocus required maxLength={100} value={form.title} onChange={set('title')} placeholder="견적 제출 마감" />
      </label>
      <div className="two">
        <label>
          {form.freq ? '반복 시작 날짜' : form.until ? '시작 날짜' : '날짜'}
          <input type="date" required value={form.date} onChange={set('date')} />
        </label>
        <label>
          시간 (선택)
          <input type="time" value={form.time} onChange={set('time')} />
        </label>
      </div>
      {!more ? (
        <button type="button" className="link" onClick={() => setMore(true)}>여러 날·반복 일정으로</button>
      ) : (
        <>
          <div className="two">
            <label>
              끝나는 날 (여러 날이면)
              <input type="date" value={form.until} min={form.date} onChange={set('until')} aria-invalid={badUntil || undefined} />
            </label>
            <label>
              반복
              <select value={form.freq} onChange={set('freq')}>
                <option value="">반복 안 함</option>
                {FREQS.map(([f, label]) => <option key={f} value={f}>{label}</option>)}
              </select>
            </label>
          </div>
          {badUntil && <p className="bad-text">끝나는 날은 시작 날짜보다 뒤여야 합니다.</p>}
          {form.freq && (
            <label>
              반복 끝 (비우면 계속)
              <input type="date" value={form.repeatUntil} min={form.date} onChange={set('repeatUntil')} aria-invalid={badRepeatUntil || undefined} />
            </label>
          )}
          {badRepeatUntil && <p className="bad-text">반복 끝은 시작 날짜와 같거나 뒤여야 합니다.</p>}
          {form.freq === 'monthly' && Number(form.date.slice(8)) > 28 && <p className="quiet">{Number(form.date.slice(8))}일이 없는 달은 건너뜁니다.</p>}
        </>
      )}
      <label>
        알림
        <select value={remind} onChange={set('remind')}>
          <option value="">설정대로 ({defaultRemind(reminders, timed)})</option>
          {timed && LEADS.map(([lead, label]) => <option key={lead} value={String(lead)}>{label}</option>)}
          <option value="off">알리지 않음</option>
        </select>
      </label>
      {!form.freq && (
        <label className="check">
          <input type="checkbox" checked={form.todo} onChange={(e) => setForm((f) => ({ ...f, todo: e.target.checked }))} />
          할 일로 두기 (끝나면 체크해서 표시)
        </label>
      )}
      {event?.series && <p className="quiet">반복 일정은 모든 날이 함께 바뀝니다. 이 날만 빼려면 ‘이 날만 지우기’를 누르세요.</p>}
      <div className="actions">
        <button type="submit" className="primary" title={`저장 (${appKey('save')})`}>{event ? '고친 일정 저장' : '일정 저장'}</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}
