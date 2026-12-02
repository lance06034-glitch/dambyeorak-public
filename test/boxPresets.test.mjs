import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, earlierTaker, isConditional, KIND_NAMES, levelLabel, LEVELS, levelsOf, placeChoices, PRESETS, shortRule } from '../src/boxPresets.mjs';

const require = createRequire(import.meta.url);
const files = require('../electron/files.cjs');
const now = new Date(2026, 10, 25);
const base = { kinds: [], exts: '', include: '', exclude: '', days: '', sub: true, place: 'none', pattern: '', datePrefix: false, auto: false };
const text = (patch) => describe({ ...base, ...patch }, now).map(([, t]) => t);

test('화면의 종류와 폴더 나누기가 실제로 쓰는 것과 같다', () => {
  assert.deepEqual(KIND_NAMES, files.KIND_NAMES);
  assert.deepEqual(placeChoices(now).map((p) => p.value).sort(), [...files.PLACES].sort());
  for (const p of placeChoices(now).filter((x) => x.value !== 'custom')) {
    const real = [...files.placeFor({ place: p.value, pattern: '' }, { name: '보고서.hwp', isDir: false }, now), '보고서.hwp'].join(' › ');
    assert.equal(p.example, real);
  }
  assert.equal(placeChoices(now).filter((p) => p.basic).length, 3);
});

test('예시 파일함은 바로 쓸 수 있는 규칙이다', () => {
  assert.equal(new Set(PRESETS.map((p) => p.key)).size, PRESETS.length);
  for (const p of PRESETS) {
    assert.ok(p.name && p.title && p.text);
    for (const k of p.set.kinds ?? []) assert.ok(KIND_NAMES.includes(k), k);
    if (p.set.place) assert.ok(files.PLACES.includes(p.set.place));
    if (p.set.auto) assert.ok(isConditional({ ...base, ...p.set }), `${p.key}: 조건 없이 알아서 받을 수 없다`);
  }
});

test('직접 순서 정하기의 단계는 모두 실제로 쓸 수 있다', () => {
  for (const [level, label] of LEVELS) {
    files.checkPattern(level);
    assert.equal(levelLabel(level), label);
  }
  assert.deepEqual(levelsOf(' {연도} / {종류}\\묶음 //'), ['{연도}', '{종류}', '묶음']);
  assert.equal(files.placeFor({ place: 'custom', pattern: LEVELS.map(([l]) => l).join('/') }, { name: 'a.hwp', isDir: false }, now).join(' › '), '2026 › 11월 › 25일 › 문서 › hwp');
});

test('규칙을 쉬운 문장으로 풀어 쓴다', () => {
  assert.deepEqual(text({}), ['모든 파일을 보여 줍니다.', '넣은 파일은 폴더를 나누지 않고 그대로 둡니다.', '담벼락에 그냥 놓은 파일은 들어오지 않습니다. 이 파일함을 열어 두고 놓으면 들어옵니다.']);
  const t = text({ kinds: ['사진', '문서'], exts: 'stl, .step', include: '공모전', exclude: '임시, 백업', days: '30', sub: false, place: 'month', datePrefix: true, auto: true });
  assert.equal(t[0], '사진, 문서, .stl, .step 파일만 보여 줍니다. 이름이나 폴더에 이 말이 들어간 것만 봅니다: 공모전. 이 말이 들어간 것은 뺍니다: 임시, 백업. 최근 30일 안에 바뀐 것만 봅니다. 하위 폴더 안의 파일은 보여 주지 않습니다.');
  assert.equal(t[1], '넣은 파일은 ‘2026 › 11월’ 폴더에 둡니다. 파일 이름 앞에 넣은 날짜(2026-11-25)를 붙입니다.');
  assert.equal(t[2], '담벼락에 맞는 파일을 놓으면 알아서 여기로 들어옵니다.');
  assert.match(text({ place: 'custom', pattern: '{연도}/{종류}/묶음' })[1], /‘연도 › 종류 › 묶음’ 순서/);
  assert.match(text({ place: 'custom', pattern: '' })[1], /아직 정하지 않았습니다/);
  assert.match(text({ auto: true })[2], /들어오지 않습니다/); // 조건이 없으면 켜도 받지 않는다.
});

test('파일함 위의 한 줄과 먼저 받는 파일함 안내', () => {
  const box = (patch, rules) => ({ name: 'b', place: 'none', auto: false, ...patch, rules: { kinds: [], exts: [], include: [], exclude: [], days: 0, sub: true, ...rules } });
  assert.equal(shortRule(box({})), '모든 파일');
  assert.equal(shortRule(box({ place: 'month', auto: true }, { kinds: ['사진'], days: 7 })), '사진만 · 최근 7일 · 월별 정리 · ⚡ 알아서 받기');
  const photo = box({ name: '사진', auto: true }, { kinds: ['사진'] });
  assert.equal(earlierTaker({ ...base, kinds: ['사진', '문서'] }, [photo])?.name, '사진');
  assert.equal(earlierTaker({ ...base, kinds: ['문서'] }, [photo]), null);
  assert.equal(earlierTaker({ ...base, kinds: ['사진'] }, [{ ...photo, auto: false }]), null);
});
