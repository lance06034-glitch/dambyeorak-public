import { createRoot } from 'react-dom/client';
import './styles.css';

// 창마다 그 창에 필요한 화면 코드만 불러온다(빠른 메모·문구 상자처럼 숨겨 둔 창이 담벼락 전체를 읽지 않게).
// #bookmarks 떼어 둔 즐겨찾기, #memo 빠른 메모, #snippets 문구 상자, #panel-이름 떼어 낸 기능 창, #table/id CSV 표 창(예산 장부 등), #timetable 내 시간표
const hash = window.location.hash;
const root = createRoot(document.getElementById('root'));

async function show() {
  if (hash.startsWith('#panel-')) {
    const { default: FloatPanel } = await import('./FloatPanel.jsx');
    root.render(<FloatPanel name={hash.slice('#panel-'.length)} />);
  } else if (hash.startsWith('#table/')) {
    const { default: TableWindow } = await import('./TableWindow.jsx');
    root.render(<TableWindow id={decodeURIComponent(hash.slice('#table/'.length))} />);
  } else if (hash === '#timetable') {
    const { default: TimetableWindow } = await import('./TimetableWindow.jsx');
    root.render(<TimetableWindow />);
  } else if (hash === '#bookmarks') {
    const { default: FloatBookmarks } = await import('./FloatBookmarks.jsx');
    root.render(<FloatBookmarks />);
  } else if (hash === '#memo') {
    const { default: QuickMemo } = await import('./QuickMemo.jsx');
    root.render(<QuickMemo />);
  } else if (hash === '#snippets') {
    const { default: SnippetPicker } = await import('./SnippetPicker.jsx');
    root.render(<SnippetPicker />);
  } else {
    const { default: App } = await import('./App.jsx');
    root.render(<App />);
  }
}
show();
