// 이달 달력 내보내기: 인쇄용 PDF(A4 가로 한 장)와 엑셀(달력 시트 + 목록 시트).
// 반복·여러 날 일정은 펼쳐서, 공휴일은 빨갛게 넣는다. 화면과 같은 날짜 칸(앞뒤 달의 날은 흐리게)을 쓴다.
import { monthGrid, WEEKDAYS } from './dates.mjs';
import { expandEvents, covers, repeatNote, spanNote } from './recur.mjs';
import { holidaysOf } from './holidays.mjs';

const pad = (n) => String(n).padStart(2, '0');
const md = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`;

// events(저장된 그대로) → { year, month, weeks: [[칸 7개]], list: [줄] }
export function monthData(events, year, month) {
  const cells = monthGrid({ year, month });
  const first = cells[0].key;
  const last = cells[cells.length - 1].key;
  const shown = expandEvents(events, first, last);
  const off = new Map();
  for (let y = Number(first.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) for (const [k, v] of holidaysOf(y)) off.set(k, v);
  const days = cells.map((c) => {
    const here = shown.filter((e) => covers(e, c.key)).sort((a, b) => Number(Boolean(b.until)) - Number(Boolean(a.until)) || a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
    const lines = here.map((e) => {
      const cont = e.date !== c.key;
      const end = e.until && !cont ? `(~${md(e.until)})` : '';
      return `${!cont && e.time ? `${e.time} ` : ''}${e.series ? '↻' : ''}${e.todo ? (e.doneAt ? '☑' : '☐') : ''}${cont ? '(계속) ' : ''}${e.title}${end}`;
    });
    return { key: c.key, day: c.day, weekday: c.weekday, inMonth: c.inMonth, holiday: off.get(c.key) ?? null, lines };
  });
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const start = `${year}-${pad(month)}-01`;
  const end = `${year}-${pad(month)}-${pad(new Date(year, month, 0).getDate())}`;
  const list = shown
    .filter((e) => e.date <= end && (e.until ?? e.date) >= start)
    .map((e) => ({ date: e.date, until: e.until ?? null, time: e.time ?? '', title: e.title, note: [spanNote(e), repeatNote(e), e.todo ? (e.doneAt ? '할 일(끝냄)' : '할 일') : ''].filter(Boolean).join(' · ') }));
  return { year, month, weeks, list };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 인쇄용 HTML(Electron printToPDF로 A4 가로 PDF)
export function monthHtml({ year, month, weeks }) {
  const head = WEEKDAYS.map((w, i) => `<th class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</th>`).join('');
  const rows = weeks.map((week) => `<tr>${week.map((d) => {
    const cls = [d.inMonth ? '' : 'out', d.weekday === 0 || d.holiday ? 'sun' : d.weekday === 6 ? 'sat' : ''].filter(Boolean).join(' ');
    return `<td class="${cls}"><div class="d">${d.day}${d.holiday ? ` <span class="h">${esc(d.holiday.join('·'))}</span>` : ''}</div>${d.inMonth ? d.lines.map((l) => `<div class="e">${esc(l)}</div>`).join('') : ''}</td>`;
  }).join('')}</tr>`).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${year}년 ${month}월</title><style>
@page { size: A4 landscape; margin: 10mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Malgun Gothic', sans-serif; color: #1f2a33; }
.top { display: flex; align-items: baseline; justify-content: space-between; margin: 0 0 6px; }
h1 { margin: 0; font-size: 20px; }
table { width: 100%; height: calc(100vh - 48px); border-collapse: collapse; table-layout: fixed; }
th { height: 24px; font-size: 12px; background: #e8eef4; border: 1px solid #b4b4b4; }
td { vertical-align: top; border: 1px solid #b4b4b4; padding: 3px 4px; overflow: hidden; }
td.out { background: #f3f3f3; color: #9a9a9a; }
.sun { color: #c00000; } .sat { color: #1f4e9f; }
.d { font-size: 12px; font-weight: 700; margin-bottom: 2px; }
.h { font-size: 10px; font-weight: 400; }
.e { font-size: 10px; line-height: 1.3; color: #1f2a33; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.foot { font-size: 9px; color: #7f7f7f; }
</style></head><body><div class="top"><h1>${year}년 ${month}월</h1><span class="foot">담벼락에서 뽑음 · ↻ 반복 일정</span></div><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></body></html>`;
}

const RED = '#C00000';
const BLUE = '#1F4E9F';
export const MONTH_STYLES = {
  title: { bold: true, size: 16, v: 'center' },
  head: { bold: true, h: 'center', v: 'center', fill: '#E8EEF4', border: true },
  headSun: { bold: true, h: 'center', v: 'center', fill: '#E8EEF4', border: true, color: RED },
  headSat: { bold: true, h: 'center', v: 'center', fill: '#E8EEF4', border: true, color: BLUE },
  day: { bold: true, v: 'center', border: { top: true, left: true, right: true } },
  daySun: { bold: true, v: 'center', border: { top: true, left: true, right: true }, color: RED },
  daySat: { bold: true, v: 'center', border: { top: true, left: true, right: true }, color: BLUE },
  dayOut: { v: 'center', border: { top: true, left: true, right: true }, fill: '#F3F3F3', color: '#9A9A9A' },
  ev: { v: 'top', wrap: true, size: 9, border: { bottom: true, left: true, right: true } },
  evOut: { v: 'top', wrap: true, size: 9, border: { bottom: true, left: true, right: true }, fill: '#F3F3F3' },
  listHead: { bold: true, h: 'center', v: 'center', fill: '#E8EEF4', border: true },
  cell: { v: 'center', wrap: true, border: true },
  mid: { h: 'center', v: 'center', border: true },
};

// 엑셀(writeXlsx에 넘길 모양)
export function monthBook({ year, month, weeks, list }) {
  const rows = [
    { height: 28, cells: [{ v: `${year}년 ${month}월 일정`, s: 'title' }] },
    { height: 20, cells: WEEKDAYS.map((v, c) => ({ v, s: c === 0 ? 'headSun' : c === 6 ? 'headSat' : 'head' })) },
  ];
  for (const week of weeks) {
    rows.push({ height: 17, cells: week.map((d) => ({ v: d.holiday ? `${d.day}  ${d.holiday.join('·')}` : d.day, s: !d.inMonth ? 'dayOut' : d.weekday === 0 || d.holiday ? 'daySun' : d.weekday === 6 ? 'daySat' : 'day' })) });
    rows.push({ height: Math.max(60, Math.min(160, 14 * Math.max(...week.map((d) => (d.inMonth ? d.lines.length : 0))) + 8)), cells: week.map((d) => ({ v: d.inMonth ? d.lines.join('\n') : '', s: d.inMonth ? 'ev' : 'evOut' })) });
  }
  const calendar = { name: `${month}월 달력`, cols: [14, 18, 18, 18, 18, 18, 14], rows, merges: ['A1:G1'], gridLines: false };
  const weekday = (key) => WEEKDAYS[new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8))).getDay()];
  const listSheet = {
    name: '목록',
    cols: [16, 6, 8, 40, 30],
    landscape: false,
    fitHeight: 0,
    rows: [
      { height: 22, cells: ['날짜', '요일', '시간', '일정', '비고'].map((v) => ({ v, s: 'listHead' })) },
      ...list.map((e) => ({ height: 18, cells: [{ v: `${e.date.replace(/-/g, '. ')}.${e.until ? ` ~ ${md(e.until)}` : ''}`, s: 'cell' }, { v: weekday(e.date), s: 'mid' }, { v: e.time, s: 'mid' }, { v: e.title, s: 'cell' }, { v: e.note, s: 'cell' }] })),
    ],
  };
  return { title: `${year}년 ${month}월 일정`, font: '맑은 고딕', styles: MONTH_STYLES, sheets: [calendar, listSheet] };
}
