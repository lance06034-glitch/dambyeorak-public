// CSV 표(예산 장부 등) 읽고 쓰기. 담벼락 안 표 창과 main이 함께 쓴다.
// 쓸 때는 엑셀·한셀이 한글을 바로 알아보도록 UTF-8 BOM과 CRLF로 쓴다.

export const MAX_ROWS = 5000;
export const MAX_COLS = 50;
export const MAX_CELL = 2000;

// 따옴표("…"), 칸 안 쉼표·줄바꿈, ""(따옴표 하나)를 따른다. 맨 앞 BOM은 뺀다.
export function parseCsv(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const needsQuote = (v) => /[",\r\n]/.test(v) || /^\s|\s$/.test(v);
export function toCsv(rows) {
  const lines = rows.map((r) => r.map((c) => {
    const v = String(c ?? '');
    return needsQuote(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

// 모든 줄을 같은 칸 수로 맞추고, 너무 큰 표는 자른다.
export function tidyRows(rows) {
  const list = (Array.isArray(rows) ? rows : []).slice(0, MAX_ROWS).map((r) => (Array.isArray(r) ? r : []).slice(0, MAX_COLS).map((c) => Array.from(String(c ?? '')).slice(0, MAX_CELL).join('')));
  const width = Math.max(1, ...list.map((r) => r.length));
  return list.map((r) => [...r, ...Array(width - r.length).fill('')]);
}

// 금액 칸: 쉼표·원·₩·빈칸은 무시하고 숫자로 읽는다. 숫자가 아니면 null.
export function numberOf(value) {
  const t = String(value ?? '').replace(/[,\s원₩]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

// 열마다 합계. 첫 줄은 열 이름. 숫자가 하나 이상 있고 나머지가 모두 비어 있거나 숫자인 열만 더한다.
export function columnTotals(rows) {
  const body = rows.slice(1);
  const width = Math.max(0, ...rows.map((r) => r.length));
  return Array.from({ length: width }, (_, c) => {
    let sum = 0;
    let seen = false;
    for (const r of body) {
      const v = String(r[c] ?? '').trim();
      if (!v) continue;
      const n = numberOf(v);
      if (n === null) return null;
      sum += n;
      seen = true;
    }
    return seen ? Math.round(sum * 100) / 100 : null;
  });
}
