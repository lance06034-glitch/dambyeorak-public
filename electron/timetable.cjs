// 내 시간표 파일: 저장 폴더의 _앱데이터\시간표.json (기록 폴더를 따라다니므로 다른 PC에서도 같은 시간표)
const fs = require('node:fs/promises');
const path = require('node:path');
const { cleanTimetable, emptyTimetable } = require('../src/timetable.mjs');

const FILE = path.join('_앱데이터', '시간표.json');

function createTimetable(root, writeAtomic) {
  const file = path.join(root, FILE);
  let cache = emptyTimetable();
  let stamp = null; // 마지막으로 읽은 파일의 수정 시각(다른 PC가 바꿨는지 보려고)

  async function load() {
    try {
      const st = await fs.stat(file);
      if (stamp === st.mtimeMs) return { value: cache, changed: false };
      const data = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^﻿/, ''));
      cache = cleanTimetable(data);
      stamp = st.mtimeMs;
      return { value: cache, changed: true };
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[timetable]', err.message); // 깨진 파일은 덮어쓰지 않고 기본값으로 보여 준다
      const changed = stamp !== null;
      if (err.code === 'ENOENT') { cache = emptyTimetable(); stamp = null; }
      return { value: cache, changed };
    }
  }

  async function save(input) {
    const value = cleanTimetable(input);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await writeAtomic(file, JSON.stringify({ version: 1, ...value }, null, 2));
    cache = value;
    try { stamp = (await fs.stat(file)).mtimeMs; } catch { stamp = null; }
    return value;
  }

  return { file, load, save, get: () => cache };
}

module.exports = { createTimetable };
