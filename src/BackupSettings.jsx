import { backupLabel } from './remind.mjs';

export default function BackupSettings({ value, onToggle, onChoose, onReset, onNow, onOpen }) {
  const { last } = value;
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={value.on} onChange={(e) => onToggle(e.target.checked)} />
        하루에 한 번 기록을 다른 폴더에 복사해 두기
      </label>
      <p className="path">{value.dir}</p>
      <div className="actions">
        <button type="button" onClick={onChoose}>백업할 곳 바꾸기</button>
        {!value.isDefault && <button type="button" onClick={onReset}>문서 폴더로</button>}
        <button type="button" disabled={value.running} onClick={onNow}>{value.running ? '백업하는 중…' : '지금 백업'}</button>
        <button type="button" onClick={onOpen}>백업 열기</button>
      </div>
      <p role="status">
        {last ? `마지막 백업: ${backupLabel(last.at)} · 파일 ${last.total}개` : '아직 백업하지 않았습니다.'}
        {last?.failed > 0 && ` · ${last.failed}개는 다른 프로그램이 쓰고 있어 다음에 다시 복사합니다`}
      </p>
      {value.error && <p className="ai-warn">{value.error}</p>}
      {value.sameDisk && <p className="quiet">기록과 같은 디스크입니다. 디스크가 고장 나면 함께 잃을 수 있으니 USB나 다른 드라이브를 고르면 더 안전합니다.</p>}
      <p className="quiet">백업에서도 지우거나 덮어쓰지 않습니다. 바뀐 파일의 옛것은 ‘이전’ 폴더에 날짜별로 남습니다. 파일함에 연결한 바깥 폴더는 복사하지 않습니다.</p>
      <p className="quiet">온라인 드라이브 폴더를 고르면 기록이 그 서비스에도 올라갑니다.</p>
    </>
  );
}
