// 위쪽 새 버전 안내: 자동으로 바꿀 수 있으면 '지금 바꾸기'(받기 → 확인·풀기 → 껐다가 새 버전으로 다시 켜기),
// 아니면(개발용, Program Files 등) 받는 곳만 연다.
export default function UpdateBanner({ update, version, install, onInstall, onOpen, onSkip, onLater }) {
  const phase = install?.phase ?? 'idle';
  const why = install?.why ?? null;

  if (phase === 'download') {
    return (
      <div className="problem soft update-banner" role="status">
        <span>새 버전 {update.version}을 받는 중입니다… {install.percent}%</span>
        <progress max="100" value={install.percent} aria-label="받은 정도" />
      </div>
    );
  }
  if (phase === 'extract') {
    return (
      <div className="problem soft update-banner" role="status">
        <span>받은 파일을 확인하고 푸는 중입니다… 곧 담벼락을 껐다가 새 버전으로 다시 켭니다.</span>
      </div>
    );
  }
  if (phase === 'ready') {
    return (
      <div className="problem soft update-banner" role="status">
        <span>새 버전 {update.version}이 준비됐습니다. 담벼락을 껐다가 새 버전으로 다시 켭니다.</span>
        <button type="button" className="primary" onClick={onInstall}>다시 켜서 바꾸기</button>
        <button type="button" className="link" onClick={onLater} title="담벼락을 끌 때 새 버전으로 바꿉니다">나중에</button>
      </div>
    );
  }
  if (phase === 'error') {
    return (
      <div className="problem update-banner" role="alert">
        <span>새 버전으로 바꾸지 못했습니다. {install.message}</span>
        <button type="button" onClick={onInstall}>다시 해 보기</button>
        <button type="button" onClick={onOpen}>받는 곳 열기</button>
        <button type="button" className="link" onClick={onLater}>나중에</button>
      </div>
    );
  }
  return (
    <div className="problem soft update-banner" role="status">
      <span>
        담벼락 새 버전 {update.version}이 나왔습니다(지금 {version}).{' '}
        {why ? '받는 곳에서 zip을 받아 담벼락 폴더를 새것으로 바꾸면 됩니다.' : '‘지금 바꾸기’를 누르면 받아서 바꾼 뒤 다시 켭니다.'} 기록과 설정은 그대로 남습니다.
      </span>
      {!why && <button type="button" className="primary" onClick={onInstall}>지금 바꾸기</button>}
      <button type="button" onClick={onOpen}>받는 곳 열기</button>
      <button type="button" onClick={onSkip}>이 버전 건너뛰기</button>
      <button type="button" className="link" onClick={onLater}>나중에</button>
    </div>
  );
}
