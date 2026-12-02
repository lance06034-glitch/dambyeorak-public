// 파일함 여러 개를 만들고, 이름과 규칙을 바꾸는 부분. 설정은 _앱데이터\파일함.json에 둔다.
// 파일함을 없애도 폴더와 파일은 그대로 남긴다.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { FILES_DIR, KIND_NAMES, NO_RULES, PLACES, createFileBox, kindOf, matches, whyNot, dated, placeFor, hasConditions, checkPattern, safeName, inside, exists } = require('./files.cjs');

const DATA_FILE = path.join('_앱데이터', '파일함.json');
const DEFAULT_ID = 'default';
const GROUPS = ['folder', 'kind', 'date'];
const MAX_BOXES = 50;

const words = (value) => (Array.isArray(value) ? value : String(value ?? '').split(','))
  .map((w) => String(w).trim())
  .filter(Boolean)
  .slice(0, 30)
  .map((w) => w.slice(0, 60));

function cleanSettings(input = {}, base = {}) {
  const r = { ...NO_RULES, ...(base.rules ?? {}), ...(input.rules ?? {}) };
  const place = PLACES.includes(input.place) ? input.place : base.place ?? 'none';
  const pattern = String(input.pattern ?? base.pattern ?? '').trim().slice(0, 120);
  if (place === 'custom') {
    if (!pattern) throw new Error('하위 폴더 규칙을 적어 주세요.');
    checkPattern(pattern);
  }
  const days = Math.trunc(Number(r.days));
  return {
    rules: {
      kinds: KIND_NAMES.filter((k) => Array.isArray(r.kinds) && r.kinds.includes(k)),
      exts: [...new Set(words(r.exts).map((e) => e.replace(/^[.*]+/, '').toLowerCase()).filter((e) => /^[\p{L}\p{N}_-]{1,12}$/u.test(e)))],
      include: words(r.include),
      exclude: words(r.exclude),
      days: Number.isFinite(days) && days > 0 ? Math.min(days, 36500) : 0,
      sub: r.sub !== false,
    },
    place,
    pattern,
    datePrefix: Boolean(input.datePrefix ?? base.datePrefix ?? false),
    auto: Boolean(input.auto ?? base.auto ?? false),
    group: GROUPS.includes(input.group) ? input.group : base.group ?? 'folder',
  };
}

// 저장하기 전에 파일 이름 하나로 규칙을 시험해 본다. 실제 파일은 읽지도 쓰지도 않는다.
function tryOut(input, rawName, now = new Date()) {
  const s = cleanSettings(input);
  const name = path.basename(String(rawName ?? '').trim().replaceAll('\\', '/'));
  if (!name) throw new Error('파일 이름을 적어 주세요.');
  const kind = kindOf(name);
  const place = [...placeFor(s, { name, isDir: false }, now), s.datePrefix ? dated(name, now) : name];
  const why = whyNot({ id: place.join('/'), name, kind }, s.rules, now) ?? (!s.rules.sub && place.length > 1 ? '하위 폴더에 들어가는데 하위 폴더를 보지 않습니다' : null);
  const takes = s.auto && hasConditions(s.rules) && matches({ id: name, name, kind }, { ...s.rules, days: 0 }, now);
  return { visible: why === null, why, kind, path: place.join(' › '), takes };
}

const cleanName = (value) => Array.from(String(value ?? '').replace(/\s+/g, ' ').trim()).slice(0, 40).join('');
// 파일함 폴더 안에 둔 것은 폴더 이름 하나로만 적는다.
const isInside = (v) => typeof v === 'string' && (v === '' || safeName(v) === v);

function isBox(b) {
  return Boolean(b) && typeof b.id === 'string' && b.id !== '' && typeof b.name === 'string' && b.name !== ''
    && (isInside(b.inside) || (typeof b.outside === 'string' && path.isAbsolute(b.outside)));
}

function createBoxes(root, writeAtomic) {
  const home = path.join(path.resolve(root), FILES_DIR);
  const file = path.join(path.resolve(root), DATA_FILE);
  const removed = new Map(); // 없앤 파일함을 되돌릴 때 쓴다.
  const moved = new Map(); // 옮긴 파일을 되돌릴 때 쓴다.

  let queue = Promise.resolve();
  function serial(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  async function readRaw() {
    let text;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    try {
      const data = JSON.parse(text.replace(/^﻿/, ''));
      if (data && Array.isArray(data.boxes)) return data.boxes;
    } catch {
      // 아래에서 알린다.
    }
    // 깨진 파일 위에 빈 목록을 덮어쓰지 않도록 멈춘다.
    throw new Error('파일함 설정 파일을 읽을 수 없습니다. 저장 폴더의 _앱데이터를 확인해 주세요.');
  }

  // 읽을 수 없는 항목은 화면에는 빼고 파일에는 그대로 남긴다.
  async function readAll() {
    const raw = await readRaw();
    if (!raw.some((b) => isBox(b) && b.id === DEFAULT_ID)) raw.unshift({ id: DEFAULT_ID, name: '파일함', inside: '' });
    return raw;
  }

  const write = (boxes) => writeAtomic(file, JSON.stringify({ version: 1, boxes }, null, 2));
  const dirOf = (b) => (typeof b.outside === 'string' ? path.resolve(b.outside) : path.join(home, b.inside));
  const tidy = (b) => {
    let settings;
    try {
      settings = cleanSettings(b);
    } catch {
      settings = cleanSettings({ ...b, place: 'none' });
    }
    return { id: b.id, name: b.name, ...settings };
  };

  async function load(id) {
    const all = (await readAll()).filter(isBox);
    const raw = all.find((b) => b.id === id);
    if (!raw) throw new Error('파일함을 찾을 수 없습니다.');
    const dir = dirOf(raw);
    const others = all.filter((b) => b.id !== id).map(dirOf).filter((d) => d !== dir && inside(dir, d));
    return { box: tidy(raw), folder: createFileBox(dir, { skip: others }) };
  }

  async function list() {
    const all = (await readAll()).filter(isBox);
    return all.map((b) => ({ ...tidy(b), path: dirOf(b), outside: typeof b.outside === 'string', fixed: b.id === DEFAULT_ID }));
  }

  function assertName(name, all, self) {
    if (!name) throw new Error('파일함 이름을 적어 주세요.');
    if (all.some((b) => isBox(b) && b.id !== self && b.name.toLowerCase() === name.toLowerCase())) throw new Error('같은 이름의 파일함이 있습니다.');
  }

  // 다른 파일함이 쓰지 않는 폴더 이름. adopt면 이미 있는 폴더를 그대로 쓴다.
  async function freeFolder(name, all, self, adopt) {
    const base = safeName(name);
    if (!base) throw new Error('폴더 이름으로 쓸 수 있는 글자를 넣어 주세요.');
    const used = new Set(all.filter((b) => isBox(b) && b.id !== self).map((b) => dirOf(b).toLowerCase()));
    for (let n = 1; n < 1000; n++) {
      const inner = n === 1 ? base : `${base}_${n}`;
      const full = path.join(home, inner);
      if (used.has(full.toLowerCase())) continue;
      if (!adopt && (await exists(full))) continue;
      return inner;
    }
    throw new Error('같은 이름의 폴더가 너무 많습니다.');
  }

  // outside: 있는 폴더를 연결할 때의 전체 경로. 없으면 파일함 폴더 안에 새로 만든다.
  function create({ name: rawName, outside, ...settings } = {}) {
    return serial(async () => {
      const all = await readAll();
      if (all.length >= MAX_BOXES) throw new Error(`파일함은 ${MAX_BOXES}개까지 만들 수 있습니다.`);
      const name = cleanName(rawName);
      assertName(name, all);
      const box = { id: crypto.randomUUID(), name, ...cleanSettings(settings) };
      if (outside) {
        const full = path.resolve(outside);
        if (!(await fs.stat(full).catch(() => null))?.isDirectory()) throw new Error('연결할 폴더를 찾을 수 없습니다.');
        if (all.some((b) => isBox(b) && dirOf(b).toLowerCase() === full.toLowerCase())) throw new Error('이미 다른 파일함에서 쓰는 폴더입니다.');
        if (path.dirname(full) === home && safeName(path.basename(full)) === path.basename(full)) box.inside = path.basename(full);
        else box.outside = full;
      } else {
        box.inside = await freeFolder(name, all, null, true);
        await fs.mkdir(path.join(home, box.inside), { recursive: true });
      }
      await write([...all, box]);
      return { id: box.id };
    });
  }

  // renameFolder: 파일함 폴더 안에 만든 것이면 폴더 이름도 함께 바꾼다.
  function update(id, { name: rawName, renameFolder = false, ...settings } = {}) {
    return serial(async () => {
      const all = await readAll();
      const i = all.findIndex((b) => isBox(b) && b.id === id);
      if (i < 0) throw new Error('파일함을 찾을 수 없습니다.');
      const old = all[i];
      const name = rawName === undefined ? old.name : cleanName(rawName);
      assertName(name, all, id);
      const next = { ...old, name, ...cleanSettings(settings, tidy(old)) };
      let kept = false;
      const wanted = safeName(name);
      if (renameFolder && old.inside && wanted && wanted !== old.inside) {
        const sameFolder = wanted.toLowerCase() === old.inside.toLowerCase();
        const inner = sameFolder ? wanted : await freeFolder(name, all, id, false);
        const from = path.join(home, old.inside);
        try {
          if (await exists(from)) await fs.rename(from, path.join(home, inner));
          next.inside = inner;
        } catch {
          kept = true; // 안의 파일을 쓰고 있으면 폴더 이름은 그대로 둔다.
        }
      }
      all[i] = next;
      await write(all);
      return { id, kept };
    });
  }

  function move(id, by) {
    return serial(async () => {
      const all = await readAll();
      const shown = all.filter(isBox);
      const at = shown.findIndex((b) => b.id === id);
      const other = shown[at + Math.sign(Number(by) || 0)];
      if (at < 0 || !other || other.id === id) return;
      const a = all.indexOf(shown[at]);
      const b = all.indexOf(other);
      [all[a], all[b]] = [all[b], all[a]];
      await write(all);
    });
  }

  function remove(id) {
    return serial(async () => {
      if (id === DEFAULT_ID) throw new Error('기본 파일함은 없앨 수 없습니다. 이름과 규칙은 바꿀 수 있습니다.');
      const all = await readAll();
      const box = all.find((b) => isBox(b) && b.id === id);
      if (!box) throw new Error('파일함을 찾을 수 없습니다.');
      await write(all.filter((b) => b !== box));
      removed.set(id, box);
      return { id, name: box.name };
    });
  }

  function restore(id) {
    return serial(async () => {
      const box = removed.get(id);
      if (!box) throw new Error('되돌릴 파일함이 없습니다.');
      const all = await readAll();
      assertName(box.name, all);
      if (all.some((b) => isBox(b) && dirOf(b).toLowerCase() === dirOf(box).toLowerCase())) throw new Error('이미 다른 파일함에서 쓰는 폴더입니다.');
      await write([...all, box]);
      removed.delete(id);
      return { id };
    });
  }

  // 파일함을 정하지 않고 놓은 파일은 '자동으로 넣기'를 켠 파일함 가운데 처음 맞는 곳에 넣는다.
  async function route(source) {
    const name = path.basename(String(source));
    const isDir = Boolean((await fs.stat(String(source)).catch(() => null))?.isDirectory());
    const probe = { id: name, name, kind: isDir ? '폴더' : kindOf(name) };
    const hit = (await list()).find((b) => b.auto && hasConditions(b.rules) && matches(probe, { ...b.rules, days: 0 }));
    return hit?.id ?? DEFAULT_ID;
  }

  async function add(paths, id) {
    if (!Array.isArray(paths) || paths.length === 0) throw new Error('넣을 파일이 없습니다.');
    const byBox = new Map();
    for (const p of paths) {
      const to = id ?? (await route(p));
      byBox.set(to, [...(byBox.get(to) ?? []), p]);
    }
    const added = [];
    const failed = [];
    for (const [to, list_] of byBox) {
      const { box, folder } = await load(to);
      const r = await folder.add(list_, box);
      for (const f of r.added) {
        const name = path.posix.basename(f);
        const isDir = Boolean((await fs.stat(path.join(folder.dir, ...f.split('/'))).catch(() => null))?.isDirectory());
        // 이 파일함의 규칙에 안 맞아 목록에 보이지 않을 파일인지
        const hidden = !isDir && (!matches({ id: f, name, kind: kindOf(name) }, box.rules) || (!box.rules.sub && f.includes('/')));
        added.push({ file: f, box: box.id, boxName: box.name, hidden });
      }
      failed.push(...r.failed);
    }
    return { added, failed };
  }

  // 이 파일함의 규칙에 안 맞아 목록에 보이지 않을 파일인지
  const isHidden = (box, file) => {
    const name = path.posix.basename(file);
    return !matches({ id: file, name, kind: kindOf(name) }, { ...box.rules, days: 0 }) || (!box.rules.sub && file.includes('/'));
  };

  // 파일을 끌어다 놓은 파일함으로 옮긴다. 되돌릴 때 쓸 표(undo)를 함께 돌려준다.
  async function moveFile(from, fileId, to) {
    if (from === to) throw new Error('이미 이 파일함에 있습니다.');
    const [a, b] = [await load(from), await load(to)];
    const source = await a.folder.resolve(fileId);
    const r = await b.folder.take(source, b.box);
    let undo = null;
    if (!r.copied) {
      undo = crypto.randomUUID();
      moved.set(undo, { from: source, to: r.full });
    }
    return { box: to, boxName: b.box.name, file: r.file, hidden: isHidden(b.box, r.file), copied: r.copied, undo };
  }

  async function undoMove(key) {
    const m = moved.get(key);
    if (!m) throw new Error('되돌릴 것이 없습니다.');
    if (await exists(m.from)) throw new Error('원래 자리에 같은 이름의 파일이 있어 되돌리지 못했습니다.');
    await fs.mkdir(path.dirname(m.from), { recursive: true });
    await fs.rename(m.to, m.from);
    moved.delete(key);
  }

  return {
    list, create, update, move, remove, restore, add, moveFile, undoMove,
    files: async (id, withHidden = false) => {
      const { box, folder } = await load(id);
      return folder.list(box.rules, new Date(), Boolean(withHidden));
    },
    resolve: async (id, fileId) => (await load(id)).folder.resolve(fileId),
    ensure: async (id) => (await load(id)).folder.ensure(),
  };
}

module.exports = { createBoxes, tryOut, DEFAULT_ID };
