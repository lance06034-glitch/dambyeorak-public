import { untilLabel } from './remind.mjs';

// 알렸지만 아직 확인하지 않은 일정. 윈도우 알림을 놓쳐도 여기서 볼 수 있다.
export default function Alerts({ list, today, nowTime, onOpen, onDismiss }) {
  return (
    <section className="alerts" role="status" aria-label="일정 알림">
      {list.map((e) => (
        <div key={e.id}>
          <b>{untilLabel(e.date, e.time, today, nowTime)}</b>
          <span className="one-line" title={e.title}>{e.time} {e.title}</span>
          <button type="button" className="small" onClick={() => onOpen(e)}>보기</button>
          <button type="button" className="small" aria-label={`${e.title} 알림 확인`} onClick={() => onDismiss(e.id)}>확인</button>
        </div>
      ))}
    </section>
  );
}
