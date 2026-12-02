const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSettings } = require('../electron/settings.cjs');

test('떼어 둔 기능의 자리와 화면 끝을 다시 켜도 기억하고, 모르는 기능이나 깨진 값은 버린다', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '담벼락-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  fs.writeFileSync(file, JSON.stringify({
    panels: {
      collect: { floating: true }, // 없앤 기능(수합)이라 버린다
      search: { floating: true, bounds: { x: 10, y: 20, width: 380, height: 560 }, edge: { edge: 'right', displayId: 7, width: 400, auto: true } },
      files: { floating: true, bounds: { x: 'bad' }, edge: { edge: 'top', displayId: 7 } },
      unknown: { floating: true },
    },
  }));
  const s = createSettings(file, { panels: {} });
  assert.deepEqual(s.get().panels, {
    search: { floating: true, bounds: { x: 10, y: 20, width: 380, height: 560 }, edge: { edge: 'right', displayId: 7, width: 400, auto: true } },
    files: { floating: true, bounds: null, edge: null },
  });
});
