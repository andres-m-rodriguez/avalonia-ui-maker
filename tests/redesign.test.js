// The warm redesign: no command toolbar, a top bar with the project and its pages, toolbox tiles that show each
// control, and a find field with no filters.
const test = require('node:test');
const assert = require('node:assert');
const { boot } = require('./designerHarness');

const send = (h, msg) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: msg }));

test('there is no command toolbar: undo, redo, delete and view code have no buttons', () => {
  const h = boot();
  h.doc('<Window x:Class="A.W"><Grid /></Window>', { file: 'MainWindow.axaml' });
  assert.strictEqual(h.$('#toolbar'), null);
  for (const id of ['#btn-code', '#btn-undo', '#btn-redo', '#btn-del']) assert.strictEqual(h.$(id), null, id);
  assert.ok(h.$('#sizebar #btn-view'), 'the canvas options sit on the canvas bar');
  assert.strictEqual(h.$('#btn-view').getAttribute('aria-label'), 'Canvas options');
});

test('the top bar names the project, lists its pages and says which theme the canvas shows', () => {
  const h = boot();
  h.doc('<Window x:Class="A.W"><Grid /></Window>', { file: 'MainWindow.axaml' });
  assert.strictEqual(h.$('#top-title').textContent, 'MainWindow', 'the file until the project is known');
  send(h, { type: 'pages', current: 'C:/p/MainWindow.axaml', project: 'DbtNotes', items: [{ name: 'MainWindow', file: 'C:/p/MainWindow.axaml', rel: 'MainWindow.axaml', kind: 'Window' }, { name: 'Settings', file: 'C:/p/Settings.axaml', rel: 'Settings.axaml', kind: 'UserControl' }] });
  assert.strictEqual(h.$('#top-title').textContent, 'DbtNotes');
  assert.ok(h.$('#topbar #pagebar #pagetabs .page-tab.current'));
  const theme = h.$('#topbar #btn-theme');
  const before = theme.textContent;
  assert.match(before, /^Theme: (Light|Dark)$/);
  theme.click();
  assert.notStrictEqual(theme.textContent, before);
  assert.match(theme.textContent, /^Theme: (Light|Dark)$/);
});

test('every built in control has a tile with its drawing, and there is no sort or filter', () => {
  const h = boot();
  h.doc('<Window x:Class="A.W"><Grid /></Window>');
  const tiles = h.$$('#toolbox-list .tb-item');
  assert.ok(tiles.length > 40);
  const missing = tiles.filter((t) => !t.querySelector('.tb-prev svg')).map((t) => t.dataset.tag);
  assert.deepStrictEqual(missing, [], 'every control has a drawing');
  assert.strictEqual(h.$('#tb-sort'), null);
  assert.strictEqual(h.$('#tb-search').placeholder, 'Find a control');
  assert.strictEqual(h.$('#toolbox .tb-findwrap kbd').textContent, '/');
});

test('your components come first, as wide tiles, with Create component after them', () => {
  const h = boot();
  h.doc('<Window x:Class="A.W"><Grid /></Window>');
  send(h, { type: 'projectControls', items: [{ tag: 'SearchBar', ns: 'App.Components', desc: 'A search box' }] });
  const first = h.$('#toolbox-list .tb-section');
  assert.ok(first.classList.contains('tb-own'));
  assert.strictEqual(first.querySelector('.tb-head').textContent, 'Your components');
  const kids = [...first.querySelector('.tb-body').children];
  assert.strictEqual(kids[0].dataset.tag, 'SearchBar');
  assert.ok(kids[0].querySelector('.tb-prev svg'), 'a component has the custom drawing');
  assert.strictEqual(kids[1].textContent, '+ Create component');
  kids[1].click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.last('createComponent'))), { type: 'createComponent' });
});

test('/ puts the cursor in Find a control, but not while typing in a field', () => {
  const h = boot();
  h.doc('<Window x:Class="A.W"><Grid /></Window>');
  h.key('/');
  assert.strictEqual(h.document.activeElement, h.$('#tb-search'));
  const pg = h.$('#pg-search');
  pg.focus();
  h.key('/', {}, pg);
  assert.strictEqual(h.document.activeElement, pg);
});

test('Go to code is in the right-click menu of the page and of every control, and F12 goes there too', () => {
  const h = boot();
  h.doc('<Window x:Class="A.W"><Grid><Button Content="Save" /></Grid></Window>');
  const menu = (target) => { target.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); return h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Go to code'); };
  const page = menu(h.$('.win'));
  assert.ok(page, 'on the page');
  page.click();
  assert.strictEqual(JSON.stringify(h.last('goToCode')), JSON.stringify({ type: 'goToCode', path: '' }));
  const btn = menu(h.$('.t-Button'));
  assert.ok(btn, 'on a control');
  btn.click();
  assert.strictEqual(JSON.stringify(h.last('goToCode')), JSON.stringify({ type: 'goToCode', path: '0.0' }));
  h.d.setSelection(['0']);
  h.document.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'F12', bubbles: true }));
  assert.strictEqual(JSON.stringify(h.last('goToCode')), JSON.stringify({ type: 'goToCode', path: '0' }));
});
