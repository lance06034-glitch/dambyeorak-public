import { useEffect, useState } from 'react';

const board = window.board;
const time = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// 설정의 '다른 캘린더' 구역: 담벼락 일정 내보내기(.ics)와 구글 캘린더 등 읽어 오기(iCal 주소)
export default function CalendarSettings({call, say, bare = false }) {
  const [list, setList] = useState([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', url: '' });
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    const res = await call('listCalendars');
    if (res) setList(res.value);
  };
  useEffect(() => {
    reload();
    return board.onCalendarsChanged(reload);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function exportIcs(range) {
    const res = await call('exportIcs', range);
    if (!res?.value) return;
    say(`일정 ${res.value.count}개를 ‘${res.value.name}’로 저장했습니다. 구글 캘린더 → 설정 → 가져오기에서 이 파일을 고르세요.`, { action: { label: '가져오기 화면 열기', run: () => call('openGoogleImport') } });
  }

  async function add(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await call('addCalendar', form);
    setBusy(false);
    if (!res) return;
    setAdding(false);
    setForm({ name: '', url: '' });
    await reload();
    say(`‘${res.value.name}’ 캘린더를 넣었습니다. 일정 ${res.value.count}개가 담벼락 달력에 함께 보입니다.`);
  }

  async function remove(item) {
    const res = await call('removeCalendar', item.id);
    if (!res) return;
    await reload();
    say(`‘${item.name}’ 캘린더를 뺐습니다.`, { action: { label: '되돌리기', run: async () => { if (await call('restoreCalendar', res.value)) { await reload(); say('되돌렸습니다.'); } } } });
  }

  async function refresh() {
    setBusy(true);
    const res = await call('refreshCalendars');
    setBusy(false);
    if (res) {
      setList(res.value);
      const bad = res.value.filter((c) => c.on && c.error);
      say(bad.length ? `${bad.length}개 캘린더를 읽지 못했습니다. ${bad[0].error}` : '다른 캘린더를 새로 읽었습니다.', bad.length ? { tone: 'bad' } : {});
    }
  }

  return (
    <Wrap bare={bare}>
      <h4>담벼락 일정 내보내기</h4>
      <p className="quiet">담벼락 일정을 캘린더 파일(.ics)로 저장해, 구글 캘린더·아웃룩·휴대폰 캘린더에서 ‘가져오기’로 넣습니다. 한 번 옮기는 방식이라 일정을 고친 뒤에는 다시 내보내야 합니다.</p>
      <div className="actions">
        <button type="button" className="primary" onClick={() => exportIcs('upcoming')}>앞으로의 일정 내보내기</button>
        <button type="button" onClick={() => exportIcs('all')}>모든 일정</button>
        <button type="button" className="link" onClick={() => call('openGoogleImport')}>구글 캘린더 가져오기 화면 열기</button>
      </div>

      <h4>다른 캘린더 일정 읽어 오기</h4>
      <p className="quiet">구글 캘린더 → 설정 → 왼쪽 ‘내 캘린더의 설정’에서 캘린더 이름 → ‘캘린더 통합’ → <b>iCal 형식의 비공개 주소</b>를 복사해 넣으면, 그 일정이 담벼락 달력에 색 띠로 함께 보입니다(보기만, 30분마다 새로 고침). 이 주소를 아는 사람은 누구나 일정을 볼 수 있으니 다른 곳에 붙여 넣지 마세요. 담벼락은 이 PC 안에 암호화해 둡니다.</p>
      {list.length > 0 && (
        <ul className="cal-list">
          {list.map((c) => (
            <li key={c.id}>
              <label className="check">
                <input type="checkbox" checked={c.on} onChange={async (e) => { const res = await call('setCalendarOn', c.id, e.target.checked); if (res) setList(res.value); }} />
                <span className="cal-dot" style={{ background: c.color }} aria-hidden="true" />
                <span className="one-line"><b>{c.name}</b> <span className="quiet">{c.where}</span></span>
              </label>
              <span className={c.error ? 'cal-state bad' : 'cal-state'}>{c.error ? c.error : c.at ? `일정 ${c.count}개 · ${time(c.at)} 읽음` : '아직 읽지 않음'}</span>
              <button type="button" className="link muted" onClick={() => remove(c)}>빼기</button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <form className="card form" onSubmit={add}>
          <label>
            이름
            <input autoFocus maxLength={30} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="학교 공용 캘린더" />
          </label>
          <label>
            iCal 형식의 비공개 주소
            <input type="password" required autoComplete="off" spellCheck={false} value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" />
          </label>
          <div className="actions">
            <button type="submit" className="primary" disabled={busy || !form.url.trim()}>{busy ? '읽는 중…' : '넣기'}</button>
            <button type="button" onClick={() => { setAdding(false); setForm({ name: '', url: '' }); }}>취소</button>
          </div>
        </form>
      ) : (
        <div className="actions">
          <button type="button" onClick={() => setAdding(true)}>캘린더 넣기</button>
          {list.length > 0 && <button type="button" disabled={busy} onClick={refresh}>{busy ? '읽는 중…' : '지금 새로 읽기'}</button>}
        </div>
      )}
    </Wrap>
  );
}

// 설정 한 줄 안에서는 제목 없이, 따로 쓸 때는 칸과 제목을 붙인다.
function Wrap({ bare, children }) {
  if (bare) return <>{children}</>;
  return (
    <section data-part="calendars">
      <h3>다른 캘린더 (구글 캘린더 등)</h3>
      {children}
    </section>
  );
}
