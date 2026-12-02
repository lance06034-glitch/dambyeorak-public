import { LEADS } from './remind.mjs';

export default function ReminderSettings({ value, onChange, onTest }) {
  const time = (key) => (e) => { if (e.target.value) onChange({ [key]: e.target.value }); };
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={value.on} onChange={(e) => onChange({ on: e.target.checked })} />
        일정을 윈도우 알림으로 알려 주기
      </label>
      {value.on && (
        <>
          <label className="line">
            시간을 적은 일정
            <select value={value.lead ?? 'none'} onChange={(e) => onChange({ lead: e.target.value === 'none' ? null : Number(e.target.value) })}>
              {LEADS.map(([lead, label]) => <option key={lead} value={lead}>{label}</option>)}
              <option value="none">알리지 않음</option>
            </select>
          </label>
          <div className="line">
            <label className="check">
              <input type="checkbox" checked={value.eveOn} onChange={(e) => onChange({ eveOn: e.target.checked })} />
              전날, 내일 일정 모아 알리기
            </label>
            <input type="time" aria-label="내일 일정을 알릴 시각" disabled={!value.eveOn} value={value.eveAt} onChange={time('eveAt')} />
          </div>
          <div className="line">
            <label className="check">
              <input type="checkbox" checked={value.morningOn} onChange={(e) => onChange({ morningOn: e.target.checked })} />
              당일, 오늘 일정 모아 알리기
            </label>
            <input type="time" aria-label="오늘 일정을 알릴 시각" disabled={!value.morningOn} value={value.morningAt} onChange={time('morningAt')} />
          </div>
          <label className="check">
            <input type="checkbox" checked={value.sound} onChange={(e) => onChange({ sound: e.target.checked })} />
            소리도 내기
          </label>
          <div className="actions">
            <button type="button" onClick={onTest}>알림 시험해 보기</button>
          </div>
        </>
      )}
      {value.on && <p className="quiet">시험 알림이 안 보이면 윈도우 설정 → 시스템 → 알림에서 ‘방해 금지’와 Electron(담벼락) 알림을 확인하세요.</p>}
      <p className="quiet">담벼락이 켜져 있는 동안 알립니다. 일정마다 다른 시간을 고르거나 알리지 않게 할 수도 있습니다.</p>
      <p className="quiet">알림에는 일정 제목이 보입니다. 화면을 함께 보는 수업 중에는 윈도우의 ‘방해 금지’를 켜거나 여기서 꺼 두세요.</p>
    </>
  );
}
