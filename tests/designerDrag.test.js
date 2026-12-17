const test = require('node:test');
const assert = require('node:assert');
const { boot } = require('./designerHarness');
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);

/** Make document.elementsFromPoint answer with the chain from el up to the root. */
function pointAt(h, el) {
  const chain = [];
  for (let e = el; e; e = e.parentElement) chain.push(e);
  h.document.elementsFromPoint = () => chain;
}

function dropTool(h, tag, el, x = 50, y = 40) {
  pointAt(h, el);
  const dt = { types: ['application/x-avalonia-tool'], getData: (t) => (t === 'application/x-avalonia-tool' ? tag : ''), setData() {}, dropEffect: '' };
  const ev = new h.window.Event('drop', { bubbles: true, cancelable: true });
  Object.assign(ev, { dataTransfer: dt, clientX: x, clientY: y });
  h.$('#canvas-wrap').dispatchEvent(ev);
}

function drag(h, from, to, dx, dy, opts) {
  pointAt(h, to);
  h.mouse(from, 'mousedown', { clientX: 10, clientY: 10 });
  h.mouse(h.window, 'mousemove', { clientX: 10 + dx, clientY: 10 + dy });
  h.mouse(h.window, 'mouseup', { clientX: 10 + dx, clientY: 10 + dy, ...(opts || {}) });
}

test('dropping a control onto a leaf inside a Grid lands in the Grid and stretches, no margin', () => {
  const h = boot();
  h.doc(`<Window><Grid RowDefinitions="*,*" ColumnDefinitions="*,*"><Button Content="x"/></Grid></Window>`);
  dropTool(h, 'TextBox', h.$('.t-Button'));
  const op = h.last('ops').ops[0];
  eq(op.parent, '0');
  assert.strictEqual(op.tag, 'TextBox');
  for (const k of ['HorizontalAlignment', 'VerticalAlignment', 'Margin']) assert.strictEqual(op.attrs[k], undefined, k);
});

test('dropping onto a Canvas writes Canvas.Left / Canvas.Top', () => {
  const h = boot();
  h.doc(`<Window><Canvas Width="300" Height="200"/></Window>`);
  dropTool(h, 'Button', h.$('.t-Canvas'));
  const op = h.last('ops').ops[0];
  eq(op.parent, '0');
  assert.ok('Canvas.Left' in op.attrs && 'Canvas.Top' in op.attrs);
});

test('dropping onto a StackPanel inserts at a flow index', () => {
  const h = boot();
  h.doc(`<Window><StackPanel><Button Content="a"/><Button Content="b"/></StackPanel></Window>`);
  dropTool(h, 'CheckBox', h.$('.t-StackPanel'));
  const op = h.last('ops').ops[0];
  eq(op.parent, '0');
  assert.strictEqual(typeof op.index, 'number');
});

test('dropping onto a TabControl goes into the selected TabItem', () => {
  const h = boot();
  h.doc(`<Window><TabControl SelectedIndex="1"><TabItem Header="A"/><TabItem Header="B"/></TabControl></Window>`);
  dropTool(h, 'Button', h.$('.t-TabControl'));
  eq(h.last('ops').ops[0].parent, '0.1');
});

test('dropping onto a full Window redirects to its panel; empty Window takes the control', () => {
  const h = boot();
  h.doc(`<Window><Grid/></Window>`);
  dropTool(h, 'Button', h.$('.client'));
  eq(h.last('ops').ops[0].parent, '0');
  h.doc(`<Window/>`);
  dropTool(h, 'Button', h.$('.client'));
  eq(h.last('ops').ops[0].parent, '');
});

test('dropping where nothing can contain shows a hint and sends nothing', () => {
  const h = boot();
  h.doc(`<Window><Border><TextBlock Text="x"/></Border></Window>`);
  const before = h.all('ops').length;
  dropTool(h, 'Button', h.$('.t-TextBlock'));
  // Border > TextBlock: Border is full and its child is a leaf, so the drop falls through to the window which is also full
  assert.strictEqual(h.all('ops').length, before);
  assert.ok(h.$('#toast').classList.contains('show'));
});

test('toolbox note is shown for controls that need a package', () => {
  const h = boot();
  h.doc(`<Window><Grid/></Window>`);
  dropTool(h, 'DataGrid', h.$('.t-Grid'));
  assert.match(h.$('#toast').textContent, /Avalonia\.Controls\.DataGrid/);
});

test('moving inside a Canvas rewrites its position, snapped to the grid', () => {
  const h = boot();
  h.doc(`<Window><Canvas><Button Content="a" Canvas.Left="10" Canvas.Top="20"/></Canvas></Window>`);
  const btn = h.$('.t-Button');
  h.d.setSelection(['0.0']);
  drag(h, btn, h.$('.t-Canvas'), 27, 13);
  const op = h.last('ops').ops[0];
  eq(op, { type: 'setProps', paths: ['0.0'], changes: { 'Canvas.Left': '40', 'Canvas.Top': '32' } });
});

test('Alt disables snapping for moves', () => {
  const h = boot();
  h.doc(`<Window><Canvas><Button Content="a" Canvas.Left="10" Canvas.Top="20"/></Canvas></Window>`);
  h.d.setSelection(['0.0']);
  drag(h, h.$('.t-Button'), h.$('.t-Canvas'), 5, 3, { altKey: true });
  // the mouseup carries altKey, but snap reads the event given to finishMove
  const ch = h.last('ops').ops[0].changes;
  assert.strictEqual(ch['Canvas.Left'], '15');
  assert.strictEqual(ch['Canvas.Top'], '23');
});

test('moving a Grid child only changes its cell, margin and alignment stay untouched', () => {
  const h = boot();
  h.doc(`<Window><Grid><Button Content="a" Width="80" Height="30"/></Grid></Window>`);
  h.d.setSelection(['0.0']);
  drag(h, h.$('.t-Button'), h.$('.t-Grid'), 16, 8);
  const ch = h.last('ops').ops[0].changes;
  eq(Object.keys(ch).sort(), ['Grid.Column', 'Grid.Row']);
});

test('dragging from a Canvas into a StackPanel re-parents and clears Canvas attributes', () => {
  const h = boot();
  h.doc(`<Window><Grid RowDefinitions="*,*"><Canvas><Button Content="a" Canvas.Left="10" Canvas.Top="20"/></Canvas><StackPanel Grid.Row="1"><TextBlock Text="t"/></StackPanel></Grid></Window>`);
  h.d.setSelection(['0.0.0']);
  drag(h, h.$('.t-Button'), h.$('.t-StackPanel'), 100, 100);
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.type, 'move');
  eq(op.path, '0.0.0');
  eq(op.parent, '0.1');
  assert.strictEqual(op.attrs['Canvas.Left'], null);
  assert.strictEqual(op.attrs['Canvas.Top'], null);
  assert.strictEqual(typeof op.index, 'number');
});

test('reordering inside a StackPanel sends a move with an index', () => {
  const h = boot();
  h.doc(`<Window><StackPanel><Button Content="a"/><Button Content="b"/></StackPanel></Window>`);
  h.d.setSelection(['0.0']);
  drag(h, h.$$('.t-Button')[0], h.$('.t-StackPanel'), 0, 50);
  const op = h.last('ops');
  assert.strictEqual(op.ops[0].type, 'move');
  eq(op.ops[0].parent, '0');
  assert.strictEqual(op.selectOnly, true);
});

test('a drag that never leaves the dead zone changes nothing', () => {
  const h = boot();
  h.doc(`<Window><Canvas><Button Content="a" Canvas.Left="10" Canvas.Top="20"/></Canvas></Window>`);
  const before = h.all('ops').length;
  drag(h, h.$('.t-Button'), h.$('.t-Canvas'), 1, 1);
  assert.strictEqual(h.all('ops').length, before);
  eq(h.d.S.selection, ['0.0']);
});

test('a move can never target the dragged control itself', () => {
  const h = boot();
  h.doc(`<Window><StackPanel><StackPanel><Button Content="a"/></StackPanel></StackPanel></Window>`);
  h.d.setSelection(['0.0']);
  const before = h.all('ops').length;
  const inner = h.$$('.t-StackPanel')[1];
  const btn = inner.querySelector('.t-Button');
  // the only things under the pointer are the dragged control and its own child
  h.mouse(inner, 'mousedown', { clientX: 10, clientY: 10 });
  h.document.elementsFromPoint = () => [btn, inner];
  h.mouse(h.window, 'mousemove', { clientX: 30, clientY: 30 });
  h.mouse(h.window, 'mouseup', { clientX: 30, clientY: 30 });
  assert.strictEqual(h.all('ops').length, before);
});

test('resize handle drags set Width/Height; Canvas west/north also move the origin', () => {
  const h = boot();
  h.doc(`<Window><Canvas><Button Content="a" Canvas.Left="20" Canvas.Top="20" Width="80" Height="40"/></Canvas></Window>`);
  h.d.setSelection(['0.0']);
  // jsdom has no layout; stub the rect of the selected element so resize math has a start size
  const btn = h.$('.t-Button');
  btn.getBoundingClientRect = () => ({ left: 20, top: 20, width: 80, height: 40, right: 100, bottom: 60 });
  h.$('#surface-inner').getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 450 });
  h.d.setSelection(['0.0']);
  const eHandle = h.$('.handle.h-se');
  h.mouse(eHandle, 'mousedown', { clientX: 100, clientY: 60 });
  h.mouse(h.window, 'mousemove', { clientX: 125, clientY: 75 });
  h.mouse(h.window, 'mouseup', { clientX: 125, clientY: 75 });
  eq(h.last('ops').ops[0].changes, { Width: '104', Height: '56' });
  const wHandle = h.$('.handle.h-w');
  h.mouse(wHandle, 'mousedown', { clientX: 20, clientY: 40 });
  h.mouse(h.window, 'mousemove', { clientX: 4, clientY: 40 });
  h.mouse(h.window, 'mouseup', { clientX: 4, clientY: 40 });
  const ch = h.last('ops').ops[0].changes;
  assert.strictEqual(ch.Width, '96');
  assert.strictEqual(ch['Canvas.Left'], '4');
  assert.ok(!('Height' in ch));
});

test('window edge grip resizes the window itself', () => {
  const h = boot();
  h.doc(`<Window Width="400" Height="300"><Grid/></Window>`);
  const frame = h.$('.win');
  // the frame is the client area plus its 1px border and the 30px title bar
  eq([frame.style.width, frame.style.height, frame.dataset.chromeW, frame.dataset.chromeH], ['402px', '332px', '2', '32']);
  Object.defineProperty(frame, 'offsetWidth', { value: 402 });
  Object.defineProperty(frame, 'offsetHeight', { value: 332 });
  h.mouse(h.$('.win-grip.grip-se'), 'mousedown', { clientX: 400, clientY: 300 });
  h.mouse(h.window, 'mousemove', { clientX: 463, clientY: 340 });
  h.mouse(h.window, 'mouseup', { clientX: 463, clientY: 340 });
  eq(h.last('ops').ops[0], { type: 'setProps', paths: [''], changes: { Width: '464', Height: '344' } });
});

test('clicking a tab header selects the tab and changes SelectedIndex', () => {
  const h = boot();
  h.doc(`<Window><TabControl><TabItem Header="A"/><TabItem Header="B"/></TabControl></Window>`);
  h.mouse(h.$$('.tabhead')[1], 'mousedown');
  eq(h.d.S.selection, ['0.1']);
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0'], changes: { SelectedIndex: '1' } });
});

test('in-place text edit posts a property change or a setText', () => {
  const h = boot();
  h.doc(`<Window><StackPanel><Button Content="old"/><TextBlock>body</TextBlock></StackPanel></Window>`);
  const open = (sel) => {
    h.$(sel).dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
    h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Edit Text...').click();
  };
  open('.t-Button');
  const input = h.$('#textedit');
  assert.strictEqual(input.value, 'old');
  input.value = 'new';
  input.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.0'], changes: { Content: 'new' } });
});

test('dragging a toolbox item over a Grid highlights only the hovered cell', () => {
  const h = boot();
  h.doc(`<Window><Grid RowDefinitions="20,30" ColumnDefinitions="40,50"/></Window>`);
  const grid = h.$('.t-Grid');
  grid.getBoundingClientRect = () => ({ left: 100, top: 200, width: 90, height: 50, right: 190, bottom: 250 });
  h.$('#surface-inner').getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 450 });
  // jsdom has no layout, so give it the resolved tracks a browser would report
  const real = h.window.getComputedStyle.bind(h.window);
  h.window.getComputedStyle = (e) => (e === grid ? { gridTemplateColumns: '40px 50px', gridTemplateRows: '20px 30px' } : real(e));
  pointAt(h, grid);
  const dt = { types: ['application/x-avalonia-tool'], getData: () => 'Button', dropEffect: '' };
  const over = (x, y) => {
    const ev = new h.window.Event('dragover', { bubbles: true, cancelable: true });
    Object.assign(ev, { dataTransfer: dt, clientX: x, clientY: y });
    h.$('#canvas-wrap').dispatchEvent(ev);
    return h.$$('.marker.target').map((m) => [m.style.left, m.style.top, m.style.width, m.style.height]);
  };
  eq(over(110, 205), [['100px', '200px', '40px', '20px']]);  // row 0, col 0
  eq(over(160, 235), [['140px', '220px', '50px', '30px']]);  // row 1, col 1
  eq(over(110, 235), [['100px', '220px', '40px', '30px']]);  // row 1, col 0
});

test('a container dropped into a Grid cell fills the cell: only Row and Column, no pinning', () => {
  const h = boot();
  h.doc(`<Window><Grid RowDefinitions="*,*" ColumnDefinitions="*,*"/></Window>`);
  const grid = h.$('.t-Grid');
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 });
  const real = h.window.getComputedStyle.bind(h.window);
  h.window.getComputedStyle = (e) => (e === grid ? { gridTemplateColumns: '100px 100px', gridTemplateRows: '50px 50px' } : real(e));
  for (const tag of ['Grid', 'StackPanel', 'Border', 'ScrollViewer', 'ListBox']) {
    dropTool(h, tag, grid, 150, 75);
    const op = h.last('ops').ops[0];
    assert.strictEqual(op.tag, tag);
    eq(op.attrs, { 'Grid.Row': '1', 'Grid.Column': '1' }, tag);
  }
  // plain controls stretch too: no alignment, no margin
  for (const tag of ['TextBox', 'TextBlock', 'Slider']) {
    dropTool(h, tag, grid, 150, 75);
    eq(h.last('ops').ops[0].attrs, { 'Grid.Row': '1', 'Grid.Column': '1' }, tag);
  }
  // controls that are Left aligned by default in the Fluent theme get an explicit Stretch, still no margin
  for (const tag of ['Button', 'CheckBox', 'ComboBox', 'ToggleSwitch']) {
    dropTool(h, tag, grid, 150, 75);
    eq(h.last('ops').ops[0].attrs, { 'Grid.Row': '1', 'Grid.Column': '1', HorizontalAlignment: 'Stretch' }, tag);
  }
});

test('dragging a cell-filling container to another cell changes Row and Column instead of pinning it', () => {
  const h = boot();
  h.doc(`<Window><Grid RowDefinitions="*,*" ColumnDefinitions="*,*"><StackPanel/></Grid></Window>`);
  const grid = h.$('.t-Grid');
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 });
  const real = h.window.getComputedStyle.bind(h.window);
  h.window.getComputedStyle = (e) => (e === grid ? { gridTemplateColumns: '100px 100px', gridTemplateRows: '50px 50px' } : real(e));
  h.d.setSelection(['0.0']);
  const sp = h.$('.t-StackPanel');
  pointAt(h, grid);
  h.mouse(sp, 'mousedown', { clientX: 10, clientY: 10 });
  h.mouse(h.window, 'mousemove', { clientX: 150, clientY: 75 });
  h.mouse(h.window, 'mouseup', { clientX: 150, clientY: 75 });
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.0'], changes: { 'Grid.Row': '1', 'Grid.Column': '1' } });
});

test('moving a control from another panel into a Grid cell stretches it and keeps its margin', () => {
  const h = boot();
  h.doc(`<Window><StackPanel><Button Content="a" HorizontalAlignment="Left" Margin="4"/></StackPanel><Grid RowDefinitions="*,*"/></Window>`);
  h.d.setSelection(['0.0']);
  drag(h, h.$('.t-Button'), h.$('.t-Grid'), 10, 10);
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.type, 'move');
  // a Button is Left by default, so leaving the old explicit Left is replaced by Stretch rather than cleared
  assert.strictEqual(op.attrs.HorizontalAlignment, 'Stretch');
  assert.strictEqual(op.attrs.Margin, undefined, 'margin is not touched');
});

test('dragging the window title bar moves the preview on the canvas and sends no edit', () => {
  const h = boot();
  h.doc(`<Window Title="Main"><Button Content="x"/></Window>`);
  const inner = h.$('#surface-inner');
  assert.strictEqual(inner.style.left, '40px');
  assert.strictEqual(inner.style.top, '40px');
  const before = h.all('ops').length;
  h.mouse(h.$('.titlebar'), 'mousedown', { clientX: 10, clientY: 10 });
  h.mouse(h.window, 'mousemove', { clientX: 130, clientY: 70 });
  h.mouse(h.window, 'mouseup', { clientX: 130, clientY: 70 });
  assert.strictEqual(inner.style.left, '160px');
  assert.strictEqual(inner.style.top, '100px');
  assert.strictEqual(h.all('ops').length, before);
  h.mouse(h.$('.titlebar'), 'dblclick');
  assert.strictEqual(inner.style.left, '40px');
  assert.strictEqual(inner.style.top, '40px');
});

test('a UserControl preview gets a move tab that drags it', () => {
  const h = boot();
  h.doc(`<UserControl><Button Content="x"/></UserControl>`, { kind: 'UserControl' });
  const tag = h.$('.win-tag');
  assert.ok(tag);
  h.mouse(tag, 'mousedown', { clientX: 10, clientY: 10 });
  h.mouse(h.window, 'mousemove', { clientX: 60, clientY: 10 });
  h.mouse(h.window, 'mouseup', { clientX: 60, clientY: 10 });
  assert.strictEqual(h.$('#surface-inner').style.left, '90px');
});
