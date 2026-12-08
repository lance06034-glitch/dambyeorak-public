const { contextBridge, ipcRenderer, webUtils } = require('electron');

const METHODS = [
  'getState', 'listNotes', 'readNote', 'createNote', 'updateNote', 'moveNote', 'archiveNote', 'restoreNote', 'listArchived', 'readArchived', 'search',
  'listEvents', 'addEvent', 'updateEvent', 'removeEvent',
  'listLinks', 'showLinkTarget', 'pickLinkTarget', 'addPathLinks', 'addLink', 'updateLink', 'moveLink', 'placeLink', 'listLinkGroups', 'placeLinkNear', 'setLinkGroup', 'addLinkGroup', 'renameLinkGroup', 'removeLinkGroup', 'restoreLinkGroup', 'moveLinkGroup', 'setLinkGroupClosed', 'removeLink', 'openLink', 'readTable', 'writeTable', 'openTableOutside', 'tableSaved', 'openLedger', 'readClipboard',
  'openTimetable', 'getTimetable', 'saveTimetable', 'timetableSaved',
  'listFiles', 'addFiles', 'moveFile', 'undoMoveFile', 'openFile', 'showFile', 'copyFilePath', 'openFileBox',
  'listBoxes', 'createBox', 'updateBox', 'moveBox', 'removeBox', 'restoreBox', 'chooseBoxFolder', 'tryBox',
  'summarizeNote', 'setAiKey', 'clearAiKey', 'openAiKeyPage', 'openAiLog',
  'readClipboard', 'writeClipboard', 'showNoteFile',
  'setReminders', 'testReminder', 'dismissAlert', 'snoozeAlert',
  'setEventDone', 'skipOccurrence', 'dismissFound', 'findAttachments', 'listTerms', 'saveTerm', 'removeTerm', 'previewRoster', 'listSenders', 'forgetSender', 'learnSender',
  'chooseMessengerDir', 'useMessengerDir', 'clearMessengerDir',
  'setBackup', 'chooseBackupDir', 'resetBackupDir', 'backupNow', 'openBackup',
  'openRoot', 'chooseRoot', 'setAutoStart', 'setTrimMemory', 'setBackupDiskOk', 'setUpdateCheck', 'checkUpdateNow', 'skipUpdate', 'openUpdatePage', 'installUpdate', 'clearUpdateDone', 'makeLauncher', 'skipLaunchers', 'exportMonth', 'openExportFolder', 'setDrawerWidth', 'setQuickPaste', 'setShortcut', 'pauseShortcuts', 'setAppKey', 'resetAppKeys', 'setPhraseKey', 'setPhraseMod', 'setPhraseOn', 'defaultSnippet', 'setPasteFont', 'setQuickMemo', 'openMemo', 'closeMemo', 'saveMemo', 'setSnippetKey', 'listSnippets', 'saveSnippet', 'removeSnippet', 'openSnippets', 'openSnippetPane', 'closeSnippets', 'useSnippet', 'pickTemplateFile', 'openTemplateCopy', 'showTemplateFolder', 'makeSlides', 'showSlidesFolder', 'exportIcs', 'openGoogleImport', 'makeSchoolForm', 'pickSchoolForm', 'applySchoolForm', 'undoSchoolForm', 'openSchoolFolder', 'makeDutyForm', 'assignDuty', 'pickRoster', 'applyRoster', 'openDutyFolder', 'listCalendars', 'addCalendar', 'removeCalendar', 'restoreCalendar', 'setCalendarOn', 'refreshCalendars', 'externalEvents', 'setPinned', 'setDrawer', 'detach', 'dock', 'tearOff', 'tearEnd', 'floatEdge', 'detachPanel', 'dockPanel', 'tearPanel', 'tearPanelEnd', 'panelEdge', 'showInMain', 'addInFloat', 'setLayout', 'nextDisplay', 'changeZoom',
  'toggleMaximize', 'minimize', 'gripStart', 'gripEnd', 'setDirty', 'quit', 'hide',
];

// 결과를 { ok, value, message } 그대로 넘긴다. 오류 처리는 화면 쪽에서 한다.
const api = Object.fromEntries(METHODS.map((name) => [name, (...args) => ipcRenderer.invoke('call', name, ...args)]));

function subscribe(channel) {
  return (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  };
}

// 끌어다 놓은 파일의 실제 경로. 파일이 아니면 빈 글자를 돌려준다.
api.filePath = (file) => {
  try {
    return webUtils.getPathForFile(file);
  } catch {
    return '';
  }
};

api.onChanged = subscribe('changed');
api.onInstallProgress = subscribe('install-progress');
api.onQuickSaved = subscribe('quick-saved');
api.onDockHint = subscribe('dock-hint');
api.onShowDate = subscribe('show-date');
api.onFloatAdd = subscribe('float-add');
api.onEdgeState = subscribe('edge-state');
api.onEdgeHint = subscribe('edge-hint');
api.onMemoOpen = subscribe('memo-open');
api.onSnippetsOpen = subscribe('snippets-open');
api.onOpenPane = subscribe('open-pane');
api.onCalendarsChanged = subscribe('calendars-changed');
api.onOpenItem = subscribe('open-item');
api.onTableFlush = subscribe('table-flush');

contextBridge.exposeInMainWorld('board', api);
