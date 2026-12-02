// 파일함 하나(폴더 하나)를 읽고, 넣고, 가리키는 부분.
// 원칙: 파일을 지우지 않고, 같은 이름을 덮어쓰지 않으며, 밖에서 넣을 때는 복사만 한다.
// 옮기는 것은 사용자가 파일을 다른 파일함으로 끌어다 놓았을 때뿐이다.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');

const FILES_DIR = '_파일함';
const MAX_FILES = 3000;
const MAX_SEEN = 50000;
const MAX_HIDDEN = 200;
const MAX_DEPTH = 12;
const SKIP = /^(~\$|\.)|^(desktop\.ini|thumbs\.db)$|\.(tmp|part|crdownload)$/i;
// 누르면 프로그램이 실행되는 파일은 바로 열지 않고 있는 곳만 보여 준다.
const RUNNABLE = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|mjs|cjs|wsf|wsh|msi|msp|scr|hta|cpl|reg|lnk|url|jar|py|pyw|appref-ms|application|gadget|inf|msc|pif|scf|sh)$/i;

const KINDS = [
  ['문서', /\.(hwp|hwpx|docx?|rtf|odt|pdf|txt|md)$/i],
  ['표', /\.(xlsx?|xlsm|csv|tsv|ods|cell)$/i],
  ['발표', /\.(pptx?|ppsx?|odp|show|key)$/i],
  ['사진', /\.(jpe?g|png|gif|webp|bmp|tiff?|heic|svg|psd|ai|eps)$/i],
  ['도면·3D', /\.(dwg|dxf|fcstd|step|stp|iges|igs|stl|obj|3mf|f3d|skp|blend|glb|gltf|ifc|3dm|ipt|sldprt)$/i],
  ['영상·소리', /\.(mp4|mov|avi|mkv|webm|mp3|wav|m4a|flac)$/i],
  ['압축', /\.(zip|7z|rar|tar|gz|alz|egg)$/i],
];
const KIND_NAMES = [...KINDS.map(([name]) => name), '기타'];
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

const kindOf = (name) => (KINDS.find(([, re]) => re.test(name)) ?? ['기타'])[0];
const extOf = (name) => path.extname(name).slice(1).toLowerCase();
const inside = (root, full) => full === root || full.startsWith(root + path.sep);
const pad = (n) => String(n).padStart(2, '0');

// 폴더 이름으로 쓸 수 있게 다듬는다. 쓸 글자가 없으면 빈 글자를 돌려준다.
function safeName(text) {
  const t = Array.from(String(text ?? '').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, 40)
    .join('')
    .replace(/[. ]+$/g, '')
    .replace(/^\.+/, '')
    .trim();
  return RESERVED.test(t) ? `${t}_` : t;
}

// ---- 규칙: 어떤 파일을 이 파일함의 것으로 볼지
const hasConditions = (r) => r.kinds.length > 0 || r.exts.length > 0 || r.include.length > 0;

// 규칙에 맞으면 null, 아니면 처음 보는 사람도 알 수 있는 이유를 돌려준다.
function whyNot(file, r, now = new Date()) {
  const text = file.id.toLowerCase();
  if ((r.kinds.length > 0 || r.exts.length > 0) && !r.kinds.includes(file.kind) && !r.exts.includes(extOf(file.name))) return `${file.kind} 파일은 모으지 않습니다`;
  if (r.include.length > 0 && !r.include.some((w) => text.includes(w.toLowerCase()))) return `정한 말(${r.include.join(', ')})이 들어 있지 않습니다`;
  const out = r.exclude.find((w) => text.includes(w.toLowerCase()));
  if (out) return `빼기로 한 말(${out})이 들어 있습니다`;
  if (r.days > 0 && file.modified && now - new Date(file.modified) > r.days * 86400000) return `바뀐 지 ${r.days}일이 넘었습니다`;
  return null;
}

const matches = (file, r, now) => whyNot(file, r, now) === null;

// ---- 규칙: 넣을 때 어느 하위 폴더에 둘지
const PATTERNS = { none: '', kind: '{종류}', ext: '{확장자}', year: '{연도}', month: '{연도}/{월}월' };
const TOKEN = /\{([^{}]*)\}/g;
const TOKENS = ['연도', '월', '일', '종류', '확장자'];

function checkPattern(pattern) {
  for (const [, word] of pattern.matchAll(TOKEN)) if (!TOKENS.includes(word)) throw new Error(`하위 폴더 규칙에 쓸 수 없는 낱말입니다: {${word}}`);
  if (/[{}]/.test(pattern.replace(TOKEN, ''))) throw new Error('하위 폴더 규칙의 괄호가 맞지 않습니다.');
}

function placeFor({ place, pattern }, { name, isDir }, now = new Date()) {
  const template = place === 'custom' ? pattern : PATTERNS[place] ?? '';
  checkPattern(template);
  const values = {
    연도: String(now.getFullYear()),
    월: pad(now.getMonth() + 1),
    일: pad(now.getDate()),
    종류: isDir ? '폴더' : kindOf(name),
    확장자: isDir ? '폴더' : extOf(name) || '확장자 없음',
  };
  return template
    .split(/[\\/]+/)
    .map((part) => safeName(part.replace(TOKEN, (_m, word) => values[word])))
    .filter(Boolean)
    .slice(0, 6);
}

const dated = (name, now) => (/^\d{4}-?\d{2}-?\d{2}/.test(name) ? name : `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${name}`);

async function exists(p) {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

const NO_RULES = { kinds: [], exts: [], include: [], exclude: [], days: 0, sub: true };

// folder: 파일함 폴더의 전체 경로. skip: 다른 파일함이 쓰는 폴더라 여기서는 보지 않을 곳.
function createFileBox(folder, { skip = [] } = {}) {
  const dir = path.resolve(folder);
  const skipped = new Set(skip.map((p) => path.resolve(p).toLowerCase()));

  async function ensure() {
    await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  // 하위 폴더까지 읽는다. 바로 가기 폴더(링크)는 파일함 밖으로 나갈 수 있어 따라가지 않는다.
  // withHidden이면 규칙에 안 맞아 숨긴 파일도 이유와 함께 돌려준다.
  async function list(rules = NO_RULES, now = new Date(), withHidden = false) {
    const files = [];
    const hiddenFiles = [];
    let more = false;
    let missing = false;
    let hidden = 0;
    let seen = 0;
    async function walk(parts, depth) {
      let entries;
      try {
        entries = await fs.readdir(path.join(dir, ...parts), { withFileTypes: true });
      } catch (err) {
        if (depth > 0) return; // 읽을 수 없는 하위 폴더는 건너뛴다.
        if (err.code !== 'ENOENT') throw err;
        missing = true;
        return;
      }
      for (const e of entries) {
        if (files.length >= MAX_FILES || seen >= MAX_SEEN) {
          more = true;
          return;
        }
        if (SKIP.test(e.name) || e.isSymbolicLink()) continue;
        seen++;
        if (e.isDirectory()) {
          if (rules.sub === false || skipped.has(path.join(dir, ...parts, e.name).toLowerCase())) continue;
          if (depth < MAX_DEPTH) await walk([...parts, e.name], depth + 1);
          else more = true;
        } else if (e.isFile()) {
          try {
            const stat = await fs.stat(path.join(dir, ...parts, e.name));
            const file = { id: [...parts, e.name].join('/'), name: e.name, folder: parts.join('/'), kind: kindOf(e.name), size: stat.size, modified: stat.mtime.toISOString(), created: stat.birthtime.toISOString() };
            const why = whyNot(file, rules, now);
            if (why === null) files.push(file);
            else {
              hidden++;
              if (withHidden && hiddenFiles.length < MAX_HIDDEN) hiddenFiles.push({ ...file, why });
            }
          } catch {
            // 읽는 사이에 옮겨진 파일
          }
        }
      }
    }
    await walk([], 0);
    files.sort((a, b) => a.folder.localeCompare(b.folder, 'ko') || a.name.localeCompare(b.name, 'ko', { numeric: true }));
    return { files, more, hidden, missing, hiddenFiles };
  }

  // 화면이 보낸 이름을 실제 경로로 바꾼다. 파일함 밖은 절대 가리키지 못한다.
  async function resolve(id) {
    const bad = () => new Error('파일을 찾을 수 없습니다. 다른 곳으로 옮겨졌을 수 있습니다.');
    if (typeof id !== 'string' || !id || /[\\:\0]/.test(id) || id.split('/').some((p) => !p || p === '.' || p === '..')) throw bad();
    const full = path.resolve(dir, ...id.split('/'));
    if (!inside(dir, full) || full === dir) throw bad();
    try {
      const [realDir, real] = await Promise.all([fs.realpath(dir), fs.realpath(full)]);
      if (!inside(realDir, real)) throw bad();
    } catch {
      throw bad();
    }
    return full;
  }

  async function freeName(target, name) {
    const { name: base, ext } = path.parse(name);
    for (let n = 1; n < 10000; n++) {
      const full = path.join(target, n === 1 ? name : `${base}_${n}${ext}`);
      if (!(await exists(full))) return full;
    }
    throw new Error('같은 이름의 파일이 너무 많습니다.');
  }

  // 끌어다 놓은 파일과 폴더를 규칙에 맞는 하위 폴더에 복사해 넣는다. 원본은 그대로 둔다.
  async function add(paths, { place = 'none', pattern = '', datePrefix = false } = {}, now = new Date()) {
    if (!Array.isArray(paths) || paths.length === 0) throw new Error('넣을 파일이 없습니다.');
    await ensure();
    const added = [];
    const failed = [];
    for (const source of paths) {
      const name = typeof source === 'string' ? path.basename(source) : '';
      try {
        if (!name || !path.isAbsolute(source)) throw new Error('경로가 올바르지 않습니다.');
        const full = path.resolve(source);
        if (inside(dir, full)) throw new Error('이미 이 파일함에 있습니다.');
        if (inside(full, dir)) throw new Error('파일함이 들어 있는 폴더는 넣을 수 없습니다.');
        const stat = await fs.stat(full);
        const target = path.join(dir, ...placeFor({ place, pattern }, { name, isDir: stat.isDirectory() }, now));
        await fs.mkdir(target, { recursive: true });
        // 하위 폴더가 바로 가기여도 파일함 밖에는 쓰지 않는다.
        if (!inside(await fs.realpath(dir), await fs.realpath(target))) throw new Error('하위 폴더가 파일함 밖을 가리킵니다.');
        const to = await freeName(target, datePrefix ? dated(name, now) : name);
        if (stat.isDirectory()) await fs.cp(full, to, { recursive: true, errorOnExist: true, force: false, dereference: false });
        else await fs.copyFile(full, to, constants.COPYFILE_EXCL);
        added.push(path.relative(dir, to).split(path.sep).join('/'));
      } catch (err) {
        failed.push({ name: name || '이름 없음', message: err.code === 'ENOSPC' ? '디스크에 남은 공간이 없습니다.' : err.code ? '복사하지 못했습니다.' : err.message });
      }
    }
    return { added, failed };
  }

  // 다른 파일함의 파일 하나를 규칙에 맞는 하위 폴더로 옮긴다. 드라이브가 다르면 복사만 하고 원래 것을 남긴다.
  async function take(source, { place = 'none', pattern = '', datePrefix = false } = {}, now = new Date()) {
    await ensure();
    const name = path.basename(source);
    const target = path.join(dir, ...placeFor({ place, pattern }, { name, isDir: false }, now));
    await fs.mkdir(target, { recursive: true });
    if (!inside(await fs.realpath(dir), await fs.realpath(target))) throw new Error('하위 폴더가 파일함 밖을 가리킵니다.');
    const to = await freeName(target, datePrefix ? dated(name, now) : name);
    let copied = false;
    try {
      await fs.rename(source, to);
    } catch (err) {
      if (err.code !== 'EXDEV') throw err;
      await fs.copyFile(source, to, constants.COPYFILE_EXCL);
      copied = true;
    }
    return { full: to, file: path.relative(dir, to).split(path.sep).join('/'), copied };
  }

  return { dir, ensure, list, resolve, add, take };
}

module.exports = {
  FILES_DIR, KIND_NAMES, NO_RULES, PLACES: [...Object.keys(PATTERNS), 'custom'],
  createFileBox, kindOf, matches, whyNot, dated, hasConditions, placeFor, checkPattern, safeName, inside, exists,
  isRunnable: (name) => RUNNABLE.test(name.replace(/[. ]+$/, '')),
};
