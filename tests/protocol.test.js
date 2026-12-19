// The designer protocol (src/Features/Common/Protocol) is the only contract between the UI and the backend side (intentions.md).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { UI_TO_HOST, HOST_TO_UI, PROTOCOL_VERSION, isUiMessage } = require('../out/Features/Common/Protocol/messages');
const { SHELL_ONLY_TYPES } = require('../out/Features/Common/Protocol/backend');
const { BACKEND_TYPES } = require('../out/Features/Common/Backend/tsBackend');
const { buildWebviewCatalog } = require('../out/axaml/catalog');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const ui = read('ui/designer.js');
const names = (text, re) => new Set([...text.matchAll(re)].map((m) => m[1]));
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

test('protocol: the UI reaches the outside only through DesignerHost', () => {
  assert.ok(!/acquireVsCodeApi|vscode\.(postMessage|getState|setState)/.test(ui), 'no VS Code API in ui/designer.js');
  assert.ok(!/addEventListener\('message'/.test(ui), 'messages arrive through DesignerHost.onMessage');
  assert.match(read('ui/host.js'), new RegExp('protocol: ' + PROTOCOL_VERSION + ','), 'host.js speaks the current version');
});

test('protocol: every message the UI sends is listed', () => {
  // direct sends, and the type literals of messages built before sending
  const sent = names(ui, /bridge\.send\(\s*(?:Object\.assign\()?\{\s*type:\s*'(\w+)'/g);
  for (const m of ui.matchAll(/send\(\{\s*type:\s*'(\w+)'/g)) sent.add(m[1]);
  for (const m of ui.matchAll(/(?:msg|m) = \{ type: '(\w+)'/g)) sent.add(m[1]);
  for (const m of ui.matchAll(/type: kind === 'styled' \? '(\w+)' : '(\w+)'/g)) { sent.add(m[1]); sent.add(m[2]); }
  const missing = [...sent].filter((t) => !UI_TO_HOST.includes(t));
  assert.deepStrictEqual(missing, [], 'add these to UiToHost in src/Features/Common/Protocol/messages.ts');
  assert.ok(isUiMessage({ type: 'ops', ops: [] }));
  assert.ok(!isUiMessage({ type: 'nope' }) && !isUiMessage(null) && !isUiMessage('ops'));
});

test('protocol: every UI message is answered by the shell or the backend, never both', () => {
  for (const t of UI_TO_HOST) {
    const shell = SHELL_ONLY_TYPES.includes(t);
    const backend = BACKEND_TYPES.includes(t);
    assert.ok(shell !== backend, `${t}: ${shell ? 'shell and backend' : 'nobody'} handles it`);
  }
  // the second half of the shell's dialogs
  for (const t of ['pasteText', 'importImage', 'importFonts']) assert.ok(BACKEND_TYPES.includes(t), t);
});

test('protocol: the UI handles every message the host sends', () => {
  const sw = ui.slice(ui.indexOf('bridge.onMessage('));
  const handled = names(sw, /case '(\w+)'/g);
  assert.deepStrictEqual(HOST_TO_UI.filter((t) => !handled.has(t)), [], 'listed but the UI ignores them');
});

test('protocol: the backend never touches VS Code', () => {
  const backend = walk(path.join(root, 'src', 'Features')).filter((f) => f.endsWith('.ts') && /[\\/](Backend|Bindings|Project|Protocol)[\\/]/.test(f));
  assert.ok(backend.length > 15);
  for (const f of backend) assert.ok(!/from 'vscode'|require\('vscode'\)/.test(fs.readFileSync(f, 'utf8')), path.relative(root, f) + ' imports vscode');
  // and the shell knows nothing about AXAML: it only talks to the backend
  assert.ok(!/from '\.\/axaml\//.test(read('src/designerProvider.ts')), 'designerProvider.ts imports no AXAML code');
});

test('protocol: Avalonia facts reach the UI as catalog.design', () => {
  const d = buildWebviewCatalog().design;
  assert.ok(d.bareTypes.includes('ComboBox'));
  assert.deepStrictEqual(d.itemParts.ComboBox.parts.map((p) => p[0]), ['list', 'item', 'pointerover', 'pressed', 'selected']);
  assert.deepStrictEqual(d.states.find((s) => s[0] === 'hover'), ['hover', ':pointerover', 'Hover']);
  assert.ok(d.controlStates.ComboBox.includes('dropdownopen'));
  assert.strictEqual(d.listItemTag.ListBox, 'ListBoxItem');
  // the UI keeps no copy of them
  assert.ok(!/const (BARE_TYPES|ITEM_PARTS|CONTROL_STATES|STATE_DEFS|LIST_ITEM_TAG) =/.test(ui));
});
