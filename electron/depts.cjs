// 학기마다 정해 두는 부서 명단. 쪽지 글에 적힌 부서가 아니라 보낸 사람 이름으로 부서를 나눈다.
// 명단은 저장 폴더의 _앱데이터\부서.json에 두고, 어디로도 보내지 않는다.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const FILE = path.join('_앱데이터', '부서.json');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TITLES = /^(선생님|선생|부장님?|교사|교감|교장|주무관|실무사|기간제|담임|부장교사|수석교사|님|쌤|T)$/;
const NAME_RE = /^[가-힣]{2,5}$|^[A-Za-z][A-Za-z .'-]{1,30}$/;
const MAX_PEOPLE = 400;

const clean = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

// '교무부: 홍길동, 김철수' 줄이나, 엑셀에서 복사한 '교무부<탭>홍길동' 줄을 읽는다.
function parseRoster(text) {
  const depts = [];
  const seen = new Map(); // 이름 → 부서
  const problems = [];
  const add = (dept, person) => {
    if (!NAME_RE.test(person) || TITLES.test(person)) return;
    if (seen.has(person)) {
      if (seen.get(person) !== dept) problems.push(`${person} 선생님이 ${seen.get(person)}와 ${dept}에 모두 있습니다. 먼저 적힌 ${seen.get(person)}로 봅니다.`);
      return;
    }
    if (seen.size >= MAX_PEOPLE) return;
    seen.set(person, dept);
    let group = depts.find((d) => d.name === dept);
    if (!group) depts.push((group = { name: dept, people: [] }));
    group.people.push(person);
  };
  for (const raw of String(text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.normalize('NFC').trim();
    if (!line || line.startsWith('#')) continue;
    let dept;
    let rest;
    if (line.includes('\t')) {
      const cells = line.split('\t').map(clean).filter(Boolean);
      // 이름이 앞에 있고 부서가 뒤에 있으면 바꾼다.
      if (cells.length >= 2 && NAME_RE.test(cells[0]) && /(부|과|팀|실|위원회|센터)$/.test(cells[1]) && !/(부|과|팀|실)$/.test(cells[0])) [cells[0], cells[1]] = [cells[1], cells[0]];
      [dept, ...rest] = cells;
      rest = rest.join(' ');
    } else {
      const at = line.search(/[:：]/);
      if (at < 0) {
        problems.push(`‘${line.slice(0, 20)}’ 줄에 부서와 이름을 나누는 ‘:’가 없습니다.`);
        continue;
      }
      dept = clean(line.slice(0, at));
      rest = line.slice(at + 1);
    }
    dept = Array.from(dept ?? '').slice(0, 20).join('');
    if (!dept) continue;
    for (const p of String(rest ?? '').split(/[,，、/·\s]+/).map(clean).filter(Boolean)) add(dept, p.replace(/\(.*?\)$/, ''));
  }
  return { depts, problems };
}

// 명단에 없어도 쪽지 첫머리·끝맺음의 꼴로 이름을 찾는다.
// '교육연구부 김하늘입니다', '안녕하세요. 홍길동입니다', '교무부 홍길동 드림'
const SURNAMES = new Set(Array.from('김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경사부가복태목형피두감음빈동온호범좌갈'));
const NOT_NAME = /^(선생님?|부장님?|교감님?|교장님?|주무관|실무사|담임|담당자?|관리자|일동|직원|교직원|학부모|여러분|모두|저희|우리|본인|안내|공지|협조|부탁|요청|확인|감사|수고|회신|제출|마감|예정|계획|결과|사항|내용|자료|문의|연락|참고|교사|강사|위원|위원장|대표|팀장|과장|계장|실장|장학사|장학관|연구사|연구관|정보|행사|공문|회의)$/;
const ORG_END = /(부|과|실|팀|청|교|회|단|센터|학년|반|처|국)$/;
const G_DEPT = '[가-힣A-Za-z0-9]{1,12}(?:부|과|실|팀|학년|청|센터|위원회)';
const G_ROLE = '(?:부장교사|부장|교사|선생님|선생|주무관|실무사|장학사|장학관|연구사|교감|교장|담임|팀장|과장|실장|계장)';
const G_NAME = '([가-힣]{2,4})';
const G_IS = '(?:입니다|이에요|예요|이옵니다)';
const GUESS_INTRO = [
  new RegExp(`${G_DEPT}\\s*(?:${G_ROLE}\\s*)?${G_NAME}\\s*(?:${G_ROLE}\\s*)?${G_IS}`),
  new RegExp(`(?:안녕하세요|안녕하십니까)[.!~?,\\s]*(?:선생님[.!~?,\\s]*)?(?:${G_DEPT}\\s*)?(?:${G_ROLE}\\s*)?${G_NAME}\\s*(?:${G_ROLE}\\s*)?${G_IS}`),
];
const GUESS_SIGN = new RegExp(`(?:^|\\s)${G_NAME}\\s*(?:${G_ROLE}\\s*)?(?:드림|올림|배상)[.!~\\s]*$`);
const looksLikeName = (s) => SURNAMES.has(s[0]) && !NOT_NAME.test(s) && !ORG_END.test(s);

function guessSender(text) {
  const lines = String(text ?? '').normalize('NFC').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const head = lines.slice(0, 6);
  const tail = lines.slice(-6);
  const tries = [...head.flatMap((l) => GUESS_INTRO.map((re) => [re, l])), ...tail.map((l) => [GUESS_SIGN, l]), ...tail.flatMap((l) => GUESS_INTRO.map((re) => [re, l]))];
  for (const [re, line] of tries) {
    const hit = re.exec(line);
    if (hit && looksLikeName(hit[1])) return hit[1];
  }
  return null;
}

// 보낸 사람: '보낸 사람: 홍길동' 같은 머리줄 → 첫 세 줄이나 끝 세 줄의 아는 이름 → 첫머리·끝맺음의 꼴 → 처음 나오는 아는 이름
function findSender(text, names) {
  const body = String(text ?? '').normalize('NFC').replace(/\r\n?/g, '\n');
  const sorted = [...names].sort((a, b) => b.length - a.length); // '김민'보다 '김민수'를 먼저 본다.
  const at = (s) => {
    let best = null;
    for (const name of sorted) {
      for (let i = s.indexOf(name); i >= 0; i = s.indexOf(name, i + 1)) {
        if (/[가-힣]/.test(s[i - 1] ?? '')) continue; // 다른 낱말의 가운데
        if (!best || i < best.i) best = { name, i };
        break;
      }
    }
    return best?.name ?? null;
  };
  const header = /^\s*(?:보낸\s*(?:사람|이)|발신(?:자|인)?|from)\s*[:：]?\s*(.+)$/im.exec(body);
  if (header) {
    const known = at(header[1]);
    if (known) return known;
    const word = /[가-힣]{2,5}/.exec(header[1].replace(/\(.*?\)|선생님|부장|교사/g, ' '));
    if (word) return word[0];
  }
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  return at([...lines.slice(0, 3), ...lines.slice(-3)].join('\n')) ?? guessSender(body) ?? at(body);
}

// 사용자가 한 번 고른 보낸 사람. 다음부터 이 이름도 찾는다.
const KNOWN_FILE = path.join('_앱데이터', '보낸사람.json');
const LEARN_RE = /^[가-힣]{2,5}$|^[A-Za-z][A-Za-z .'-]{1,30}$/;
const MAX_KNOWN = 300;

const termFor = (terms, date) => terms.filter((t) => t.start <= date).sort((a, b) => b.start.localeCompare(a.start))[0] ?? null;

function createDepts(root, writeAtomic) {
  const file = path.join(path.resolve(root), FILE);
  let cache = null; // { stamp, terms }

  async function load() {
    let stat;
    try {
      stat = await fs.stat(file);
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    const stamp = `${stat.mtimeMs}:${stat.size}`;
    if (cache?.stamp === stamp) return cache.terms;
    let data;
    try {
      data = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^﻿/, ''));
    } catch {
      throw new Error('부서 명단 파일을 읽을 수 없습니다. 저장 폴더의 _앱데이터를 확인해 주세요.');
    }
    const terms = (Array.isArray(data?.terms) ? data.terms : [])
      .filter((t) => t && typeof t.id === 'string' && DATE_RE.test(t.start) && typeof t.roster === 'string')
      .map((t) => ({ id: t.id, name: clean(t.name) || t.start, start: t.start, roster: t.roster, ...parseRoster(t.roster) }));
    cache = { stamp, terms };
    return terms;
  }

  const save = (terms) => writeAtomic(file, JSON.stringify({ version: 1, terms: terms.map(({ id, name, start, roster }) => ({ id, name, start, roster })) }, null, 2));

  // 화면에 보일 학기 목록
  async function list() {
    return (await load()).map(({ id, name, start, roster, depts, problems }) => ({ id, name, start, roster, depts, problems }))
      .sort((a, b) => b.start.localeCompare(a.start));
  }

  async function saveTerm({ id, name, start, roster }) {
    if (!DATE_RE.test(start ?? '')) throw new Error('시작 날짜를 골라 주세요.');
    const text = String(roster ?? '').slice(0, 20000);
    if (parseRoster(text).depts.length === 0) throw new Error('부서와 이름을 한 줄 이상 적어 주세요. 예: 교무부: 홍길동, 김철수');
    const terms = await load();
    if (terms.some((t) => t.start === start && t.id !== id)) throw new Error('같은 날 시작하는 학기가 이미 있습니다.');
    const term = { id: id && terms.some((t) => t.id === id) ? id : crypto.randomUUID(), name: clean(name).slice(0, 30) || start, start, roster: text };
    await save([...terms.filter((t) => t.id !== term.id), term]);
    cache = null;
    return term.id;
  }

  async function removeTerm(id) {
    const terms = await load();
    const term = terms.find((t) => t.id === id);
    if (!term) throw new Error('학기를 찾을 수 없습니다.');
    await save(terms.filter((t) => t.id !== id));
    cache = null;
    return { name: term.name, start: term.start, roster: term.roster };
  }

  const knownFile = path.join(path.resolve(root), KNOWN_FILE);
  let knownCache = null; // { stamp, people }

  async function loadKnown() {
    let stat;
    try {
      stat = await fs.stat(knownFile);
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    const stamp = `${stat.mtimeMs}:${stat.size}`;
    if (knownCache?.stamp === stamp) return knownCache.people;
    let data = null;
    try {
      data = JSON.parse((await fs.readFile(knownFile, 'utf8')).replace(/^﻿/, ''));
    } catch {
      data = null; // 깨진 파일이면 처음부터 다시 모은다.
    }
    const people = (Array.isArray(data?.people) ? data.people : [])
      .filter((p) => p && typeof p.name === 'string' && LEARN_RE.test(clean(p.name)))
      .map((p) => ({ name: clean(p.name), uses: Number.isFinite(p.uses) ? p.uses : 1, last: typeof p.last === 'string' ? p.last : '' }));
    knownCache = { stamp, people };
    return people;
  }

  const saveKnown = (people) => writeAtomic(knownFile, JSON.stringify({ version: 1, people }, null, 2));

  // 고른 이름을 기억한다. 이름 같지 않은 것(직함이 붙은 것 등)은 기억하지 않는다.
  async function learn(name) {
    const n = clean(name);
    if (!LEARN_RE.test(n) || TITLES.test(n)) return false;
    const people = await loadKnown().catch(() => []);
    const old = people.find((p) => p.name === n);
    const next = [{ name: n, uses: (old?.uses ?? 0) + 1, last: new Date().toISOString() }, ...people.filter((p) => p.name !== n)]
      .sort((a, b) => b.last.localeCompare(a.last))
      .slice(0, MAX_KNOWN);
    await saveKnown(next);
    knownCache = null;
    return true;
  }

  async function forget(name) {
    const n = clean(name);
    const people = await loadKnown();
    if (!people.some((p) => p.name === n)) return false;
    await saveKnown(people.filter((p) => p.name !== n));
    knownCache = null;
    return true;
  }

  // 그 날짜 학기의 명단과, 최근에 고른 사람(부서는 명단에서)
  async function senders(date) {
    const term = termFor(await load().catch(() => []), date);
    const people = term ? term.depts.flatMap((d) => d.people.map((p) => ({ name: p, dept: d.name }))) : [];
    const known = await loadKnown().catch(() => []);
    const recent = known.slice(0, 12).map((p) => ({ name: p.name, dept: people.find((x) => x.name === p.name)?.dept ?? null }));
    return { term: term?.name ?? null, people, recent, known: known.map((p) => p.name) };
  }

  // 글 하나를 보낸 사람과 부서. from: 사용자가 고른 보낸 사람('' 이면 모름으로 둠)
  async function who(date, text, from) {
    const { term, people, recent, known } = await senders(date);
    const names = [...new Set([...people.map((p) => p.name), ...known])];
    const sender = typeof from === 'string' ? from || null : findSender(text, names);
    return { sender, dept: people.find((p) => p.name === sender)?.dept ?? null, auto: typeof from !== 'string', term, people, recent };
  }

  // 명단·고른 이름 파일이 바뀌었는지 알아볼 표(글 목록이 앞서 찾은 보낸 사람을 다시 써도 되는지 볼 때)
  async function stamp() {
    const one = (f) => fs.stat(f).then((s) => `${s.mtimeMs}:${s.size}`, () => '-');
    return (await Promise.all([one(file), one(knownFile)])).join('|');
  }

  return { list, saveTerm, removeTerm, who, learn, forget, senders, stamp };
}

module.exports = { createDepts, parseRoster, findSender, guessSender, termFor };
