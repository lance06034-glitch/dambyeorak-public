// 규칙을 몰라도 고를 수 있는 예시 파일함과, 규칙을 쉬운 문장으로 풀어 주는 부분
export const KINDS = [
  ['문서', '한글, 워드, PDF'],
  ['표', '엑셀, CSV'],
  ['발표', '파워포인트'],
  ['사진', 'JPG, PNG'],
  ['도면·3D', 'DWG, STL'],
  ['영상·소리', 'MP4, MP3'],
  ['압축', 'ZIP'],
  ['기타', '그 밖의 파일'],
];
export const KIND_NAMES = KINDS.map(([name]) => name);

export const PRESETS = [
  { key: 'all', name: '새 파일함', title: '모두 모으기', text: '어떤 파일이든 한곳에 모읍니다.', set: {} },
  { key: 'photo', name: '사진', title: '사진 모음', text: '사진만 모으고 월별 폴더에 나눕니다. 담벼락에 놓은 사진을 알아서 받습니다.', set: { kinds: ['사진'], place: 'month', auto: true, group: 'date' } },
  { key: 'doc', name: '문서', title: '문서·공문', text: '한글, 워드, PDF만 모으고 월별 폴더에 나눕니다. 담벼락에 놓은 문서를 알아서 받습니다.', set: { kinds: ['문서'], place: 'month', auto: true } },
  { key: 'class', name: '수업 자료', title: '수업 자료', text: '문서, 표, 발표 파일을 모으고 종류별 폴더에 나눕니다.', set: { kinds: ['문서', '표', '발표'], place: 'kind' } },
  { key: 'work', name: '학생 작품', title: '학생 작품', text: '사진과 도면을 모으고 연도별 폴더에 나눕니다.', set: { kinds: ['사진', '도면·3D'], place: 'year' } },
  { key: 'cad', name: '도면', title: '도면·3D', text: 'DWG, STL 같은 도면 파일을 모읍니다. 담벼락에 놓은 도면을 알아서 받습니다.', set: { kinds: ['도면·3D'], auto: true } },
];

export const words = (value) => (Array.isArray(value) ? value : String(value ?? '').split(',')).map((w) => String(w).trim()).filter(Boolean);
const pad = (n) => String(n).padStart(2, '0');

// 처음 보는 사람에게 보여 줄 '폴더 나누기' 세 가지와, 자세히 볼 때의 나머지
export function placeChoices(now = new Date()) {
  const y = now.getFullYear();
  const m = `${pad(now.getMonth() + 1)}월`;
  return [
    { value: 'none', label: '나누지 않기', example: '보고서.hwp', basic: true },
    { value: 'month', label: '월별로 나누기', example: `${y} › ${m} › 보고서.hwp`, basic: true },
    { value: 'kind', label: '종류별로 나누기', example: '문서 › 보고서.hwp', basic: true },
    { value: 'year', label: '연도별로 나누기', example: `${y} › 보고서.hwp` },
    { value: 'ext', label: '확장자별로 나누기', example: 'hwp › 보고서.hwp' },
    { value: 'custom', label: '직접 순서 정하기', example: '원하는 순서대로' },
  ];
}

// 직접 정할 때 누르기만 하면 되는 폴더 단계
export const LEVELS = [['{연도}', '연도'], ['{월}월', '월'], ['{일}일', '일'], ['{종류}', '종류'], ['{확장자}', '확장자']];
export const levelsOf = (pattern) => String(pattern ?? '').split(/[\\/]+/).map((x) => x.trim()).filter(Boolean);
export const levelLabel = (level) => LEVELS.find(([v]) => v === level)?.[1] ?? level.replace(/\{([^{}]*)\}/g, '$1');

export function isConditional(d) {
  const r = d.rules ?? d;
  return r.kinds.length > 0 || words(r.exts).length > 0 || words(r.include).length > 0;
}

// 규칙을 문장으로 풀어 쓴다.
export function describe(d, now = new Date()) {
  const r = d.rules ?? d;
  const types = [...r.kinds, ...words(r.exts).map((e) => `.${e.replace(/^[.*]+/, '')}`)];
  const include = words(r.include);
  const exclude = words(r.exclude);
  const days = Number(r.days) || 0;
  const see = [types.length > 0 ? `${types.join(', ')} 파일만 보여 줍니다.` : '모든 파일을 보여 줍니다.'];
  if (include.length > 0) see.push(`이름이나 폴더에 이 말이 들어간 것만 봅니다: ${include.join(', ')}.`);
  if (exclude.length > 0) see.push(`이 말이 들어간 것은 뺍니다: ${exclude.join(', ')}.`);
  if (days > 0) see.push(`최근 ${days}일 안에 바뀐 것만 봅니다.`);
  if (r.sub === false) see.push('하위 폴더 안의 파일은 보여 주지 않습니다.');

  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const put = [{
    none: '넣은 파일은 폴더를 나누지 않고 그대로 둡니다.',
    month: `넣은 파일은 ‘${y} › ${m}월’ 폴더에 둡니다.`,
    year: `넣은 파일은 ‘${y}’ 폴더에 둡니다.`,
    kind: '넣은 파일은 ‘문서’, ‘사진’ 같은 종류별 폴더에 둡니다.',
    ext: '넣은 파일은 ‘hwp’, ‘pdf’ 같은 확장자별 폴더에 둡니다.',
    custom: levelsOf(d.pattern).length > 0 ? `넣은 파일은 ‘${levelsOf(d.pattern).map(levelLabel).join(' › ')}’ 순서의 폴더에 둡니다.` : '폴더 순서를 아직 정하지 않았습니다.',
  }[d.place] ?? ''];
  if (d.datePrefix) put.push(`파일 이름 앞에 넣은 날짜(${y}-${m}-${pad(now.getDate())})를 붙입니다.`);

  const auto = d.auto && isConditional(d)
    ? '담벼락에 맞는 파일을 놓으면 알아서 여기로 들어옵니다.'
    : '담벼락에 그냥 놓은 파일은 들어오지 않습니다. 이 파일함을 열어 두고 놓으면 들어옵니다.';
  return [['보이는 것', see.join(' ')], ['넣을 때', put.join(' ')], ['알아서 받기', auto]];
}

// 파일함 위에 보여 줄 한 줄
export function shortRule(box) {
  const r = box.rules;
  const types = [...r.kinds, ...r.exts.map((e) => `.${e}`)];
  const parts = [];
  if (types.length > 0) parts.push(`${types.join(', ')}만`);
  if (r.include.length > 0) parts.push(`‘${r.include.join(', ')}’ 들어간 것`);
  if (r.exclude.length > 0) parts.push(`‘${r.exclude.join(', ')}’ 빼고`);
  if (r.days > 0) parts.push(`최근 ${r.days}일`);
  if (!r.sub) parts.push('하위 폴더 빼고');
  if (box.place !== 'none') parts.push({ month: '월별 정리', year: '연도별 정리', kind: '종류별 정리', ext: '확장자별 정리', custom: '정한 폴더로 정리' }[box.place]);
  if (box.auto && isConditional(box)) parts.push('⚡ 알아서 받기');
  return parts.join(' · ') || '모든 파일';
}

// 나보다 먼저 같은 파일을 알아서 받는 파일함
export function earlierTaker(d, earlier) {
  const r = d.rules ?? d;
  const exts = words(r.exts);
  return earlier.find((b) => b.auto && isConditional(b) && (b.rules.kinds.some((k) => r.kinds.includes(k)) || b.rules.exts.some((e) => exts.includes(e)))) ?? null;
}
