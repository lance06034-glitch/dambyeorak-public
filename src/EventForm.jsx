import { useState } from 'react';
import { LEADS, defaultRemind } from './remind.mjs';
import { appKey } from './keys.mjs';

// event가 있으면 그 일정을 고친다. reminders는 설정에서 정한 알림
export default function EventForm({ event = null, date, title = '', time = '', todo = false, noteId = null, reminders, onSubmit, onCancel }) {
  const [form, setForm] = useState({ title: event?.title ?? title, date: event?.date ?? date, time: event?.time ?? time ?? '', remind: String(event?.remind ?? ''), todo: event?.todo ?? todo });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const timed = Boolean(form.time);
  // 시간을 비우면 '몇 분 전'은 고를 수 없으므로 설정대로 둔다.
  const remind = form.remind === 'off' || (timed && form.remind !== '') ? form.remind : '';

  async function submit(e) {
    e.preventDefault();
    if (busy || !form.title.trim() || !form.date) return;
    setBusy(true);
    const value = { ...form, time: form.time || null, remind: remind === '' ? null : remind === 'off' ? 'off' : Number(remind) };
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
          날짜
          <input type="date" required value={form.date} onChange={set('date')} />
        </label>
        <label>
          시간 (선택)
          <input type="time" value={form.time} onChange={set('time')} />
        </label>
      </div>
      <label>
        알림
        <select value={remind} onChange={set('remind')}>
          <option value="">설정대로 ({defaultRemind(reminders, timed)})</option>
          {timed && LEADS.map(([lead, label]) => <option key={lead} value={String(lead)}>{label}</option>)}
          <option value="off">알리지 않음</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={form.todo} onChange={(e) => setForm((f) => ({ ...f, todo: e.target.checked }))} />
        할 일로 두기 (끝나면 체크해서 표시)
      </label>
      <div className="actions">
        <button type="submit" className="primary" title={`저장 (${appKey('save')})`}>{event ? '고친 일정 저장' : '일정 저장'}</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}
