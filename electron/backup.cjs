// 기록 폴더를 다른 폴더에 복사해 둔다. 기록 폴더는 읽기만 한다.
// 원칙: 백업에서도 지우거나 덮어쓰지 않는다. 바뀌거나 없어진 파일의 옛것은 '이전\날짜'로 옮겨 둔다.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const BASE = '담벼락백업';
const LATEST = '최신';
const OLD = '이전';
const MARK = '백업정보.json';
const GUIDE = '읽어 주세요.txt';
const PART = /\.담벼락복사중-[0-9a-f]{8}$/; // 복사하다 만 파일
const SKIP = /(\.[0-9a-f-]{36}\.tmp$)|(^~\$)|(^desktop\.ini$)|(^thumbs\.db$)/i;
const STOP = ['ENOSPC', 'EROFS', 'ENODEV', 'EIO', 'ENXIO']; // 더 해 봐야 소용없는 오류

const GUIDE_TEXT = `담벼락 기록을 복사해 둔 곳입니다.

최신  마지막으로 백업한 기록 전체입니다.
이전  바뀌거나 없어진 파일의 옛것이 날짜별로 들어 있습니다.
      공간이 모자라면 오래된 날짜 폴더는 지워도 됩니다.

기록을 되살리려면
1. '최신' 폴더를 통째로 복사해 문서 폴더 같은 다른 곳에 붙여넣습니다.
2. 담벼락의 설정 > 저장 폴더 > 폴더 바꾸기에서 붙여넣은 폴더를 고릅니다.

'최신' 폴더를 바로 저장 폴더로 쓰거나 고치지 마세요.
`;

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (child, parent) => {
  const rel = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase());
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
// 바로 가기 폴더를 따라간 진짜 위치. 아직 없는 폴더는 있는 데까지 따라간다.
async function real(p) {
  const full = path.resolve(p);
  try {
    return await fs.realpath(full);
  } catch {
    const up = path.dirname(full);
    return up === full ? full : path.join(await real(up), path.basename(full));
  }
}
const isFolder = async (p) => {
  try {
    return (await fs.stat(p)).isDirectory();
  } catch {
    return false;
  }
};
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fileSafe = (name) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim().replace(/[. ]+$/, '') || '기록';

async function readMark(home) {
  try {
    const mark = JSON.parse(await fs.readFile(path.join(home, MARK), 'utf8'));
    return mark?.app === '담벼락' && typeof mark.root === 'string' && typeof mark.computer === 'string' ? mark : null;
  } catch {
    return null;
  }
}

// 고른 폴더 안에 '담벼락백업'을 만들어 쓴다. 이미 백업 폴더를 골랐으면 그대로 쓴다.
async function folderFor(picked) {
  if (await readMark(picked)) return path.dirname(picked);
  return path.basename(picked) === BASE ? picked : path.join(picked, BASE);
}

// 백업 안의 폴더인지. 여기를 저장 폴더로 쓰면 백업이 망가진다.
async function isBackup(folder) {
  for (let p = path.resolve(folder), n = 0; n < 4; p = path.dirname(p), n++) if (await readMark(p)) return true;
  return false;
}

async function assertApart(root, dir) {
  const [r, d] = [await real(root), await real(dir)];
  if (inside(d, r)) throw new Error('백업 폴더가 저장 폴더 안에 있습니다. 다른 폴더를 골라 주세요.');
  if (inside(r, d)) throw new Error('저장 폴더가 백업 폴더 안에 있습니다. 다른 폴더를 골라 주세요.');
}

// 폴더 안의 모든 파일. 바로 가기 폴더는 따라가지 않는다.
async function scan(dir) {
  const files = new Map(); // 소문자 경로 → { rel, size, time }
  async function walk(at, rel) {
    let items;
    try {
      items = await fs.readdir(at, { withFileTypes: true });
    } catch (err) {
      if (err.code === 'ENOENT' && rel) return; // 읽는 사이에 없어진 폴더
      throw err;
    }
    const names = [];
    for (const i of items) {
      const child = rel ? `${rel}${path.sep}${i.name}` : i.name;
      if (i.isSymbolicLink() || SKIP.test(i.name) || PART.test(i.name)) continue;
      if (i.isDirectory()) await walk(path.join(at, i.name), child);
      else if (i.isFile()) names.push(child);
    }
    for (let n = 0; n < names.length; n += 64) {
      await Promise.all(names.slice(n, n + 64).map(async (child) => {
        try {
          const s = await fs.stat(path.join(dir, child));
          files.set(child.toLowerCase(), { rel: child, size: s.size, time: s.mtimeMs });
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
        }
      }));
    }
  }
  await walk(dir, '');
  return files;
}

// 이 PC의 이 저장 폴더를 백업하는 곳. 다른 PC나 다른 저장 폴더의 백업과 섞이지 않게 한다.
async function findHome(dir, root, computer) {
  const names = (await fs.readdir(dir, { withFileTypes: true })).filter((i) => i.isDirectory()).map((i) => i.name);
  for (const name of names) {
    const mark = await readMark(path.join(dir, name));
    if (mark && same(mark.root, root) && mark.computer === computer) return path.join(dir, name);
  }
  const base = fileSafe(`${path.basename(path.resolve(root)) || '기록'} (${computer})`);
  for (let n = 1; n < 1000; n++) {
    const home = path.join(dir, n === 1 ? base : `${base} ${n}`);
    try {
      await fs.mkdir(home);
    } catch (err) {
      if (err.code === 'EEXIST') continue;
      throw err;
    }
    await writeMark(home, { root, computer });
    await fs.writeFile(path.join(home, GUIDE), GUIDE_TEXT, { encoding: 'utf8', flag: 'wx' }).catch(() => {});
    return home;
  }
  throw new Error('백업 폴더를 만들지 못했습니다.');
}

async function writeMark(home, info) {
  const file = path.join(home, MARK);
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ app: '담벼락', version: 1, ...info }, null, 2), { encoding: 'utf8', flag: 'wx' });
  await fs.rename(tmp, file);
}

// 옛 파일을 '이전\날짜'로 옮긴다. 같은 이름이 있으면 번호를 붙인다.
async function putAside(home, rel, day) {
  const { dir, name, ext } = path.parse(path.join(home, OLD, day, rel));
  await fs.mkdir(dir, { recursive: true });
  for (let n = 1; n < 10000; n++) {
    const to = path.join(dir, n === 1 ? `${name}${ext}` : `${name} (${n})${ext}`);
    try {
      await fs.access(to);
    } catch {
      await fs.rename(path.join(home, LATEST, rel), to);
      return;
    }
  }
  throw new Error('같은 이름의 옛 파일이 너무 많습니다.');
}

async function copyOne(root, home, file, old, day) {
  const from = path.join(root, file.rel);
  const to = path.join(home, LATEST, file.rel);
  const part = `${to}.담벼락복사중-${crypto.randomBytes(4).toString('hex')}`;
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    const before = await fs.stat(from);
    await fs.copyFile(from, part, fs.constants.COPYFILE_EXCL);
    await fs.chmod(part, 0o666).catch(() => {}); // 읽기 전용 파일도 다음에 옮길 수 있게
    await fs.utimes(part, before.atime, before.mtime);
    if ((await fs.stat(part)).size !== before.size) throw Object.assign(new Error('복사하는 사이에 바뀐 파일'), { code: 'EBUSY' });
    if (old) await putAside(home, old.rel, day);
    await fs.rename(part, to);
  } catch (err) {
    await fs.rm(part, { force: true }).catch(() => {});
    throw err;
  }
}

// 복사하다 꺼져서 남은 조각은 이 앱이 만든 것이므로 치운다.
async function clearParts(dir) {
  for (const i of await fs.readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) {
    if (i.isFile() && PART.test(i.name)) await fs.rm(path.join(i.parentPath, i.name), { force: true }).catch(() => {});
  }
}

// make: 기본 폴더처럼 없으면 만들어도 되는 곳인지. 고른 폴더(USB 등)는 없으면 만들지 않는다.
async function runBackup({ root, dir, computer, make = false, now = new Date() }) {
  await assertApart(root, dir);
  if (!(await isFolder(root))) throw new Error('저장 폴더를 찾을 수 없어 백업하지 않았습니다.');
  if (make) await fs.mkdir(dir, { recursive: true });
  else if (!(await isFolder(dir))) throw new Error('백업 폴더를 찾을 수 없습니다. USB나 드라이브가 연결되어 있는지 확인해 주세요.');

  const from = await scan(root); // 하나라도 읽지 못하는 폴더가 있으면 여기서 멈춘다.
  if (from.size === 0) throw new Error('저장 폴더에 파일이 없어 백업하지 않았습니다.');
  const home = await findHome(dir, root, computer);
  const latest = path.join(home, LATEST);
  await fs.mkdir(latest, { recursive: true });
  await clearParts(latest);
  const to = await scan(latest);
  const day = dayOf(now);
  const result = { at: now.toISOString(), root: path.resolve(root), folder: home, total: from.size, copied: 0, moved: 0, failed: 0 };

  const attempt = async (work) => {
    try {
      await work();
      return true;
    } catch (err) {
      if (STOP.includes(err.code)) throw err;
      if (!(await isFolder(latest))) throw new Error('백업하는 사이에 백업 폴더가 없어졌습니다. USB나 드라이브가 연결되어 있는지 확인해 주세요.');
      return false;
    }
  };

  for (const [key, file] of from) {
    const old = to.get(key);
    // USB는 시각을 2초 단위로 적기도 한다.
    if (old && old.size === file.size && Math.abs(old.time - file.time) <= 2000) continue;
    if (await attempt(() => copyOne(root, home, file, old, day))) result.copied++;
    else if (await fs.access(path.join(root, file.rel)).then(() => true, () => false)) result.failed++;
  }
  for (const [key, file] of to) {
    if (from.has(key)) continue;
    if (await attempt(() => putAside(home, file.rel, day))) result.moved++;
    else result.failed++;
  }
  await writeMark(home, { root: path.resolve(root), computer, lastAt: result.at, total: result.total });
  return result;
}

module.exports = { runBackup, folderFor, isBackup, assertApart, inside, BASE };
