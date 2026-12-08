// 날짜별 기록(.md)과 일정을 저장 폴더에 읽고 쓰는 부분.
// 원칙: 파일을 지우지 않고, 같은 이름을 덮어쓰지 않으며, 고치기 전 원문을 남긴다.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { summarize } = require('./summary.cjs');
const { createFinder } = require('./search.cjs');
const { cleanRemind } = require('./reminders.cjs');
const { cleanSpan, cleanRepeat, cleanSkip } = require('../src/recur.mjs');
const { createDepts } = require('./depts.cjs');
const { pathToFileURL, fileURLToPath } = require('node:url');

// 쪽지에서 날짜를 찾는 부분은 화면과 함께 쓴다.
let extractor = null;
const findDates = async (text, date) => {
  extractor ??= import(pathToFileURL(path.join(__dirname, '..', 'src', 'extract.mjs')).href);
  return (await extractor).findDates(text, date);
};
const ISO = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));

const DATA_DIR = '_앱데이터';
const ARCHIVE_DIR = '_보관함';
const HISTORY_DIR = '이전원문';
const RECORD_DIR = '보관함'; // 보관한 글의 원래 자리와 제목·요약 (_앱데이터 안)
const EVENTS_FILE = '일정.json';
const LINKS_FILE = '즐겨찾기.json';
const UUID_RE = /^[0-9a-f-]{36}$/;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const NOTE_FILE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:_(.+))?\.md$/i;
const NOTE_ID_RE = /^\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}(?:_[^/\\]+)?\.md$/i;
const RESERVED_RE = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

function isDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function assertDate(value) {
  if (!isDate(value)) throw new Error('날짜가 올바르지 않습니다.');
}

// 붙여넣은 글의 첫 줄에서 제목을 만든다. (2단계에서 AI 제목으로 바뀐다)
function titleFromText(text) {
  const line = String(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s#>*\-•·•]+/, '').trim())
    .find((l) => l.length > 0);
  if (!line) return '제목 없음';
  const chars = Array.from(line);
  return chars.length > 40 ? `${chars.slice(0, 40).join('').trim()}…` : line;
}

// 즐겨찾기 묶음 이름(업무, 구매, 수업…)
const GROUP_MAX = 20;
const MAX_GROUPS = 30;
function cleanGroup(name) {
  return Array.from(String(name ?? '').replace(/\s+/g, ' ').trim()).slice(0, GROUP_MAX).join('');
}

function cleanTitle(title) {
  const t = String(title ?? '').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, 100).join('');
}

// 윈도우 파일 이름에 쓸 수 있게 다듬는다.
function fileSafe(title) {
  const t = Array.from(
    String(title)
      .normalize('NFC')
      .replace(/[<>:"/\\|?*\u0000-\u001f\u007f…]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, 40)
    .join('')
    .replace(/[. ]+$/g, '')
    .trim();
  if (!t) return '기록';
  return RESERVED_RE.test(t) ? `${t}_` : t;
}

// 즐겨찾기 주소는 http/https 홈페이지만 받는다.
function normalizeUrl(input) {
  let t = String(input ?? '').trim();
  if (/^[\w.-]+:\d+(?:[/?#]|$)/.test(t)) t = `http://${t}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t}`;
  let url;
  try {
    url = new URL(t);
  } catch {
    throw new Error('주소가 올바르지 않습니다. 예: naver.com');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('http나 https로 시작하는 홈페이지 주소만 넣을 수 있습니다.');
  }
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') throw new Error('주소가 올바르지 않습니다. 예: naver.com');
  return url.href;
}

// 즐겨찾기에 넣는 파일·폴더·프로그램. 전체 경로만 받는다(학교 공유 폴더 \\서버\폴더 포함).
const PROGRAM_EXT = new Set(['.exe', '.lnk', '.bat', '.cmd', '.msc', '.appref-ms', '.url']);
function normalizeLocalPath(input) {
  let t = String(input ?? '').trim().replace(/^"(.*)"$/, '$1').trim(); // 탐색기 '경로로 복사'는 따옴표가 붙는다.
  if (/^file:\/\//i.test(t)) {
    try {
      t = fileURLToPath(t);
    } catch {
      throw new Error('경로가 올바르지 않습니다.');
    }
  }
  if (!t || !path.win32.isAbsolute(t) || /^[a-z]:$/i.test(t)) {
    throw new Error('C:\\로 시작하는 전체 경로나 \\\\서버\\폴더 같은 경로를 넣어 주세요. ‘파일 고르기’, ‘폴더 고르기’ 단추를 써도 됩니다.');
  }
  return path.win32.normalize(t);
}

async function localKind(p) {
  let stat;
  try {
    stat = await fs.stat(p);
  } catch {
    throw new Error('그 파일이나 폴더를 찾을 수 없습니다. 경로를 확인해 주세요.');
  }
  if (stat.isDirectory()) return 'folder';
  return PROGRAM_EXT.has(path.win32.extname(p).toLowerCase()) ? 'program' : 'file';
}

function localName(p, kind) {
  const base = path.win32.basename(p);
  if (!base) return /^[a-z]:\\?$/i.test(p) ? `${p[0].toUpperCase()} 드라이브` : p;
  return kind === 'folder' ? base : base.replace(/\.[^.]+$/, '') || base;
}

const samePath = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();

const dateWords = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${date} ${y}년 ${m}월 ${d}일`;
};

function stamp(now = new Date()) {
  return now.toISOString().replace(/[:.]/g, '-');
}

function hashOf(text) {
  return crypto.createHash('sha256').update(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')).digest('hex');
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function writeAtomic(target, content) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, content, { encoding: 'utf8', flag: 'wx' });
  // 동기화 프로그램이 파일을 잠깐 잡고 있을 수 있어 몇 번 다시 시도한다.
  for (let i = 0; ; i++) {
    try {
      await fs.rename(tmp, target);
      return;
    } catch (err) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        await fs.rm(tmp, { force: true });
        throw err;
      }
      await new Promise((r) => setTimeout(r, 80 * (i + 1)));
    }
  }
}

function createStore(rootDir) {
  const root = path.resolve(rootDir);
  const depts = createDepts(root, writeAtomic);

  // 일정 파일은 읽고-고치고-쓰기라서 한 번에 하나씩만 처리한다.
  let queue = Promise.resolve();
  function serial(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  function notePath(id) {
    if (typeof id !== 'string' || !NOTE_ID_RE.test(id)) throw new Error('기록을 찾을 수 없습니다.');
    const full = path.resolve(root, ...id.split('/'));
    if (!full.startsWith(root + path.sep)) throw new Error('기록을 찾을 수 없습니다.');
    return full;
  }

  function metaPath(id) {
    notePath(id);
    return path.join(root, DATA_DIR, ...id.replace(/\.md$/i, '.json').split('/'));
  }

  async function readMeta(id) {
    try {
      const meta = JSON.parse(await fs.readFile(metaPath(id), 'utf8'));
      return meta && typeof meta === 'object' ? meta : {};
    } catch {
      return {};
    }
  }

  async function writeMeta(id, meta) {
    await writeAtomic(metaPath(id), JSON.stringify({ version: 1, ...meta }, null, 2));
  }

  function titleOf(id, meta) {
    if (typeof meta.title === 'string' && meta.title) return meta.title;
    const m = NOTE_FILE_RE.exec(path.posix.basename(id));
    return (m && m[4]) || '제목 없음';
  }

  // AI 요약은 요약한 글의 지문과 함께 둔다. 글이 바뀌면 오래된 요약으로 본다.
  function aiOf(meta, text) {
    const { ai } = meta;
    if (!ai || typeof ai.headline !== 'string' || !ai.headline || !Array.isArray(ai.points)) return null;
    return {
      headline: ai.headline,
      points: ai.points.filter((p) => typeof p === 'string'),
      at: typeof ai.at === 'string' ? ai.at : null,
      stale: ai.textHash !== hashOf(text),
    };
  }

  // 한 줄 요약: 직접 고친 요약 → 직접 고친 제목 → AI 요약 → 글에서 고른 한 줄 순서로 쓴다.
  function summaryOf(meta, text) {
    if (typeof meta.summary === 'string' && meta.summary) return meta.summary;
    if (typeof meta.title === 'string' && meta.title && meta.title !== titleFromText(text)) return meta.title;
    const ai = aiOf(meta, text);
    if (ai && !ai.stale) return ai.headline;
    return summarize(text);
  }

  function freshPoints(meta, text) {
    const ai = aiOf(meta, text);
    return ai && !ai.stale ? ai.points : [];
  }

  // 이미 있는 이름이면 _2, _3 … 을 붙인다. 'wx'라서 덮어쓰기가 일어나지 않는다.
  async function createUnique(dir, base, text) {
    await fs.mkdir(dir, { recursive: true });
    for (let n = 1; n < 10000; n++) {
      const name = n === 1 ? `${base}.md` : `${base}_${n}.md`;
      try {
        await fs.writeFile(path.join(dir, name), text, { encoding: 'utf8', flag: 'wx' });
        return name;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
    }
    throw new Error('같은 이름의 기록이 너무 많습니다.');
  }

  async function moveUnique(from, dir, fileName) {
    await fs.mkdir(dir, { recursive: true });
    const base = fileName.replace(/\.md$/i, '');
    for (let n = 1; n < 10000; n++) {
      const name = n === 1 ? `${base}.md` : `${base}_${n}.md`;
      const to = path.join(dir, name);
      if (await exists(to)) continue;
      await fs.rename(from, to);
      return name;
    }
    throw new Error('같은 이름의 기록이 너무 많습니다.');
  }

  async function ensure() {
    await fs.mkdir(root, { recursive: true });
  }

  async function createNote({ date, text, title }) {
    assertDate(date);
    if (typeof text !== 'string' || !text.trim()) throw new Error('저장할 글이 없습니다.');
    const finalTitle = cleanTitle(title) || titleFromText(text);
    const [y, m] = date.split('-');
    const name = await createUnique(path.join(root, y, m), `${date}_${fileSafe(finalTitle)}`, text);
    const id = `${y}/${m}/${name}`;
    await writeMeta(id, { title: finalTitle, createdAt: new Date().toISOString() });
    return { id, date, title: finalTitle, summary: summaryOf({ title: finalTitle }, text) };
  }

  const dismissedOf = (meta) => (Array.isArray(meta.dismissed) ? meta.dismissed.filter((k) => typeof k === 'string') : []);

  async function readNote(id) {
    const full = notePath(id);
    const [raw, meta, stat] = await Promise.all([fs.readFile(full, 'utf8'), readMeta(id), fs.stat(full)]);
    const text = raw.replace(/^﻿/, '');
    const date = path.posix.basename(id).slice(0, 10);
    const w = await depts.who(date, text, meta.from);
    return {
      id, date, title: titleOf(id, meta), summary: summaryOf(meta, text), ai: aiOf(meta, text), text, fileName: path.posix.basename(id),
      createdAt: ISO(meta.createdAt) ? meta.createdAt : stat.birthtime.toISOString(),
      dismissed: dismissedOf(meta),
      sender: w.sender, dept: w.dept, senderAuto: w.auto, term: w.term, people: w.people, recent: w.recent,
    };
  }

  // 쪽지에서 찾은 날짜 가운데 넣지 않겠다고 한 것
  async function dismissFound(id, key) {
    notePath(id);
    const meta = await readMeta(id);
    const list = [...new Set([...dismissedOf(meta), String(key).slice(0, 40)])].slice(-50);
    await writeMeta(id, { ...meta, dismissed: list });
    return list;
  }

  async function foundCount(id) {
    const full = notePath(id);
    const [text, meta, events] = await Promise.all([fs.readFile(full, 'utf8'), readMeta(id), listEvents()]);
    return countFound(id, path.posix.basename(id).slice(0, 10), text.replace(/^﻿/, ''), meta, events);
  }

  // 아직 넣지도, 무시하지도 않은 날짜 수
  async function countFound(id, date, text, meta, events) {
    return countLeft(await findDates(text, date), new Set(dismissedOf(meta)), events.filter((e) => e.noteId === id));
  }
  // dates: 글에서 찾은 날짜, skip: 넣지 않겠다고 한 것, added: 이 글에서 넣은 일정
  function countLeft(dates, skip, added) {
    return dates.filter((f) => !skip.has(f.key) && !added.some((e) => e.date === f.date && (!f.time || e.time === f.time))).length;
  }

  async function saveAi(id, text, { headline, points, model }) {
    await fs.access(notePath(id)); // 요약하는 사이에 치워진 글이면 남기지 않는다.
    const meta = await readMeta(id);
    const ai = { headline: cleanTitle(headline), points, model, textHash: hashOf(text), at: new Date().toISOString() };
    await writeMeta(id, { ...meta, ai });
    return readNote(id);
  }

  async function updateNote(id, { title, text, summary, from }) {
    const full = notePath(id);
    const current = await fs.readFile(full, 'utf8');
    if (typeof text === 'string' && text !== current) {
      if (!text.trim()) throw new Error('빈 글로는 저장할 수 없습니다.');
      const historyDir = path.join(root, DATA_DIR, HISTORY_DIR);
      const name = path.posix.basename(id).replace(/\.md$/i, '');
      await createUnique(historyDir, `${name}__${stamp()}`, current);
      await writeAtomic(full, text);
    }
    const meta = await readMeta(id);
    const next = { ...meta, updatedAt: new Date().toISOString() };
    if (cleanTitle(title)) next.title = cleanTitle(title);
    else if (typeof text === 'string' && text !== current && meta.title === titleFromText(current)) {
      next.title = titleFromText(text); // 첫 줄로 만든 제목은 글을 고치면 따라 바뀐다.
    }
    if (from === null) delete next.from; // 다시 자동으로
    else if (typeof from === 'string') next.from = cleanTitle(from);
    if (typeof summary === 'string') {
      // 빈칸으로 저장하면 자동 요약으로 돌아간다.
      if (cleanTitle(summary)) next.summary = cleanTitle(summary);
      else delete next.summary;
    }
    await writeMeta(id, next);
    if (typeof from === 'string' && from.trim()) await depts.learn(from).catch(() => false); // 다음부터 이 이름도 찾는다.
    return readNote(id);
  }

  // 글을 다른 날짜로 옮긴다. 파일 이름의 날짜만 바뀌고 글은 그대로다.
  // as: 되돌릴 때 다시 쓸 원래 id
  async function moveNote(id, date, as = null) {
    assertDate(date);
    const from = notePath(id);
    const [y, m] = date.split('-');
    let file = `${date}${path.posix.basename(id).slice(10)}`;
    if (as) {
      notePath(as);
      if (as.startsWith(`${y}/${m}/${date}`)) file = path.posix.basename(as);
    }
    if (id === `${y}/${m}/${file}`) return { id, date };
    const meta = await readMeta(id);
    const name = await moveUnique(from, path.join(root, y, m), file);
    const newId = `${y}/${m}/${name}`;
    try {
      await writeMeta(newId, meta);
      // 이 글에 이어 둔 일정도 새 자리를 가리키게 한다.
      await serial(async () => {
        const events = await readEvents();
        if (events.some((e) => e.noteId === id)) await writeEvents(events.map((e) => (e.noteId === id ? { ...e, noteId: newId } : e)));
      });
    } catch (err) {
      if (!(await exists(from))) await fs.rename(notePath(newId), from);
      throw err;
    }
    // 제목과 요약은 새 자리에 옮겨 적었다. 옛 자리에 남기면 나중에 같은 이름의 글과 섞인다.
    await fs.rm(metaPath(id), { force: true }).catch(() => {});
    return { id: newId, date };
  }

  function archivePath(archived) {
    notePath(archived);
    return path.join(root, ARCHIVE_DIR, ...archived.split('/'));
  }

  function recordPath(archived) {
    notePath(archived);
    return path.join(root, DATA_DIR, RECORD_DIR, ...archived.replace(/\.md$/i, '.json').split('/'));
  }

  // 보관할 때 남긴 기록. 그 뒤에 같은 이름의 다른 글이 놓였으면 쓰지 않는다.
  async function readRecord(archived, text) {
    try {
      const record = JSON.parse(await fs.readFile(recordPath(archived), 'utf8'));
      if (record.textHash !== hashOf(text) || !record.meta || typeof record.meta !== 'object') return null;
      notePath(record.id);
      return record;
    } catch {
      return null;
    }
  }

  // 지우지 않고 _보관함으로 옮긴다. 되돌릴 때 쓸 정보를 돌려준다.
  async function archiveNote(id) {
    const full = notePath(id);
    const [text, meta] = await Promise.all([fs.readFile(full, 'utf8'), readMeta(id)]);
    const [y, m, file] = id.split('/');
    const name = await moveUnique(full, path.join(root, ARCHIVE_DIR, y, m), file);
    const archived = `${y}/${m}/${name}`;
    try {
      await writeAtomic(recordPath(archived), JSON.stringify({ version: 1, id, archivedAt: new Date().toISOString(), textHash: hashOf(text), meta }, null, 2));
    } catch {
      // 글은 이미 옮겨졌다. 이 기록이 없어도 파일 이름으로 되돌릴 수 있다.
    }
    return { id, archived };
  }

  async function restoreNote({ id, archived }) {
    notePath(id);
    const from = archivePath(archived);
    const record = await readRecord(archived, await fs.readFile(from, 'utf8'));
    const [y, m, file] = id.split('/');
    const name = await moveUnique(from, path.join(root, y, m), file);
    const newId = `${y}/${m}/${name}`;
    if (record) await writeMeta(newId, record.meta);
    else if (newId !== id) await writeMeta(newId, await readMeta(id));
    return { id: newId };
  }

  async function readArchived(archived) {
    const full = archivePath(archived);
    const [raw, stat] = await Promise.all([fs.readFile(full, 'utf8'), fs.stat(full)]);
    const text = raw.replace(/^\uFEFF/, '');
    const record = await readRecord(archived, raw);
    const meta = record?.meta ?? (await readMeta(archived));
    return {
      archived,
      id: record?.id ?? archived,
      date: path.posix.basename(archived).slice(0, 10),
      title: titleOf(archived, meta),
      summary: summaryOf(meta, text),
      points: freshPoints(meta, text),
      archivedAt: record?.archivedAt ?? stat.ctime.toISOString(),
      fileName: path.posix.basename(archived),
      text,
    };
  }

  // 연도·월 폴더에 있는 글의 id를 최근 날짜부터 돌려준다.
  async function noteIds(dir) {
    const names = async (p) => {
      try {
        return await fs.readdir(p);
      } catch (err) {
        if (['ENOENT', 'ENOTDIR'].includes(err.code)) return [];
        throw err;
      }
    };
    const ids = [];
    for (const y of (await names(dir)).filter((n) => /^\d{4}$/.test(n))) {
      for (const m of (await names(path.join(dir, y))).filter((n) => /^(0[1-9]|1[0-2])$/.test(n))) {
        for (const n of await names(path.join(dir, y, m))) {
          const hit = NOTE_FILE_RE.exec(n);
          if (hit && hit[1] === y && hit[2] === m && isDate(n.slice(0, 10))) ids.push(`${y}/${m}/${n}`);
        }
      }
    }
    const day = (id) => path.posix.basename(id).slice(0, 10);
    return ids.sort((a, b) => day(b).localeCompare(day(a)) || b.localeCompare(a));
  }

  // 조금씩 나눠 읽고, 다 찾았으면 멈춘다. work가 null을 돌려준 것은 뺀다.
  async function gather(ids, limit, work) {
    const out = [];
    for (let i = 0; i < ids.length && out.length <= limit; i += 64) {
      const part = await Promise.all(ids.slice(i, i + 64).map((id) => work(id).catch(() => null))); // 읽는 사이에 옮겨진 파일은 건너뛴다.
      out.push(...part.filter(Boolean));
    }
    return { list: out.slice(0, limit), more: out.length > limit };
  }

  async function listArchived(limit = 1000) {
    const { list, more } = await gather(await noteIds(path.join(root, ARCHIVE_DIR)), limit, async (archived) => {
      const { text: _text, ...rest } = await readArchived(archived);
      return rest;
    });
    return { list: list.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt)), more };
  }

  // 모든 글, 일정, 보관한 글에서 낱말이 다 들어 있는 것을 찾는다.
  async function search(query, limit = 100) {
    const finder = createFinder(query);
    if (!finder) return { patterns: [], notes: [], events: [], archived: [], more: false };
    const check = ({ date, title, summary, points, text }) => {
      if (!finder.test([dateWords(date), title, summary, ...points, text].join('\n'))) return null;
      return { snippet: finder.snippet(text) || finder.snippet(points.join(' ')) };
    };
    const notes = await gather(await noteIds(root), limit, async (id) => {
      const note = await readNote(id);
      const points = note.ai && !note.ai.stale ? note.ai.points : [];
      const hit = check({ ...note, points: [...points, note.sender ?? '', note.dept ?? ''] });
      return hit && { id, date: note.date, summary: note.summary, dept: note.dept, ...hit };
    });
    const archived = await gather(await noteIds(path.join(root, ARCHIVE_DIR)), limit, async (key) => {
      const note = await readArchived(key);
      const hit = check(note);
      return hit && { archived: key, date: note.date, summary: note.summary, ...hit };
    });
    const events = (await listEvents())
      .filter((e) => finder.test([dateWords(e.date), e.time ?? '', e.title].join('\n')))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.time ?? '').localeCompare(a.time ?? ''));
    return {
      patterns: finder.patterns,
      notes: notes.list,
      events: events.slice(0, limit),
      archived: archived.list,
      more: notes.more || archived.more || events.length > limit,
    };
  }

  // 글 목록을 다시 읽을 때(폴더가 바뀔 때마다) 바뀌지 않은 글은 앞서 읽은 것을 쓴다.
  // 글 파일·메타 파일의 고친 시각과 크기, 부서 명단 표가 그대로면 같은 글로 본다. 찾은 날짜 수만 일정에 맞춰 다시 센다.
  const noteMemo = new Map(); // id → { sig, item, dates, skip }
  const sigOf = (st) => (st ? `${st.mtimeMs}:${st.size}` : '-');
  const statOrNull = (p) => fs.stat(p).catch(() => null);
  // 찾은 날짜 셈에만 쓰는 일정(밖으로 내주지 않으므로 같이 써도 된다). 일정 파일이 바뀔 때만 다시 읽는다.
  let eventsMemo = null; // { sig, events: Promise<Map noteId → 일정[]> }
  async function eventsByNote() {
    const sig = sigOf(await statOrNull(path.join(root, DATA_DIR, EVENTS_FILE)));
    if (eventsMemo?.sig !== sig) {
      eventsMemo = {
        sig,
        events: listEvents().then((list) => {
          const by = new Map();
          for (const e of list) if (e.noteId) by.set(e.noteId, [...(by.get(e.noteId) ?? []), e]);
          return by;
        }, () => new Map()),
      };
    }
    return eventsMemo.events;
  }

  // 한 달 치 기록 목록. 탐색기나 드라이브에서 직접 넣은 .md 파일도 함께 보인다.
  async function listNotes(year, month) {
    const y = String(year).padStart(4, '0');
    const m = String(month).padStart(2, '0');
    if (!/^\d{4}$/.test(y) || !/^(0[1-9]|1[0-2])$/.test(m)) throw new Error('달이 올바르지 않습니다.');
    const prefix = `${y}/${m}/`;
    let names;
    try {
      names = await fs.readdir(path.join(root, y, m));
    } catch (err) {
      if (err.code === 'ENOENT') {
        for (const id of noteMemo.keys()) if (id.startsWith(prefix)) noteMemo.delete(id);
        return [];
      }
      throw err;
    }
    const [byNote, people] = await Promise.all([eventsByNote(), depts.stamp()]);
    const seen = new Set();
    const notes = await Promise.all(
      names
        .filter((n) => {
          const hit = NOTE_FILE_RE.exec(n);
          return hit && hit[1] === y && hit[2] === m && isDate(n.slice(0, 10));
        })
        .map(async (n) => {
          const id = `${prefix}${n}`;
          seen.add(id);
          try {
            const full = notePath(id);
            const [stat, metaStat] = await Promise.all([fs.stat(full), statOrNull(metaPath(id))]);
            const sig = `${sigOf(stat)}|${sigOf(metaStat)}|${people}`;
            let hit = noteMemo.get(id);
            if (hit?.sig !== sig) {
              const date = n.slice(0, 10);
              const [text, meta] = await Promise.all([fs.readFile(full, 'utf8'), readMeta(id)]);
              const body = text.replace(/^﻿/, '');
              const w = await depts.who(date, body, meta.from);
              hit = {
                sig,
                item: {
                  id,
                  date,
                  title: titleOf(id, meta),
                  summary: summaryOf(meta, body),
                  points: freshPoints(meta, body),
                  createdAt: meta.createdAt || stat.birthtime.toISOString(),
                  sender: w.sender,
                  dept: w.dept,
                  senderSet: typeof meta.from === 'string', // 사용자가 정했음('모름' 포함)
                },
                dates: await findDates(body, date),
                skip: new Set(dismissedOf(meta)),
              };
              noteMemo.set(id, hit);
            }
            return { ...hit.item, points: [...hit.item.points], found: countLeft(hit.dates, hit.skip, byNote.get(id) ?? []) };
          } catch {
            noteMemo.delete(id);
            return null; // 읽는 사이에 옮겨진 파일
          }
        }),
    );
    for (const id of noteMemo.keys()) if (id.startsWith(prefix) && !seen.has(id)) noteMemo.delete(id);
    return notes
      .filter(Boolean)
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  }

  async function readList(file, key, label) {
    let raw;
    try {
      raw = await fs.readFile(path.join(root, DATA_DIR, file), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      // 깨진 파일 위에 빈 목록을 덮어쓰지 않도록 멈춘다.
      throw new Error(`${label} 파일을 읽을 수 없습니다. 저장 폴더의 _앱데이터를 확인해 주세요.`);
    }
    return data && Array.isArray(data[key]) ? data[key] : [];
  }

  async function readEvents() {
    return (await readList(EVENTS_FILE, 'events', '일정')).filter((e) => e && isDate(e.date));
  }

  async function writeEvents(events) {
    await writeAtomic(path.join(root, DATA_DIR, EVENTS_FILE), JSON.stringify({ version: 1, events }, null, 2));
  }

  async function readLinks() {
    return (await readList(LINKS_FILE, 'links', '즐겨찾기')).filter((l) => l && (typeof l.url === 'string' || typeof l.path === 'string'));
  }

  // 묶음 목록 { name, closed }. 즐겨찾기마다 group(묶음 이름)이 있고, 없으면 묶음 밖이다.
  async function readGroups() {
    return (await readList(LINKS_FILE, 'groups', '즐겨찾기'))
      .filter((g) => g && typeof g.name === 'string' && cleanGroup(g.name))
      .map((g) => ({ name: cleanGroup(g.name), closed: g.closed === true }));
  }

  // 즐겨찾기가 가리키는데 목록에 없는 묶음(손으로 고친 파일 등)은 뒤에 붙인다.
  function fullGroups(groups, links) {
    const out = [];
    const seen = new Set();
    for (const g of groups) if (!seen.has(g.name)) { seen.add(g.name); out.push(g); }
    for (const l of links) {
      const name = l.group ? cleanGroup(l.group) : '';
      if (name && !seen.has(name)) { seen.add(name); out.push({ name, closed: false }); }
    }
    return out;
  }

  async function writeLinks(links, groups) {
    const keep = groups ?? (await readGroups());
    await writeAtomic(path.join(root, DATA_DIR, LINKS_FILE), JSON.stringify({ version: 1, links, groups: fullGroups(keep, links) }, null, 2));
  }

  function listLinks() {
    return serial(readLinks);
  }

  function listLinkGroups() {
    return serial(async () => fullGroups(await readGroups(), await readLinks()));
  }

  // 넣을 묶음 이름을 정한다. 없는 묶음이면 새로 만든다. 빈 값이면 묶음 밖.
  function groupInto(name, groups) {
    const g = cleanGroup(name);
    if (!g) return undefined;
    if (!groups.some((x) => x.name === g)) {
      if (groups.length >= MAX_GROUPS) throw new Error(`묶음은 ${MAX_GROUPS}개까지 만들 수 있습니다.`);
      groups.push({ name: g, closed: false });
    }
    return g;
  }
  const sameGroup = (a, b) => (a.group || '') === (b.group || '');

  // 홈페이지(url)나 파일·폴더·프로그램(path)을 받아 즐겨찾기 한 칸을 만든다. except: 같은지 비교에서 뺄 id
  async function makeLink({ name, url, path: target }, links, except = null) {
    const others = links.filter((l) => l.id !== except);
    if (typeof target === 'string' && target.trim()) {
      const p = normalizeLocalPath(target);
      const kind = await localKind(p);
      const same = others.find((l) => samePath(l.path, p));
      if (same) throw new Error(`이미 있는 바로 가기입니다: ${same.name}`);
      return { name: cleanTitle(name) || localName(p, kind), path: p, kind };
    }
    const href = normalizeUrl(url);
    const same = others.find((l) => l.url === href);
    if (same) throw new Error(`이미 있는 주소입니다: ${same.name}`);
    return { name: cleanTitle(name) || new URL(href).hostname.replace(/^www\./, ''), url: href };
  }

  function addLink({ id, name, url, path: target, createdAt, index, group }) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const link = {
        id: typeof id === 'string' && UUID_RE.test(id) ? id : crypto.randomUUID(),
        ...(await makeLink({ name, url, path: target }, links)),
        createdAt: createdAt || new Date().toISOString(),
      };
      const g = groupInto(group, groups);
      if (g) link.group = g;
      if (links.some((l) => l.id === link.id)) throw new Error('이미 있는 즐겨찾기입니다.');
      links.splice(Number.isInteger(index) ? Math.max(0, Math.min(index, links.length)) : links.length, 0, link);
      await writeLinks(links, groups);
      return link;
    });
  }

  // patch에 group이 있으면 묶음도 바꾼다(빈 값이면 묶음 밖으로).
  function updateLink(id, patch) {
    const { name, url, path: target } = patch ?? {};
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const i = links.findIndex((l) => l.id === id);
      if (i < 0) throw new Error('즐겨찾기를 찾을 수 없습니다.');
      const { url: _u, path: _p, kind: _k, group: oldGroup, ...rest } = links[i];
      const group = patch && Object.hasOwn(patch, 'group') ? groupInto(patch.group, groups) : oldGroup;
      links[i] = { ...rest, ...(await makeLink({ name, url, path: target }, links, id)), ...(group ? { group } : {}) };
      await writeLinks(links, groups);
      return links[i];
    });
  }

  // 같은 묶음 안에서 앞뒤로 한 칸 옮긴다.
  function moveLink(id, by) {
    return serial(async () => {
      const links = await readLinks();
      const from = links.findIndex((l) => l.id === id);
      if (from < 0) return;
      const step = by < 0 ? -1 : 1;
      let to = from + step;
      while (to >= 0 && to < links.length && !sameGroup(links[to], links[from])) to += step;
      if (to < 0 || to >= links.length) return;
      [links[from], links[to]] = [links[to], links[from]];
      await writeLinks(links);
    });
  }

  // 끌어다 놓기: 다른 즐겨찾기(targetId)의 앞이나 뒤로 옮기고, 그 즐겨찾기의 묶음에 넣는다.
  function placeLinkNear(id, targetId, after) {
    return serial(async () => {
      const links = await readLinks();
      const from = links.findIndex((l) => l.id === id);
      if (from < 0 || !links.some((l) => l.id === targetId)) throw new Error('즐겨찾기를 찾을 수 없습니다.');
      if (id === targetId) return;
      const [link] = links.splice(from, 1);
      const target = links.find((l) => l.id === targetId);
      const { group: _g, ...plain } = link;
      const moved = target.group ? { ...plain, group: target.group } : plain;
      links.splice(links.indexOf(target) + (after ? 1 : 0), 0, moved);
      await writeLinks(links);
    });
  }

  // 묶음을 바꾼다. 그 묶음의 맨 뒤로 간다. group이 빈 값이면 묶음 밖으로.
  function setLinkGroup(id, group) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const from = links.findIndex((l) => l.id === id);
      if (from < 0) throw new Error('즐겨찾기를 찾을 수 없습니다.');
      const g = groupInto(group, groups);
      const [link] = links.splice(from, 1);
      const { group: _g, ...plain } = link;
      const moved = g ? { ...plain, group: g } : plain;
      let at = -1;
      links.forEach((l, i) => { if (sameGroup(l, moved)) at = i; });
      links.splice(at >= 0 ? at + 1 : links.length, 0, moved);
      await writeLinks(links, groups);
      return moved;
    });
  }

  function addLinkGroup(name) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const g = cleanGroup(name);
      if (!g) throw new Error('묶음 이름을 적어 주세요.');
      if (groups.some((x) => x.name === g)) throw new Error(`이미 있는 묶음입니다: ${g}`);
      groupInto(g, groups);
      await writeLinks(links, groups);
      return g;
    });
  }

  function renameLinkGroup(oldName, name) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const g = cleanGroup(name);
      const i = groups.findIndex((x) => x.name === oldName);
      if (i < 0) throw new Error('묶음을 찾을 수 없습니다.');
      if (!g) throw new Error('묶음 이름을 적어 주세요.');
      if (g !== oldName && groups.some((x) => x.name === g)) throw new Error(`이미 있는 묶음입니다: ${g}`);
      groups[i] = { ...groups[i], name: g };
      for (const l of links) if (l.group === oldName) l.group = g;
      await writeLinks(links, groups);
      return g;
    });
  }

  // 묶음만 없앤다. 그 안의 즐겨찾기는 지우지 않고 묶음 밖으로 꺼낸다. 되돌릴 때 쓸 값을 돌려준다.
  function removeLinkGroup(name) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const index = groups.findIndex((x) => x.name === name);
      if (index < 0) throw new Error('묶음을 찾을 수 없습니다.');
      const [group] = groups.splice(index, 1);
      const ids = [];
      for (const l of links) if (l.group === name) { ids.push(l.id); delete l.group; }
      await writeLinks(links, groups);
      return { name, index, closed: group.closed, ids };
    });
  }

  function restoreLinkGroup({ name, index, closed, ids = [] } = {}) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const g = cleanGroup(name);
      if (!g) throw new Error('묶음 이름이 없습니다.');
      if (!groups.some((x) => x.name === g)) {
        if (groups.length >= MAX_GROUPS) throw new Error(`묶음은 ${MAX_GROUPS}개까지 만들 수 있습니다.`);
        groups.splice(Math.max(0, Math.min(Number(index) || 0, groups.length)), 0, { name: g, closed: closed === true });
      }
      const back = new Set(Array.isArray(ids) ? ids : []);
      for (const l of links) if (back.has(l.id) && !l.group) l.group = g;
      await writeLinks(links, groups);
      return g;
    });
  }

  function moveLinkGroup(name, by) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const from = groups.findIndex((x) => x.name === name);
      const to = from + (by < 0 ? -1 : 1);
      if (from < 0 || to < 0 || to >= groups.length) return;
      [groups[from], groups[to]] = [groups[to], groups[from]];
      await writeLinks(links, groups);
    });
  }

  // 묶음 접기·펴기. 담벼락과 떼어 둔 창이 같이 따른다.
  function setLinkGroupClosed(name, closed) {
    return serial(async () => {
      const links = await readLinks();
      const groups = fullGroups(await readGroups(), links);
      const g = groups.find((x) => x.name === name);
      if (!g) throw new Error('묶음을 찾을 수 없습니다.');
      g.closed = Boolean(closed);
      await writeLinks(links, groups);
    });
  }

  // 끌어다 놓은 자리(0부터)로 옮긴다.
  function placeLink(id, index) {
    return serial(async () => {
      const links = await readLinks();
      const from = links.findIndex((l) => l.id === id);
      if (from < 0) throw new Error('즐겨찾기를 찾을 수 없습니다.');
      const to = Math.max(0, Math.min(Math.trunc(Number(index)) || 0, links.length - 1));
      if (to === from) return;
      const [link] = links.splice(from, 1);
      links.splice(to, 0, link);
      await writeLinks(links);
    });
  }

  function removeLink(id) {
    return serial(async () => {
      const links = await readLinks();
      const index = links.findIndex((l) => l.id === id);
      if (index < 0) throw new Error('즐겨찾기를 찾을 수 없습니다.');
      const [link] = links.splice(index, 1);
      await writeLinks(links);
      return { ...link, index };
    });
  }

  // 저장된 값이 손으로 바뀌었을 수 있어 열기 직전에 주소·경로를 다시 검사한다.
  async function linkTarget(id) {
    const link = (await listLinks()).find((l) => l.id === id);
    if (!link) throw new Error('즐겨찾기를 찾을 수 없습니다.');
    if (typeof link.path === 'string') return { name: link.name, path: normalizeLocalPath(link.path), kind: link.kind };
    return { name: link.name, url: normalizeUrl(link.url) };
  }

  async function linkUrl(id) {
    const target = await linkTarget(id);
    if (!target.url) throw new Error('홈페이지 즐겨찾기가 아닙니다.');
    return target.url;
  }

  function listEvents() {
    return serial(readEvents);
  }

  // source·importKey·updatedAt: 지운 일정을 되돌릴 때(문서에서 가져온 일정이면 그 표시까지 그대로) 쓴다.
  function addEvent({ id, date, time, title, noteId, remind, todo, doneAt, createdAt, source, importKey: key, updatedAt, until, repeat, skip }) {
    return serial(async () => {
      assertDate(date);
      const t = cleanTitle(title);
      if (!t) throw new Error('일정 제목을 적어 주세요.');
      if (time && !TIME_RE.test(time)) throw new Error('시간이 올바르지 않습니다.');
      if (noteId) notePath(noteId);
      const events = await readEvents();
      const event = {
        id: typeof id === 'string' && UUID_RE.test(id) ? id : crypto.randomUUID(),
        date,
        time: time || null,
        title: t,
        noteId: noteId || null,
        remind: cleanRemind(remind),
        todo: Boolean(todo),
        doneAt: todo && ISO(doneAt) ? doneAt : null,
        createdAt: createdAt || new Date().toISOString(),
      };
      // 여러 날 일정(until)과 반복(repeat, 이 날만 지운 것 skip). 반복 일정은 할 일로 두지 않는다.
      const span = cleanSpan(date, until);
      if (span) event.until = span;
      const rule = cleanRepeat(date, repeat);
      if (rule) {
        event.repeat = rule;
        event.todo = false;
        event.doneAt = null;
        const skipped = cleanSkip(date, skip);
        if (skipped.length) event.skip = skipped;
      }
      const src = typeof source === 'string' ? cleanTitle(source) : '';
      if (src) {
        event.source = src;
        if (typeof key === 'string' && key.length <= 300) event.importKey = key;
        if (ISO(updatedAt)) event.updatedAt = updatedAt;
      }
      if (events.some((e) => e.id === event.id)) throw new Error('이미 있는 일정입니다.');
      await writeEvents([...events, event]);
      // 지웠다가 되돌린 가져온 일정은 '지운 것' 목록에서 뺀다.
      if (event.source && event.importKey) await setDismissed(event.source, (keys) => keys.filter((k) => k !== event.importKey));
      return event;
    });
  }

  // 고치기 전 일정도 함께 돌려줘서 되돌릴 수 있게 한다.
  // until·repeat: 넘기면 바꾸고(null이면 없앰), 안 넘기면 그대로 둔다.
  function updateEvent(id, { date, time, title, remind, todo, until, repeat }) {
    return serial(async () => {
      assertDate(date);
      const t = cleanTitle(title);
      if (!t) throw new Error('일정 제목을 적어 주세요.');
      if (time && !TIME_RE.test(time)) throw new Error('시간이 올바르지 않습니다.');
      const events = await readEvents();
      const i = events.findIndex((e) => e.id === id);
      if (i < 0) throw new Error('일정을 찾을 수 없습니다.');
      const before = events[i];
      events[i] = { ...before, date, time: time || null, title: t, updatedAt: new Date().toISOString() };
      if (remind !== undefined) events[i].remind = cleanRemind(remind);
      if (todo !== undefined) {
        events[i].todo = Boolean(todo);
        if (!todo) events[i].doneAt = null;
      }
      if (until !== undefined) {
        const span = cleanSpan(date, until);
        if (span) events[i].until = span; else delete events[i].until;
      } else if (events[i].until && !cleanSpan(date, events[i].until)) delete events[i].until;
      if (repeat !== undefined) {
        const rule = cleanRepeat(date, repeat);
        if (rule) events[i].repeat = rule; else { delete events[i].repeat; delete events[i].skip; }
      }
      if (events[i].repeat) {
        events[i].repeat = cleanRepeat(date, events[i].repeat) ?? { freq: events[i].repeat.freq };
        events[i].todo = false;
        events[i].doneAt = null;
        const skipped = cleanSkip(date, events[i].skip);
        if (skipped.length) events[i].skip = skipped; else delete events[i].skip;
      }
      await writeEvents(events);
      return { before, after: events[i] };
    });
  }

  // 반복 일정에서 이 날만 지우기(skip에 더함) / 되돌리기(skip에서 뺌)
  function skipOccurrence(id, day, back = false) {
    return serial(async () => {
      const events = await readEvents();
      const i = events.findIndex((e) => e.id === id);
      if (i < 0) throw new Error('일정을 찾을 수 없습니다.');
      if (!events[i].repeat) throw new Error('반복 일정이 아닙니다.');
      assertDate(day);
      const before = events[i];
      const skipped = cleanSkip(before.date, back ? (before.skip ?? []).filter((k) => k !== day) : [...(before.skip ?? []), day]);
      events[i] = { ...before };
      if (skipped.length) events[i].skip = skipped; else delete events[i].skip;
      await writeEvents(events);
      return { before, after: events[i] };
    });
  }

  // 할 일을 끝냄으로 두거나 다시 할 일로 돌린다.
  function setEventDone(id, done) {
    return serial(async () => {
      const events = await readEvents();
      const i = events.findIndex((e) => e.id === id);
      if (i < 0) throw new Error('일정을 찾을 수 없습니다.');
      if (!events[i].todo) throw new Error('할 일이 아닙니다.');
      const before = events[i];
      events[i] = { ...before, doneAt: done ? new Date().toISOString() : null };
      await writeEvents(events);
      return { before, after: events[i] };
    });
  }

  function removeEvent(id) {
    return serial(async () => {
      const events = await readEvents();
      const target = events.find((e) => e.id === id);
      if (!target) throw new Error('일정을 찾을 수 없습니다.');
      await writeEvents(events.filter((e) => e.id !== id));
      // 문서에서 가져온 일정을 지우면, 같은 문서를 다시 넣어도 되살리지 않게 적어 둔다.
      if (target.source && target.importKey) await setDismissed(target.source, (keys) => [...keys, target.importKey]);
      return target;
    });
  }

  // 문서에서 가져온 일정 묶음(source, 예: '학사일정 2027')을 통째로 바꾼다. 같은 문서를 고쳐 다시 넣어도 두 번 들어가지 않는다.
  const MAX_IMPORT = 3000;
  // 가져온 일정 하나를 알아보는 표: 가져올 때의 날짜·시간·제목(나중에 고쳐도 이 표는 그대로 둔다)
  const importKey = (e) => `${e.date}|${e.time ?? ''}|${e.title}`;
  // 가져온 일정 가운데 사용자가 지운 것(묶음별 importKey 목록). 같은 문서를 다시 넣어도 되살리지 않으려고 적어 둔다.
  const IMPORTS_FILE = '가져온 일정.json';
  async function readImports() {
    try {
      const data = JSON.parse(await fs.readFile(path.join(root, DATA_DIR, IMPORTS_FILE), 'utf8'));
      const dismissed = {};
      for (const [src, keys] of Object.entries(data?.dismissed ?? {})) if (Array.isArray(keys)) dismissed[src] = keys.filter((k) => typeof k === 'string').slice(-MAX_IMPORT);
      return { dismissed };
    } catch {
      return { dismissed: {} };
    }
  }
  async function writeImports(data) {
    await writeAtomic(path.join(root, DATA_DIR, IMPORTS_FILE), JSON.stringify({ version: 1, ...data }, null, 2));
  }
  async function setDismissed(src, change) {
    const data = await readImports();
    const next = [...new Set(change(data.dismissed[src] ?? []))].slice(-MAX_IMPORT);
    if (next.length) data.dismissed[src] = next; else delete data.dismissed[src];
    await writeImports(data);
  }
  const edited = (e) => Boolean(e.updatedAt); // 날짜·시간·제목·알림을 담벼락에서 고친 것

  // 문서에서 가져온 일정 묶음(source, 예: '학사일정 2027')을 새것으로 바꾼다. 같은 문서를 고쳐 다시 넣어도 두 번 들어가지 않는다.
  // keepEdits(기본): 담벼락에서 직접 고친 일정은 그대로 두고(그 일정의 원래 줄은 새로 넣지 않음), 직접 지운 일정은 다시 넣지 않는다.
  // keepEdits = false: 고친 것·지운 것까지 모두 문서대로 새로 넣는다.
  function replaceEventsFrom(source, list, { keepEdits = true } = {}) {
    return serial(async () => {
      const src = cleanTitle(source);
      if (!src) throw new Error('가져온 곳 이름이 없습니다.');
      if (!Array.isArray(list)) throw new Error('일정 목록이 올바르지 않습니다.');
      if (list.length > MAX_IMPORT) throw new Error(`한 번에 ${MAX_IMPORT}개까지 넣을 수 있습니다.`);
      const at = new Date().toISOString();
      const items = list.map((e) => {
        assertDate(e?.date);
        const title = cleanTitle(e.title);
        if (!title) throw new Error('제목이 없는 일정이 있습니다.');
        return { date: e.date, time: typeof e.time === 'string' && TIME_RE.test(e.time) ? e.time : null, title };
      });
      const events = await readEvents();
      const mine = events.filter((e) => e.source === src);
      const imports = await readImports();
      const dismissedBefore = imports.dismissed[src] ?? [];
      const kept = keepEdits ? mine.filter(edited) : [];
      const skip = new Set(keepEdits ? [...kept.map((e) => e.importKey).filter(Boolean), ...dismissedBefore] : []);
      const made = items.filter((e) => !skip.has(importKey(e))).map((e) => ({ id: crypto.randomUUID(), ...e, noteId: null, remind: null, todo: false, doneAt: null, createdAt: at, source: src, importKey: importKey(e) }));
      const before = mine.filter((e) => !kept.includes(e));
      await writeEvents([...events.filter((e) => e.source !== src), ...kept, ...made]);
      if (!keepEdits && dismissedBefore.length) await setDismissed(src, () => []);
      return { before, after: made, kept: kept.length, skipped: items.length - made.length, dismissedBefore };
    });
  }

  // replaceEventsFrom 되돌리기: 넣은 것을 빼고 전에 있던 것을 그대로(같은 id로) 돌려놓는다. 지운 것 목록도 그때대로.
  function undoReplaceEvents(addedIds, before, { source, dismissed } = {}) {
    return serial(async () => {
      const added = new Set(addedIds);
      const events = (await readEvents()).filter((e) => !added.has(e.id));
      const have = new Set(events.map((e) => e.id));
      await writeEvents([...events, ...before.filter((e) => e && isDate(e.date) && !have.has(e.id))]);
      if (source && Array.isArray(dismissed)) await setDismissed(source, () => dismissed);
      return { removed: added.size, restored: before.length };
    });
  }

  // 미리 보기용: 이 묶음에 들어 있는 일정, 그 가운데 직접 고친 것, 직접 지운 것의 수
  function importStatus(source) {
    return serial(async () => {
      const mine = (await readEvents()).filter((e) => e.source === source);
      const dismissed = (await readImports()).dismissed[source] ?? [];
      const editedKeys = mine.filter(edited).map((e) => e.importKey).filter(Boolean);
      // heldKeys: 다시 넣을 때 '그대로 두기'면 넣지 않을 줄(직접 고친 일정의 원래 줄, 지운 일정)
      return { total: mine.length, edited: mine.filter(edited).length, dismissed: dismissed.length, heldKeys: [...new Set([...editedKeys, ...dismissed])] };
    });
  }
  const countEventsFrom = async (source) => (await importStatus(source)).total;

  return {
    replaceEventsFrom,
    undoReplaceEvents,
    skipOccurrence,
    countEventsFrom,
    importStatus,
    root,
    depts,
    dismissFound,
    foundCount,
    setEventDone,
    ensure,
    saveAi,
    notePath,
    createNote,
    readNote,
    updateNote,
    moveNote,
    archiveNote,
    restoreNote,
    listArchived,
    readArchived,
    search,
    listNotes,
    listEvents,
    addEvent,
    updateEvent,
    removeEvent,
    listLinks,
    listLinkGroups,
    addLink,
    updateLink,
    moveLink,
    placeLink,
    placeLinkNear,
    setLinkGroup,
    addLinkGroup,
    renameLinkGroup,
    removeLinkGroup,
    restoreLinkGroup,
    moveLinkGroup,
    setLinkGroupClosed,
    removeLink,
    linkUrl,
    linkTarget,
  };
}

module.exports = { createStore, titleFromText, fileSafe, isDate, normalizeUrl, writeAtomic };
