const test = require('node:test');
const assert = require('node:assert');
const { boot } = require('./designerHarness');
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);
/** The size the canvas draws the page at: the frame less its border and title bar. */
const designSizeOf = (h) => { const f = h.$('.win'); return [parseFloat(f.style.width) - Number(f.dataset.chromeW) + 'px', parseFloat(f.style.height) - Number(f.dataset.chromeH) + 'px']; };

const DOC = `<Window xmlns="https://github.com/avaloniaui" x:Class="A.W" Title="Demo" Width="500" Height="300">
    <Grid RowDefinitions="Auto,*" ColumnDefinitions="100,2*">
        <Button x:Name="go" Content="Go" Click="go_Click" />
        <StackPanel Grid.Row="1" Grid.Column="1" Spacing="4">
            <TextBlock Text="hello" FontSize="20" Foreground="#80FF0000" />
            <CheckBox Content="Check" IsChecked="True" />
        </StackPanel>
    </Grid>
</Window>`;

test('boots, builds toolbox and renders the document', () => {
  const h = boot();
  assert.ok(h.$$('.tb-item').length > 20, 'toolbox populated');
  assert.ok(h.$$('.tb-head').some((e) => e.textContent === 'Common Controls'));
  h.doc(DOC);
  assert.strictEqual(h.$('.titlebar .title').textContent, 'Demo');
  assert.strictEqual(designSizeOf(h)[0], '500px');
  const btn = h.$('.t-Button');
  assert.ok(btn);
  assert.strictEqual(btn.dataset.path, '0.0');
  assert.strictEqual(btn.textContent, 'Go');
  const grid = h.$('.t-Grid');
  assert.strictEqual(grid.style.gridTemplateColumns, '100px minmax(0,2fr)');
  assert.strictEqual(grid.style.gridTemplateRows, 'auto minmax(0,1fr)');
  const sp = h.$('.t-StackPanel');
  assert.strictEqual(sp.style.gridRow, '2 / span 1');
  assert.strictEqual(sp.style.gridColumn, '2 / span 1');
  assert.strictEqual(sp.style.gap, '4px');
  assert.strictEqual(h.$('.t-TextBlock').style.fontSize, '20px');
  assert.ok(h.$('.t-CheckBox .glyph.on'), 'checked glyph');
});

test('value helpers', () => {
  const h = boot();
  const d = h.d;
  assert.strictEqual(d.colorToCss('#80FF0000'), 'rgba(255,0,0,0.502)');
  assert.strictEqual(d.colorToCss('#F00'), '#F00');
  assert.strictEqual(d.colorToCss('CornflowerBlue'), 'cornflowerblue');
  assert.strictEqual(d.colorToCss('{DynamicResource X}'), null);
  eq(d.parseThickness('4'), [4, 4, 4, 4]);
  eq(d.parseThickness('1,2'), [1, 2, 1, 2]);
  eq(d.parseThickness('1,2,3,4'), [1, 2, 3, 4]);
  eq(d.parseThickness('bad'), [0, 0, 0, 0]);
  assert.strictEqual(d.defsToCss(['Auto', '*', '3*', '25']), 'auto minmax(0,1fr) minmax(0,3fr) 25px');
  assert.strictEqual(d.snap(13, {}), 16);
  assert.strictEqual(d.snap(13, { altKey: true }), 13);
});

test('DockPanel nests wrappers in dock order and fills the last child', () => {
  const h = boot();
  h.doc(`<Window><DockPanel><Menu DockPanel.Dock="Top"><MenuItem Header="File"/></Menu><Border DockPanel.Dock="Bottom" Height="20"/><TextBlock Text="fill"/></DockPanel></Window>`);
  const dock = h.$('.t-DockPanel');
  assert.strictEqual(dock.style.flexDirection, 'column', 'Menu docked to the top');
  const rest = dock.querySelector('.dock-rest');
  assert.ok(rest, 'nested remainder wrapper');
  assert.strictEqual(rest.style.flexDirection, 'column-reverse', 'Border docked to the bottom inside the remainder');
  assert.ok(h.$('.t-TextBlock').closest('.dock-rest'));
  assert.ok(!rest.dataset.path, 'wrapper must not be selectable');
});

test('click selects, overlay and properties follow', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-Button'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  eq(h.d.S.selection, ['0.0']);
  assert.ok(h.$('.sel-box.primary'));
  assert.strictEqual(h.$$('.handle').length, 8);
  assert.strictEqual(h.$('#props-title').textContent, 'go : Button');
  const content = h.$('.pg-row[data-prop="Content"] .pg-input');
  assert.strictEqual(content.value, 'Go');
  assert.ok(h.$('.pg-row[data-prop="Content"] .pg-label').classList.contains('is-set'));
  assert.ok(!h.$('.pg-row[data-prop="Width"] .pg-label').classList.contains('is-set'));
  // attached Grid props come from the parent layout
  assert.ok(h.$('.pg-row[data-prop="Grid.Row"]'));
  assert.ok(!h.$('.pg-row[data-prop="Canvas.Left"]'));
  assert.strictEqual(h.last('selection').paths[0], '0.0');
});

test('editing a property posts a setProps op; invalid numbers are rejected', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-Button'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const width = h.$('.pg-row[data-prop="Width"] .pg-input');
  width.value = '120';
  width.dispatchEvent(new h.window.Event('change'));
  let op = h.last('ops');
  eq(op.ops[0], { type: 'setProps', paths: ['0.0'], changes: { Width: '120' } });
  const before = h.all('ops').length;
  width.value = 'abc';
  width.dispatchEvent(new h.window.Event('change'));
  assert.strictEqual(h.all('ops').length, before, 'no op for a bad number');
  assert.ok(h.$('#toast').classList.contains('show'));
  // clearing removes the attribute
  const content = h.$('.pg-row[data-prop="Content"] .pg-input');
  content.value = '';
  content.dispatchEvent(new h.window.Event('change'));
  op = h.last('ops');
  eq(op.ops[0].changes, { Content: null });
});

test('enum rows are selects with the allowed values', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-Button'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const sel = h.$('.pg-row[data-prop="HorizontalAlignment"] select');
  eq([...sel.options].map((o) => o.value), ['', 'Left', 'Center', 'Right', 'Stretch']);
  sel.value = 'Center';
  sel.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0].changes, { HorizontalAlignment: 'Center' });
});

test('multi-select shows shared properties and applies edits to all', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-TextBlock'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  h.mouse(h.$('.t-CheckBox'), 'mousedown', { ctrlKey: true });
  h.mouse(h.window, 'mouseup');
  eq(h.d.S.selection, ['0.1.0', '0.1.1']);
  assert.strictEqual(h.$('#props-title').textContent, '2 controls selected');
  assert.ok(h.$('.pg-row[data-prop="Margin"]'), 'shared property');
  assert.ok(!h.$('.pg-row[data-prop="Text"]'), 'Text is not shared with CheckBox');
  const m = h.$('.pg-row[data-prop="Margin"] .pg-input');
  m.value = '4';
  m.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0].paths, ['0.1.0', '0.1.1']);
});

test('events tab lists events and wiring posts wireEvent', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-Button'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  h.$$('.ptab').find((b) => b.dataset.tab === 'events').click();
  const click = h.$('.ev-row[data-event="Click"] input');
  assert.strictEqual(click.value, 'go_Click');
  assert.strictEqual(click.placeholder, 'go_Click');
  const pointer = h.$('.ev-row[data-event="PointerPressed"] input');
  pointer.value = 'OnDown';
  pointer.dispatchEvent(new h.window.Event('change'));
  eq(h.last('wireEvent'), { type: 'wireEvent', path: '0.0', event: 'PointerPressed', handler: 'OnDown' });
  // double click on the canvas control wires the default event
  h.mouse(h.$('.t-Button'), 'dblclick');
  assert.strictEqual(h.last('wireEvent').event, 'Click');
});

test('toolbox double-click inserts into the selected container', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-StackPanel'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const item = h.$$('.tb-item').find((e) => e.dataset.tag === 'Slider');
  item.dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.type, 'insert');
  assert.strictEqual(op.parent, '0.1');
  assert.strictEqual(op.tag, 'Slider');
});

test('double-click insert into a Grid stretches to the cell; into Canvas uses Canvas props', () => {
  const h = boot();
  h.doc(`<Window><Grid/></Window>`);
  h.mouse(h.$('.t-Grid'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  h.$$('.tb-item').find((e) => e.dataset.tag === 'Button').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  // a Button is Left aligned by default in the Fluent theme, so it gets an explicit Stretch and nothing else
  eq(h.last('ops').ops[0].attrs, { HorizontalAlignment: 'Stretch' });
  h.doc(`<Window><Canvas/></Window>`);
  h.mouse(h.$('.t-Canvas'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  h.$$('.tb-item').find((e) => e.dataset.tag === 'Button').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  eq(h.last('ops').ops[0].attrs, { 'Canvas.Left': '20', 'Canvas.Top': '20' });
});

test('right clicking a toolbox control shows a preview card with its states and actions', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  const tool = (t) => h.$$('.tb-item').find((e) => e.dataset.tag === t);
  tool('CheckBox').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }));
  const card = h.$('#tool-peek');
  assert.ok(card, 'the card opens');
  assert.strictEqual(card.querySelector('.tp-name').textContent, 'CheckBox');
  assert.ok(card.querySelector('.tp-stage .ctl.t-CheckBox.chk'), 'the real control is drawn');
  const states = h.$$('#tool-peek .tp-state').map((b) => b.dataset.state);
  assert.ok(states.includes('checked') && states.includes('indeterminate'), states.join());
  h.$('#tool-peek .tp-state[data-state="checked"]').click();
  assert.ok(h.$('#tool-peek .t-CheckBox').textContent.includes('✓'), 'trying a state redraws the control in it');
  // a click elsewhere closes it
  h.document.body.dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true }));
  return new Promise((r) => setTimeout(r, 5)).then(() => {
    h.document.body.dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true }));
    assert.strictEqual(h.$('#tool-peek'), null);
    // Add to page adds it, as a double click would
    h.d.setSelection(['0']);
    tool('Button').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    h.$('#tool-peek .tp-add').click();
    const op = h.last('ops').ops[0];
    eq([op.type, op.tag, op.parent], ['insert', 'Button', '0']);
    assert.strictEqual(h.$('#tool-peek'), null);
    // New styled class opens the class step with the control picked
    tool('Button').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    h.$('#tool-peek .tp-style').click();
    assert.ok(h.$('.new-class-dialog .nc-card.on[data-type="Button"]'), 'Button is already picked');
  });
});

test('toolbox search filters', () => {
  const h = boot();
  const s = h.$('#tb-search');
  s.value = 'slid';
  s.dispatchEvent(new h.window.Event('input'));
  eq(h.$$('.tb-item').map((e) => e.dataset.tag), ['Slider']);
  s.value = 'zzzz';
  s.dispatchEvent(new h.window.Event('input'));
  assert.ok(h.$('.empty-note'));
});

test('keyboard: delete, duplicate, copy, paste, select all, escape', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-CheckBox'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  h.key('Delete');
  eq(h.last('ops'), { type: 'ops', ops: [{ type: 'remove', paths: ['0.1.1'] }], selectParent: true });
  h.key('d', { ctrlKey: true });
  eq(h.last('ops').ops[0], { type: 'duplicate', paths: ['0.1.1'] });
  h.key('c', { ctrlKey: true });
  eq(h.last('copy'), { type: 'copy', paths: ['0.1.1'], cut: false });
  h.key('x', { ctrlKey: true });
  assert.strictEqual(h.last('copy').cut, true);
  h.key('v', { ctrlKey: true });
  const paste = h.last('paste');
  // CheckBox is a leaf-like container, so paste goes next to it
  assert.strictEqual(paste.parent, '0.1');
  assert.strictEqual(paste.index, 2);
  h.key('a', { ctrlKey: true });
  eq(h.d.S.selection, ['0.1.0', '0.1.1']);
  h.key('Escape');
  eq(h.d.S.selection, []);
});

test('keyboard shortcuts are ignored while typing in a field', () => {
  const h = boot();
  h.doc(DOC);
  h.mouse(h.$('.t-Button'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const before = h.all('ops').length;
  const input = h.$('.pg-row[data-prop="Content"] .pg-input');
  h.key('Delete', {}, input);
  assert.strictEqual(h.all('ops').length, before);
});

test('arrow keys nudge Canvas children and reorder stack children', () => {
  const h = boot();
  h.doc(`<Window><Canvas><Button Canvas.Left="10" Canvas.Top="20"/></Canvas></Window>`);
  h.mouse(h.$('.t-Button'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  h.key('ArrowRight', { shiftKey: true });
  eq(h.last('ops').ops[0].changes, { 'Canvas.Left': '18', 'Canvas.Top': '20' });
  h.doc(`<Window><StackPanel><Button Content="a"/><Button Content="b"/></StackPanel></Window>`);
  h.d.setSelection(['0.0']);
  h.key('ArrowDown');
  eq(h.last('ops').ops[0], { type: 'move', path: '0.0', parent: '0', index: 2 });
});

test('context menu offers type specific verbs', () => {
  const h = boot();
  h.doc(`<Window><TabControl><TabItem Header="a"/></TabControl><Menu/></Window>`);
  const open = (sel) => {
    h.$(sel).dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    return h.$$('#ctxmenu .ctx-item').map((e) => e.firstChild.textContent);
  };
  let items = open('.t-TabControl');
  assert.ok(items.includes('Add Tab') && items.includes('Bring to Front') && items.includes('Wire Default Event'));
  assert.ok(h.$('#ctxmenu').classList.contains('show'));
  items = open('.t-Menu');
  assert.ok(items.includes('Add MenuItem'));
  // clicking Add Tab posts an insert
  open('.t-TabControl');
  h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Add Tab').click();
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.tag, 'TabItem');
  assert.ok(op.snippet.includes('Header="Tab 2"'));
});

test('selection survives a doc refresh, and select hints win', () => {
  const h = boot();
  h.doc(DOC);
  h.d.setSelection(['0.1.1']);
  h.doc(DOC);
  eq(h.d.S.selection, ['0.1.1']);
  h.doc(DOC, { selectPath: '0.0|0.1' });
  eq(h.d.S.selection, ['0.0', '0.1']);
  h.doc(`<Window/>`);
  eq(h.d.S.selection, [], 'stale paths are dropped');
});

test('parse errors show a banner and keep the last design', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree: null, errors: [{ message: 'Mismatched end tag', line: 3 }], kind: 'Window', selectPath: null } }));
  assert.ok(h.$('#errbanner').classList.contains('show'));
  assert.ok(h.$('#errbanner').textContent.includes('line 3'));
  // tree is null: the old render stays on screen
  assert.ok(h.$('.t-Button'));
});

test('unknown (custom) controls render as labelled placeholders and stay selectable', () => {
  const h = boot();
  h.doc(`<Window xmlns:local="clr-namespace:X"><local:Gauge Width="50"><Button Content="in"/></local:Gauge></Window>`);
  const g = h.$('.unknown');
  assert.ok(g.textContent.includes('local:Gauge'));
  assert.ok(g.querySelector('.t-Button'));
  h.mouse(g, 'mousedown');
  h.mouse(h.window, 'mouseup');
  eq(h.d.S.selection, ['0']);
  assert.ok(h.$('.pg-row[data-prop="Width"]'));
});

test('property elements: rows written as definition elements are drawn and listed with their limits', () => {
  const h = boot();
  h.doc(`<Window><Grid><Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition MaxHeight="300"/></Grid.RowDefinitions><Button Grid.Row="1"/></Grid></Window>`);
  assert.strictEqual(h.$('.t-Grid').style.gridTemplateRows, 'auto minmax(0,300px)');
  h.mouse(h.$('.t-Grid'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const rows = h.$$('.pg-row[data-prop="RowDefinitions"] .gt-row:not(.gt-head)');
  eq(rows.map((r) => [r.querySelector('.gt-size').value, r.querySelector('.gt-max').value]), [['Auto', ''], ['*', '300']]);
});

test('Canvas, Stack orientation, Tab strip, TextBox watermark and disabled states render', () => {
  const h = boot();
  h.doc(`<Window><StackPanel Orientation="Horizontal"><TextBox Watermark="type"/><Button Content="x" IsVisible="False"/><TabControl SelectedIndex="1"><TabItem Header="A"/><TabItem Header="B"><TextBlock Text="in-b"/></TabItem></TabControl></StackPanel></Window>`);
  assert.strictEqual(h.$('.t-StackPanel').style.flexDirection, 'row');
  assert.strictEqual(h.$('.t-TextBox .hint').textContent, 'type');
  assert.ok(h.$('.t-Button').classList.contains('hidden-ctl'));
  eq(h.$$('.tabhead').map((e) => e.textContent), ['A', 'B']);
  assert.ok(h.$('.tabhead.sel').textContent === 'B');
  assert.ok(h.$('.t-TextBlock'), 'selected tab content is rendered');
});

test('window size comes from d:Design* for user controls and defaults apply', () => {
  const h = boot();
  h.doc(`<UserControl xmlns:d="x" d:DesignWidth="320" d:DesignHeight="200"><Grid/></UserControl>`);
  eq(designSizeOf(h), ['320px', '200px']);
  assert.ok(!h.$('.titlebar'));
  h.doc(`<Window><Grid/></Window>`);
  assert.strictEqual(designSizeOf(h)[0], '800px');
});

test('zoom changes the surface transform and persists', () => {
  const h = boot();
  h.doc(DOC);
  const z = h.$('#zoomsel');
  z.value = '50';
  z.dispatchEvent(new h.window.Event('change'));
  assert.strictEqual(h.$('#surface-inner').style.transform, 'scale(0.5)');
  assert.strictEqual(h.$('#zoomlabel').textContent, '50%');
  h.$('#zoomlabel').click();
  assert.strictEqual(h.$('#zoomlabel').textContent, '100%');
});

test('outline lists every control and selects on change', () => {
  const h = boot();
  h.doc(DOC);
  const opts = [...h.$('#outline').options].map((o) => o.textContent.trim());
  eq(opts, ['Window', 'Grid', 'go (Button)', 'StackPanel', 'TextBlock', 'CheckBox']);
  h.$('#outline').value = '0.1.0';
  h.$('#outline').dispatchEvent(new h.window.Event('change'));
  eq(h.d.S.selection, ['0.1.0']);
});

test('a Window or Border whose only content is text still shows it', () => {
  const h = boot();
  h.doc('<Window Title="T">\n    Welcome to Avalonia!\n</Window>');
  assert.strictEqual(h.$('.client').textContent.trim(), 'Welcome to Avalonia!');
  h.doc('<Window><Border>inside</Border></Window>');
  assert.strictEqual(h.$('.t-Border').textContent.trim(), 'inside');
});

test('binding picker lists data class string properties and writes {Binding X}', () => {
  const h = boot();
  h.doc('<Window><StackPanel><TextBlock Text="plain"/><TextBlock Text="{Binding Title}"/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'Vm', source: 'x:DataType', props: ['Subtitle', 'Title'] } } }));
  h.d.setSelection(['0.0']);
  const row = h.$('.pg-row[data-prop="Text"]');
  const sel = row.querySelector('.pg-bind');
  assert.ok(sel, 'select present on a text property');
  eq([...sel.options].map((o) => o.textContent), ['Bind to...', 'Subtitle', 'Title']);
  sel.value = 'Subtitle';
  sel.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.0'], changes: { Text: '{Binding Subtitle}' } });
  assert.strictEqual(h.last('ops').bind, 'Subtitle', 'host is told which property to make reactive');

  // an already bound control shows its property and can clear the binding
  h.d.setSelection(['0.1']);
  const sel2 = h.$('.pg-row[data-prop="Text"] .pg-bind');
  assert.strictEqual(sel2.value, 'Title');
  assert.strictEqual(sel2.options[0].textContent, 'Clear binding');
  sel2.value = '__none';
  sel2.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.1'], changes: { Text: null } });
  assert.strictEqual(h.last('ops').bind, undefined, 'clearing a binding changes no code');
});

test('no binding picker without a data class, and none on non text properties', () => {
  const h = boot();
  h.doc('<Window><TextBlock Text="x" Width="10"/></Window>');
  h.d.setSelection(['0']);
  assert.strictEqual(h.$$('.pg-bind').length, 0);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'Vm', source: 'code-behind', props: ['A'] } } }));
  assert.strictEqual(h.$$('.pg-bind').length, h.$$('.pg-row').filter((r) => r.dataset.prop === 'Text').length);
  assert.strictEqual(h.$('.pg-row[data-prop="Width"] .pg-bind'), null);
});

test('context menu offers Bind and lists the data class properties', () => {
  const h = boot();
  h.doc('<Window><StackPanel><TextBlock Text="x"/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'Vm', source: 'x:DataType', props: ['Name', 'Title'] } } }));
  const open = () => h.$('.t-TextBlock').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  open();
  const item = h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Bind Text...');
  assert.ok(item);
  item.click();
  eq(h.$$('#ctxmenu .ctx-item').map((e) => e.firstChild.textContent), ['Bind Text to Vm:', 'Name', 'Title']);
  h.$$('#ctxmenu .ctx-item')[2].click();
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.0'], changes: { Text: '{Binding Title}' } });
  assert.strictEqual(h.last('ops').bind, 'Title');
});

test('the submenu survives the click bubbling to the window handler', () => {
  const h = boot();
  h.doc('<Window><StackPanel><TextBlock Text="x"/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'Vm', source: 'x:DataType', props: ['Name'] } } }));
  h.$('.t-TextBlock').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  const item = h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Bind Text...');
  // a real browser keeps the original propagation path even though the row is detached; emulate it
  let reachedWindow = false;
  h.window.addEventListener('click', () => { reachedWindow = true; });
  item.click();
  assert.strictEqual(reachedWindow, false, 'click must not reach the window handler');
  assert.ok(h.$('#ctxmenu').classList.contains('show'));
});

test('property search filters rows and categories, survives selection changes, Escape clears', () => {
  const h = boot();
  h.doc('<Window><StackPanel><Button Content="a"/><TextBlock Text="b"/></StackPanel></Window>');
  h.d.setSelection(['0.0']);
  const search = h.$('#pg-search');
  assert.ok(search, 'search box exists');
  const total = h.$$('.pg-row').length;
  search.value = 'margin';
  search.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const visible = () => h.$$('.pg-row').filter((r) => !r.classList.contains('filtered-out')).map((r) => r.dataset.prop);
  assert.ok(visible().length >= 1 && visible().every((n) => n.toLowerCase().includes('margin')), visible().join(','));
  assert.ok(h.$$('.pg-cat').some((c) => c.classList.contains('filtered-out')), 'empty categories are hidden');
  // the filter persists when another control is selected
  h.d.setSelection(['0.1']);
  assert.ok(visible().every((n) => n.toLowerCase().includes('margin')));
  // no matches shows a note
  search.value = 'zzzz';
  search.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.strictEqual(visible().length, 0);
  assert.ok(h.$('.no-match'));
  // Escape clears
  search.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(search.value, '');
  assert.strictEqual(visible().length, total === 0 ? 0 : h.$$('.pg-row').length);
  assert.strictEqual(h.$('.no-match'), null);
});

test('property search also filters the Events tab', () => {
  const h = boot();
  h.doc('<Window><Button Content="a"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'events').click();
  const search = h.$('#pg-search');
  search.value = 'click';
  search.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const vis = h.$$('.ev-row').filter((r) => !r.classList.contains('filtered-out')).map((r) => r.dataset.event);
  assert.ok(vis.includes('Click') && vis.every((n) => n.toLowerCase().includes('click')), vis.join(','));
});

test('a Grid shows dashed guide cells for every row and column and they never intercept clicks', () => {
  const h = boot();
  h.doc('<Window><Grid RowDefinitions="Auto,*" ColumnDefinitions="*,*,*"><Button Content="a"/></Grid></Window>');
  const cells = h.$$('.t-Grid > .grid-cell');
  assert.strictEqual(cells.length, 6);
  eq(cells.map((c) => c.style.gridRow.replace(/ /g, '') + '|' + c.style.gridColumn.replace(/ /g, '')), ['1/2|1/2', '1/2|2/3', '1/2|3/4', '2/3|1/2', '2/3|2/3', '2/3|3/4']);
  assert.strictEqual(cells.filter((c) => c.classList.contains('last-col')).length, 2);
  assert.ok(!cells[0].classList.contains('ctl'), 'guides are not controls');
  // controls and selection are unaffected by the guides
  h.d.setSelection(['0.0']);
  eq(h.d.S.selection, ['0.0']);
  h.doc('<Window><Grid/></Window>');
  assert.strictEqual(h.$$('.t-Grid > .grid-cell').length, 1);
});

test('the Grid lines checkbox toggles the guides and remembers the choice', () => {
  const h = boot();
  h.doc('<Window><Grid RowDefinitions="*,*"/></Window>');
  const chk = h.$('#chk-gridlines');
  assert.ok(chk && chk.checked, 'on by default');
  assert.ok(!h.document.body.classList.contains('hide-grid-lines'));
  chk.checked = false;
  chk.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.ok(h.document.body.classList.contains('hide-grid-lines'));
  chk.checked = true;
  chk.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.ok(!h.document.body.classList.contains('hide-grid-lines'));
});

const BIND_INFO = {
  className: 'Vm', source: 'x:DataType', props: ['Title'],
  members: [
    { name: 'Title', type: 'string', kind: 'string' },
    { name: 'Count', type: 'int', kind: 'number' },
    { name: 'IsBusy', type: 'bool', kind: 'bool' },
    { name: 'People', type: 'ObservableCollection<Person>', kind: 'collection', itemType: 'Person' },
    { name: 'Selected', type: 'Person', kind: 'other' },
  ],
  types: { Person: { ns: 'Demo', members: [{ name: 'Name', type: 'string', kind: 'string' }, { name: 'Age', type: 'int', kind: 'number' }] } },
};
function bindTab(h, doc, sel) {
  h.doc(doc);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: BIND_INFO } }));
  h.d.setSelection([sel]);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
}
const setSel = (h, el, v) => { el.value = v; el.dispatchEvent(new h.window.Event('change', { bubbles: true })); };

test('Binding tab lists properties with the matching members first', () => {
  const h = boot();
  bindTab(h, '<Window><StackPanel><TextBlock Text="hi"/></StackPanel></Window>', '0.0');
  const row = h.$('.bd-row[data-prop="Text"]');
  assert.ok(row, 'Text row');
  const groups = [...row.querySelectorAll('optgroup')].map((g) => g.label);
  eq(groups, ['Matching type', 'Other']);
  eq([...row.querySelector('optgroup').querySelectorAll('option')].map((o) => o.value), ['Title']);
  // numbers match number properties, bools match bool properties
  const w = bindTab, _ = w;
  assert.ok(h.$('.bd-row[data-prop="Opacity"]'));
  eq([...h.$('.bd-row[data-prop="IsVisible"]').querySelector('optgroup').querySelectorAll('option')].map((o) => o.value), ['IsBusy']);
  assert.ok(h.$('.bd-source').textContent.includes('Vm'));
});

test('choosing a path writes {Binding X} and tells the host which property to make reactive', () => {
  const h = boot();
  bindTab(h, '<Window><StackPanel><TextBlock Text="hi"/></StackPanel></Window>', '0.0');
  setSel(h, h.$('.bd-row[data-prop="Text"] .bd-path'), 'Title');
  const m = h.last('ops');
  eq(m.ops[0], { type: 'setProps', paths: ['0.0'], changes: { Text: '{Binding Title}' } });
  assert.strictEqual(m.bind, 'Title');
});

test('mode and string format edit an existing binding and keep its other arguments', () => {
  const h = boot();
  bindTab(h, '<Window><StackPanel><TextBlock Text="{Binding Count, FallbackValue=0}"/></StackPanel></Window>', '0.0');
  const row = h.$('.bd-row[data-prop="Text"]');
  assert.strictEqual(row.querySelector('.bd-path').value, 'Count');
  setSel(h, row.querySelector('.bd-mode'), 'TwoWay');
  eq(h.last('ops').ops[0].changes, { Text: '{Binding Count, FallbackValue=0, Mode=TwoWay}' });
  setSel(h, row.querySelector('.bd-fmt'), '{0:F2}');
  eq(h.last('ops').ops[0].changes, { Text: '{Binding Count, FallbackValue=0, StringFormat={}{0:F2}}' });
  setSel(h, row.querySelector('.bd-path'), '');
  eq(h.last('ops').ops[0].changes, { Text: null });
});

test('bound properties are grouped first and literal values are noted, not lost', () => {
  const h = boot();
  bindTab(h, '<Window><StackPanel><TextBlock Text="{Binding Title}" Foreground="Red"/></StackPanel></Window>', '0.0');
  const first = h.$('.pg-cat-head');
  assert.strictEqual(first.textContent, 'Bound');
  assert.ok(h.$('.bd-row[data-prop="Foreground"] .bd-note').textContent.includes('Red'));
});

test('ListBox: ItemsSource lists collections, SelectedItem and SelectedIndex are offered, two way by default', () => {
  const h = boot();
  bindTab(h, '<Window><ListBox/></Window>', '0');
  eq([...h.$$('.pg-cat-head')].map((x) => x.textContent).slice(0, 2), ['Items', 'Available']);
  const items = h.$('.bd-row[data-prop="ItemsSource"]');
  eq([...items.querySelector('optgroup').querySelectorAll('option')].map((o) => o.value), ['People']);
  setSel(h, items.querySelector('.bd-path'), 'People');
  const m = h.last('ops');
  eq(m.ops[0].changes, { ItemsSource: '{Binding People}' });
  assert.strictEqual(m.bind, 'People');
  setSel(h, h.$('.bd-row[data-prop="SelectedItem"] .bd-path'), 'Selected');
  eq(h.last('ops').ops[0].changes, { SelectedItem: '{Binding Selected, Mode=TwoWay}' });
  setSel(h, h.$('.bd-row[data-prop="SelectedIndex"] .bd-path'), 'Count');
  eq(h.last('ops').ops[0].changes, { SelectedIndex: '{Binding Count, Mode=TwoWay}' });
});

test('ListBox item template tools appear once ItemsSource is bound to a collection', () => {
  const h = boot();
  bindTab(h, '<Window><ListBox/></Window>', '0');
  assert.ok(h.$('.bd-items .bd-note').textContent.includes('bind ItemsSource'));
  assert.strictEqual(h.$('.bd-create'), null);
  bindTab(h, '<Window><ListBox ItemsSource="{Binding People}"/></Window>', '0');
  const sel = h.$('.bd-items select');
  eq([...sel.options].map((o) => o.value), ['Name', 'Age']);
  assert.strictEqual(sel.value, 'Name');
  sel.value = 'Age';
  h.$('.bd-create').click();
  eq(h.last('createItemTemplate'), { type: 'createItemTemplate', path: '0', itemType: 'Person', prop: 'Age' });
  // already templated
  bindTab(h, '<Window><ListBox ItemsSource="{Binding People}"><ListBox.ItemTemplate><DataTemplate><TextBlock/></DataTemplate></ListBox.ItemTemplate></ListBox></Window>', '0');
  assert.strictEqual(h.$('.bd-create'), null);
  assert.ok(h.$('.bd-items .bd-note').textContent.includes('already has an ItemTemplate'));
});

test('a bound ListBox shows placeholder items on the canvas', () => {
  const h = boot();
  h.doc('<Window><ListBox ItemsSource="{Binding People}"/></Window>');
  assert.strictEqual(h.$$('.t-ListBox .bound-item').length, 3);
});

test('Binding tab without a data class explains what to do', () => {
  const h = boot();
  h.doc('<Window><TextBlock Text="x"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  assert.ok(h.$('#props-body .empty-note').textContent.includes('x:DataType'));
});

test('number properties reject WPF style Auto and invalid spans', () => {
  const h = boot();
  h.doc('<Window><Grid RowDefinitions="*,*"><Button Content="a" Width="50"/></Grid></Window>');
  h.d.setSelection(['0.0']);
  const input = (name) => h.$('.pg-row[data-prop="' + name + '"] .pg-input');
  const type = (name, val) => { const i = input(name); i.value = val; i.dispatchEvent(new h.window.Event('change', { bubbles: true })); };
  const before = h.all('ops').length;
  // Auto clears the size instead of writing an invalid value
  type('Width', 'Auto');
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.0'], changes: { Width: null } });
  // spans must be whole numbers of at least 1
  const n = h.all('ops').length;
  type('Grid.RowSpan', '0');
  type('Grid.RowSpan', '1.5');
  type('Grid.Row', '-1');
  type('Height', 'tall');
  assert.strictEqual(h.all('ops').length, n, 'nothing was written');
  type('Grid.RowSpan', '2');
  eq(h.last('ops').ops[0].changes, { 'Grid.RowSpan': '2' });
  type('Width', 'NaN');
  eq(h.last('ops').ops[0].changes, { Width: 'NaN' });
  assert.ok(h.all('ops').length > before);
});

// ---------------------------------------------------------------- item template editor
const TODO_INFO = {
  className: 'TodoTask', source: 'DataTemplate x:DataType', props: ['Title', 'Description'],
  members: [
    { name: 'Title', type: 'string', kind: 'string', nullable: false, canWrite: false },
    { name: 'Description', type: 'string?', kind: 'string', nullable: true, canWrite: false },
    { name: 'IsCompleted', type: 'bool', kind: 'bool', nullable: false, canWrite: false },
  ],
  types: {},
};
const LIST_DOC = (inner) => `<Window xmlns:local="using:Demo"><ListBox ItemsSource="{Binding Tasks}"><ListBox.ItemTemplate><DataTemplate x:DataType="local:TodoTask">${inner}</DataTemplate></ListBox.ItemTemplate></ListBox></Window>`;

/** Opens the designer the way the template panel does: the DataTemplate subtree is the root. */
function templateDoc(h, inner, info = TODO_INFO) {
  const { parseAxaml, nodeAtPath, pathFromString } = require('../out/axaml/parser');
  const { toWebviewTree } = require('../out/axaml/model');
  const root = parseAxaml(LIST_DOC(inner)).root;
  const dt = nodeAtPath(root, pathFromString('0.0.0'));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info } }));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree: toWebviewTree(dt), errors: [], kind: 'DataTemplate', selectPath: null, template: { listLocal: 'ListBox', itemType: 'TodoTask' } } }));
  return toWebviewTree(dt);
}

test('template editor shows the DataTemplate as a list item with the item type', () => {
  const h = boot();
  templateDoc(h, '<StackPanel><TextBlock Text="{Binding Title}"/></StackPanel>');
  assert.ok(h.document.body.classList.contains('template-mode'));
  assert.ok(h.$('.tpl-frame'));
  assert.ok(h.$('.tpl-head').textContent.includes('ListBox item of TodoTask'));
  assert.ok(h.$('.tpl-frame .t-StackPanel'));
  assert.strictEqual(h.$('.titlebar'), null, 'no window chrome');
  // fields of the item type are listed
  assert.strictEqual(h.$('#fields-box').style.display, 'block');
  eq(h.$$('.field-item').map((r) => r.dataset.field), ['Title', 'Description', 'IsCompleted']);
  assert.ok(h.$('.scope-head.scope-item').textContent.includes('TodoTask'));
});

test('an empty template shows a hint and still accepts drops', () => {
  const h = boot();
  templateDoc(h, '');
  assert.ok(h.$('.tpl-empty'));
});

const OUTER_INFO = Object.assign({}, TODO_INFO, {
  methods: [{ name: 'Toggle' }],
  outer: {
    className: 'TodoList', path: '$parent[local:TodoList]',
    members: [{ name: 'Heading', type: 'string', kind: 'string', nullable: false, canWrite: true }],
    methods: [{ name: 'RemoveTask', paramType: 'TodoTask', paramName: 'task' }, { name: 'Refresh' }],
  },
});

test('inside an item the Data panel lists the item and the page around it', () => {
  const h = boot();
  templateDoc(h, '<StackPanel><Button Content="Delete"/></StackPanel>', OUTER_INFO);
  const heads = h.$$('.scope-head').map((e) => e.querySelector('.scope-name').textContent);
  eq(heads, ['TodoTask', 'TodoList']);
  eq(h.$$('.method-item.scope-page').map((r) => r.dataset.method), ['RemoveTask', 'Refresh']);
  eq(h.$$('.method-item.scope-item').map((r) => r.dataset.method), ['Toggle']);
  eq(h.$$('.scope-page[data-outer]').map((r) => r.dataset.outer), ['Heading']);
});

test('a page method runs from the selected button, with the item as its parameter', () => {
  const h = boot();
  templateDoc(h, '<StackPanel><Button Content="Delete"/></StackPanel>', OUTER_INFO);
  h.d.setSelection(['0.0.0.0.0']);
  h.$$('.method-item').find((r) => r.dataset.method === 'RemoveTask').click();
  eq(h.last('ops').ops, [{ type: 'setProps', paths: ['0.0.0.0.0'], changes: { Command: '{Binding $parent[local:TodoList].RemoveTask}', CommandParameter: '{Binding}' } }]);
  // a method with no parameter clears CommandParameter
  h.$$('.method-item').find((r) => r.dataset.method === 'Refresh').click();
  eq(h.last('ops').ops[0].changes, { Command: '{Binding $parent[local:TodoList].Refresh}', CommandParameter: null });
  // with a panel selected, a new button is added for the method
  h.d.setSelection(['0.0.0.0']);
  h.$$('.method-item').find((r) => r.dataset.method === 'RemoveTask').click();
  const op = h.last('ops').ops[0];
  eq([op.type, op.tag, op.attrs.Content, op.attrs.Command, op.attrs.CommandParameter], ['insert', 'Button', 'Remove Task', '{Binding $parent[local:TodoList].RemoveTask}', '{Binding}']);
});

test('a page property binds through the page, from inside the item', () => {
  const h = boot();
  templateDoc(h, '<StackPanel><TextBlock/></StackPanel>', OUTER_INFO);
  h.d.setSelection(['0.0.0.0.0']);
  h.$('.scope-page[data-outer="Heading"]').click();
  eq(h.last('ops').ops[0].changes, { Text: '{Binding $parent[local:TodoList].Heading}' });
});

test('double clicking a field adds the right control already bound, one way for read only members', () => {
  const h = boot();
  templateDoc(h, '<StackPanel/>');
  const dbl = (name) => h.$$('.field-item').find((r) => r.dataset.field === name).dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  dbl('Title');
  let m = h.last('ops');
  eq(m.ops[0].parent, '0.0.0.0');
  assert.strictEqual(m.ops[0].tag, 'TextBlock');
  eq(m.ops[0].attrs, { Text: '{Binding Title}' });
  assert.strictEqual(m.binds, undefined);
  assert.strictEqual(m.bind, 'Title');
  dbl('Description');
  eq(h.last('ops').ops[0].attrs, { Text: '{Binding Description}', IsVisible: '{Binding Description, Converter={x:Static StringConverters.IsNotNullOrEmpty}}' });
  dbl('IsCompleted');
  m = h.last('ops');
  assert.strictEqual(m.ops[0].tag, 'CheckBox');
  assert.strictEqual(m.ops[0].attrs.IsChecked, '{Binding IsCompleted, Mode=OneWay}');
  assert.strictEqual(m.ops[0].attrs.Content, null);
});

test('a writable bool member gets a two way CheckBox binding', () => {
  const h = boot();
  const info = JSON.parse(JSON.stringify(TODO_INFO));
  info.members[2].canWrite = true;
  templateDoc(h, '<StackPanel/>', info);
  h.$$('.field-item').find((r) => r.dataset.field === 'IsCompleted').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  assert.strictEqual(h.last('ops').ops[0].attrs.IsChecked, '{Binding IsCompleted}');
});

test('dragging a field from the palette onto the item inserts the bound control', () => {
  const h = boot();
  templateDoc(h, '<StackPanel/>');
  const sp = h.$('.t-StackPanel');
  h.document.elementsFromPoint = () => [sp, h.$('.tpl-client'), h.$('.tpl-frame')];
  const dt = { types: ['application/x-avalonia-field'], getData: (t) => (t === 'application/x-avalonia-field' ? 'Title' : ''), dropEffect: '' };
  const ev = new h.window.Event('drop', { bubbles: true, cancelable: true });
  Object.assign(ev, { dataTransfer: dt, clientX: 10, clientY: 10 });
  h.$('#canvas-wrap').dispatchEvent(ev);
  const m = h.last('ops');
  assert.strictEqual(m.ops[0].tag, 'TextBlock');
  assert.strictEqual(m.ops[0].attrs.Text, '{Binding Title}');
  eq(m.ops[0].parent, '0.0.0.0');
});

test('dropping plain controls auto-binds them to the next unused field of their kind', () => {
  const h = boot();
  templateDoc(h, '<StackPanel/>');
  const sp = h.$('.t-StackPanel');
  h.document.elementsFromPoint = () => [sp, h.$('.tpl-client'), h.$('.tpl-frame')];
  const drop = (tag) => {
    const dt = { types: ['application/x-avalonia-tool'], getData: (t) => (t === 'application/x-avalonia-tool' ? tag : ''), dropEffect: '' };
    const ev = new h.window.Event('drop', { bubbles: true, cancelable: true });
    Object.assign(ev, { dataTransfer: dt, clientX: 10, clientY: 10 });
    h.$('#canvas-wrap').dispatchEvent(ev);
    return h.last('ops');
  };
  let m = drop('TextBlock');
  assert.strictEqual(m.ops[0].attrs.Text, '{Binding Title}');
  assert.strictEqual(m.bind, 'Title');
  // the tree does not change in this test, so mark Title as used by rebuilding the document
  templateDoc(h, '<StackPanel><TextBlock Text="{Binding Title}"/></StackPanel>');
  h.document.elementsFromPoint = () => [h.$('.t-StackPanel'), h.$('.tpl-client'), h.$('.tpl-frame')];
  m = drop('TextBlock');
  assert.strictEqual(m.ops[0].attrs.Text, '{Binding Description}');
  m = drop('CheckBox');
  assert.strictEqual(m.ops[0].attrs.IsChecked, '{Binding IsCompleted, Mode=OneWay}');
  // TextBox is two way by default, so read only members get an explicit one way mode
  m = drop('TextBox');
  assert.strictEqual(m.ops[0].attrs.Text, '{Binding Description, Mode=OneWay}');
  // a control with no matching field is left alone
  m = drop('Slider');
  assert.strictEqual(m.ops[0].attrs.Value, undefined);
  // switching auto-bind off
  h.$('#chk-autobind').checked = false;
  m = drop('TextBlock');
  assert.strictEqual(m.ops[0].attrs.Text, undefined);
});

test('Add all fields creates a StackPanel with every field in an empty template, or adds into the selected panel', () => {
  const h = boot();
  templateDoc(h, '');
  h.$('#fields-all').click();
  let m = h.last('ops');
  assert.strictEqual(m.ops.length, 1);
  assert.strictEqual(m.ops[0].tag, 'StackPanel');
  eq(m.ops[0].parent, '0.0.0');
  assert.ok(m.ops[0].snippet.includes('Text="{Binding Title}"'));
  assert.ok(m.ops[0].snippet.includes('IsChecked="{Binding IsCompleted, Mode=OneWay}"'));
  assert.ok(m.ops[0].snippet.includes('StringConverters.IsNotNullOrEmpty'));
  assert.ok(!/="null"|Content=/.test(m.ops[0].snippet), 'cleared attributes are not written');
  eq(m.binds, ['Title', 'Description', 'IsCompleted']);
  // the generated snippet is well formed AXAML
  const { parseAxaml } = require('../out/axaml/parser');
  assert.deepStrictEqual(parseAxaml(m.ops[0].snippet).errors, []);
  // non empty: one insert per field into the panel
  templateDoc(h, '<StackPanel/>');
  h.$('#fields-all').click();
  m = h.last('ops');
  assert.strictEqual(m.ops.length, 3);
  eq(m.ops.map((o) => o.parent), ['0.0.0.0', '0.0.0.0', '0.0.0.0']);
});

test('the item width box resizes the template preview', () => {
  const h = boot();
  templateDoc(h, '<StackPanel/>');
  assert.strictEqual(h.$('.tpl-frame').style.width, '360px');
  const w = h.$('#tpl-width');
  w.value = '500';
  w.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.strictEqual(h.$('.tpl-frame').style.width, '500px');
});

test('Binding tab and quick pickers inside a template use the item type members', () => {
  const h = boot();
  templateDoc(h, '<StackPanel><TextBlock Text="x"/></StackPanel>');
  h.d.setSelection(['0.0.0.0.0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  eq([...h.$$('.bd-row[data-prop="Text"] optgroup')[1].querySelectorAll('option')].map((o) => o.value), ['Title', 'Description']);
  eq([...h.$$('.bd-row[data-prop="Text"] optgroup')[0].querySelectorAll('option')].map((o) => o.value), ['.']);
  assert.ok(h.$('.bd-source').textContent.includes('TodoTask'));
  // a one way mode is added for a two way property when the member is read only
  templateDoc(h, '<StackPanel><TextBox Text="x"/></StackPanel>');
  h.d.setSelection(['0.0.0.0.0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  const sel = h.$('.bd-row[data-prop="Text"] .bd-path');
  sel.value = 'Title';
  sel.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.strictEqual(h.last('ops').ops[0].changes.Text, '{Binding Title, Mode=OneWay}');
});

test('list controls offer to edit or create their item template in a new window', () => {
  const h = boot();
  // existing template
  h.doc('<Window><ListBox ItemsSource="{Binding People}"><ListBox.ItemTemplate><DataTemplate><TextBlock/></DataTemplate></ListBox.ItemTemplate></ListBox></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: BIND_INFO } }));
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  h.$('.bd-edit').click();
  eq(h.last('openTemplate'), { type: 'openTemplate', path: '0' });
  h.$('.t-ListBox').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Edit Item Template...').click();
  assert.strictEqual(h.all('openTemplate').length, 2);
  // no template yet: create and edit
  h.doc('<Window><ListBox ItemsSource="{Binding People}"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  h.$('.bd-create-edit').click();
  eq(h.last('createItemTemplate'), { type: 'createItemTemplate', path: '0', itemType: 'Person', prop: 'Name', edit: true });
  h.$('.t-ListBox').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Create Item Template...').click();
  assert.strictEqual(h.last('createItemTemplate').edit, true);
});

test('bound text previews as the field name with its format text, not as raw markup', () => {
  const h = boot();
  templateDoc(h, '<StackPanel><TextBlock Text="{Binding Title}"/><TextBlock Text="{Binding .}"/><TextBlock Text="{Binding Title, StringFormat=Task: {0}}"/><TextBlock Text="{Binding Description, StringFormat={}{0:N2} pts}"/><TextBlock Text="{DynamicResource Foo}"/></StackPanel>');
  eq(h.$$('.tpl-client .tb').map((e) => e.textContent), ['Title', 'Item', 'Task: Title', 'Description pts', '{DynamicResource Foo}']);
});

test('a template of plain strings can bind to the item itself and format it', () => {
  const h = boot();
  const info = { className: 'String', source: 'DataTemplate x:DataType', props: [], members: [], types: {} };
  templateDoc(h, '<StackPanel><TextBlock Text="x"/></StackPanel>', info);
  h.d.setSelection(['0.0.0.0.0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  assert.ok(!h.$('.empty-note'), 'the Binding tab is usable without members');
  const sel = h.$('.bd-row[data-prop="Text"] .bd-path');
  assert.ok([...sel.querySelectorAll('option')].some((o) => o.value === '.'));
  sel.value = '.';
  sel.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  const m = h.last('ops');
  assert.strictEqual(m.ops[0].changes.Text, '{Binding .}');
  assert.strictEqual(m.bind, undefined, 'the item itself needs no code-behind change');
  // now bound: the format box offers presets and writes StringFormat
  templateDoc(h, '<StackPanel><TextBlock Text="{Binding .}"/></StackPanel>', info);
  h.d.setSelection(['0.0.0.0.0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  const fmt = h.$('.bd-row[data-prop="Text"] .bd-fmt');
  assert.ok(fmt.getAttribute('list'));
  assert.ok(h.$$('.bd-row[data-prop="Text"] datalist option').length > 5);
  fmt.value = '{0:C}';
  fmt.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.strictEqual(h.last('ops').ops[0].changes.Text, '{Binding ., StringFormat={}{0:C}}');
});

test('format presets follow the member type', () => {
  const h = boot();
  const info = JSON.parse(JSON.stringify(TODO_INFO));
  info.members.push({ name: 'Due', type: 'DateTime?', kind: 'other', nullable: true, canWrite: true });
  templateDoc(h, '<StackPanel><TextBlock Text="{Binding Due}"/></StackPanel>', info);
  h.d.setSelection(['0.0.0.0.0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  const vals = h.$$('.bd-row[data-prop="Text"] datalist option').map((o) => o.value);
  assert.ok(vals.includes('{0:yyyy-MM-dd}'));
  assert.ok(!vals.includes('{0:C}'));
});

test('a stale template shows an update bar that asks the host to retype it', () => {
  const h = boot();
  const { parseAxaml, nodeAtPath, pathFromString } = require('../out/axaml/parser');
  const { toWebviewTree } = require('../out/axaml/model');
  const dt = nodeAtPath(parseAxaml(LIST_DOC('<StackPanel/>')).root, pathFromString('0.0.0'));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree: toWebviewTree(dt), errors: [], kind: 'DataTemplate', selectPath: null, template: { listLocal: 'ListBox', itemType: 'String', stale: { expected: 'TodoTask', current: 'String' } } } }));
  assert.ok(h.$('.tpl-stale').textContent.includes('TodoTask'));
  h.$('.tpl-retype').click();
  eq(h.last('retypeTemplate'), { type: 'retypeTemplate' });
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree: toWebviewTree(dt), errors: [], kind: 'DataTemplate', selectPath: null, template: { listLocal: 'ListBox', itemType: 'TodoTask', stale: null } } }));
  assert.strictEqual(h.$('.tpl-stale'), null);
});

// ---------------------------------------------------------------- page bar
test('the page bar lists the project pages, highlights the current one and switches on click', () => {
  const h = boot();
  assert.ok(h.$('#pagebar').classList.contains('hidden'), 'hidden until the host sends pages');
  h.doc('<Window><Grid/></Window>');
  const items = [
    { file: 'C:/p/MainWindow.axaml', name: 'MainWindow', kind: 'Window', rel: 'MainWindow.axaml' },
    { file: 'C:/p/Views/SettingsPage.axaml', name: 'SettingsPage', kind: 'UserControl', rel: 'Views/SettingsPage.axaml' },
  ];
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'pages', current: 'C:/p/MainWindow.axaml', items } }));
  assert.ok(!h.$('#pagebar').classList.contains('hidden'));
  eq(h.$$('.page-tab').map((t) => t.textContent), ['WMainWindow', 'UCSettingsPage']);
  eq(h.$$('.page-tab.current').map((t) => t.dataset.file), ['C:/p/MainWindow.axaml']);
  // clicking the current page does nothing, another page asks the host to open it
  h.$$('.page-tab')[0].click();
  assert.strictEqual(h.all('openPage').length, 0);
  h.$$('.page-tab')[1].click();
  eq(h.last('openPage'), { type: 'openPage', file: 'C:/p/Views/SettingsPage.axaml' });
  // the + menu
  const pick = (kind) => { h.$('#page-add').click(); const c = h.$('.page-gallery .pg-card[data-kind="' + kind + '"]'); assert.ok(c, kind); c.click(); assert.strictEqual(h.$('.page-gallery'), null, 'the gallery closes'); };
  h.$('#page-add').click();
  eq(h.$$('.page-gallery .pg-card-name').map((e) => e.textContent), ['Window', 'Page', 'Tabbed Page', 'Carousel Page', 'Drawer Page', 'UserControl', 'Dialog', 'Component (WIP)', 'Form from a class', 'Duplicate this page']);
  assert.ok(h.$$('.page-gallery .pg-card .wf').length === 10, 'every card has its wireframe');
  h.$('.page-gallery .rd-close').click();
  pick('Dialog'); eq(h.last('newPage'), { type: 'newPage', kind: 'Dialog' });
  pick('DrawerPage'); eq(h.last('newPage'), { type: 'newPage', kind: 'DrawerPage' });
  pick('Page'); eq(h.last('newPage'), { type: 'newPage', kind: 'Page' });
  pick('Window'); eq(h.last('newPage'), { type: 'newPage', kind: 'Window' });
  pick('Duplicate'); eq(h.last('duplicatePage'), { type: 'duplicatePage' });
  // a new page appearing updates the bar
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'pages', current: 'C:/p/MainWindow.axaml', items: items.concat([{ file: 'C:/p/NewDialog.axaml', name: 'NewDialog', kind: 'Window', rel: 'NewDialog.axaml' }]) } }));
  assert.strictEqual(h.$$('.page-tab').length, 3);
});

test('the item template editor has no page bar', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'pages', current: 'x', items: [] } }));
  templateDoc(h, '<StackPanel/>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'pages', current: 'x', items: [{ file: 'x', name: 'x', kind: 'Window', rel: 'x' }] } }));
  assert.ok(h.$('#pagebar').classList.contains('hidden'));
});

// ---------------------------------------------------------------- resource dropdown
const RES = [
  { key: 'BrandBrush', kind: 'brush', value: '#FF3366', source: 'App.axaml' },
  { key: 'CardRadius', kind: 'corner', value: '8', source: 'Styles/Theme.axaml' },
  { key: 'SystemAccentColor', kind: 'color', value: '', source: 'Fluent theme' },
  { key: 'ControlCornerRadius', kind: 'corner', value: '', source: 'Fluent theme' },
];

test('color properties get a color menu grouped by project, Fluent theme and named colors; corners a Resource dropdown', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.doc('<Window><Border Background="{DynamicResource BrandBrush}" CornerRadius="4"/></Window>');
  h.mouse(h.$('.t-Border'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const bg = h.$('.pg-row[data-prop="Background"] .cm-trigger');
  assert.ok(bg, 'Background has a color menu button');
  assert.strictEqual(h.$('.pg-row[data-prop="Background"] .pg-res'), null, 'not the old dropdown');
  assert.strictEqual(bg.querySelector('.cm-trigger-label').textContent, 'BrandBrush', 'the button shows the resource in use');
  bg.click();
  const heads = h.$$('.cm-pop .cm-head').map((e) => e.textContent.trim().replace(/\s+\d+$/, ''));
  eq(heads.filter(Boolean), ['Your resources', 'Fluent theme', 'Named colors']);
  eq(h.$$('.cm-pop .cm-res').map((b) => b.querySelector('.cm-label').textContent), ['BrandBrush', 'SystemAccentColor']);
  assert.ok(h.$('.cm-pop .cm-res.on').textContent.includes('BrandBrush'), 'the current resource is marked');
  assert.ok(h.$$('.cm-pop .cm-named').length > 100, 'the named colors');
  h.d.closeColorMenu();
  // a corner property only lists corner resources
  const cr = h.$('.pg-row[data-prop="CornerRadius"] .pg-res');
  assert.ok(cr);
  eq([...cr.querySelectorAll('option')].map((o) => o.value), ['', 'CardRadius', 'ControlCornerRadius']);
  // a plain text property has no dropdown
  assert.strictEqual(h.$('.pg-row[data-prop="Margin"] .pg-res'), null);
});

test('choosing a resource writes {DynamicResource Key} and shows it as the current value', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.doc('<Window><Border Background="#FF0000"/></Window>');
  h.mouse(h.$('.t-Border'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const btn = h.$('.pg-row[data-prop="Background"] .cm-trigger');
  assert.strictEqual(btn.querySelector('.cm-trigger-label').textContent, 'Colors', 'no resource in use');
  btn.click();
  h.$$('.cm-pop .cm-res').find((b) => b.dataset.value.includes('SystemAccentColor')).click();
  const m = h.last('ops');
  assert.strictEqual(m.ops[0].changes.Background, '{DynamicResource SystemAccentColor}');
  assert.strictEqual(h.$('.cm-pop'), null, 'the menu closes after a pick');
  // a referenced key that no longer exists is still shown, marked as not found
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [] } }));
  h.doc('<Window><Border Background="{DynamicResource Gone}"/></Window>');
  h.mouse(h.$('.t-Border'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const gone = h.$('.pg-row[data-prop="Background"] .cm-trigger');
  assert.ok(gone.textContent.includes('Gone (not found)'));
});

// ---------------------------------------------------------------- new property form
// Properties are created in the Code-behind panel; the Binding tab only binds.
const openNewPropertyForm = (h) => {
  h.$('#rail .rail-btn[data-side="code"]').click();
  h.$('#code-list .side-action.create').click();
  clickMenu(h, 'New property');
};
test('the Code-behind panel offers a new property form for code-behind views and sends the name and type', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: Object.assign({}, BIND_INFO, { source: 'code-behind' }) } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  openNewPropertyForm(h);
  assert.strictEqual(h.$('.code-newprop .bd-newprop-form').style.display, 'flex', 'the form opens');
  h.$('.code-newprop .bd-newprop-form input[placeholder^="Name"]').value = 'Title';
  h.$('.code-newprop .bd-newprop-form select').value = 'string';
  h.$$('.code-newprop .bd-newprop-form button').find((b) => b.textContent === 'Add property').click();
  eq(h.last('addProperty'), { type: 'addProperty', name: 'Title', valueType: 'string' });
  assert.strictEqual(h.$('.code-newprop .bd-newprop-form').style.display, 'none', 'the form closes after adding');
  // a collection type goes through the other-type field
  openNewPropertyForm(h);
  h.$('.code-newprop .bd-newprop-form input[placeholder^="Name"]').value = 'NavItems';
  assert.ok(h.$('.code-newprop .bd-othertype').hidden, 'the type box is hidden until Other is chosen');
  const sel = h.$('.code-newprop .bd-newprop-form select');
  sel.value = '__other';
  sel.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.ok(!h.$('.code-newprop .bd-othertype').hidden, 'Other... shows the separate box');
  h.$('.code-newprop .bd-othertype').value = 'ObservableCollection<NavItem>';
  h.$$('.code-newprop .bd-newprop-form button').find((b) => b.textContent === 'Add property').click();
  eq(h.last('addProperty'), { type: 'addProperty', name: 'NavItems', valueType: 'ObservableCollection<NavItem>' });
});

test('an invalid property name is rejected in the panel and nothing is sent', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: Object.assign({}, BIND_INFO, { source: 'code-behind' }) } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  openNewPropertyForm(h);
  h.$('.code-newprop .bd-newprop-form input[placeholder^="Name"]').value = '2 Titles';
  h.$$('.code-newprop .bd-newprop-form button').find((b) => b.textContent === 'Add property').click();
  assert.strictEqual(h.all('addProperty').length, 0);
  assert.ok(/letters, digits|valid C# name/.test(h.$('.code-newprop .bd-note').textContent));
});

test('the Binding tab never shows the new property form, also for item templates', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: Object.assign({}, BIND_INFO, { source: 'code-behind' }) } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  assert.strictEqual(h.$$('#props-body .bd-newprop').length, 0);
  templateDoc(h, '<StackPanel><TextBlock Text="x"/></StackPanel>');
  h.d.setSelection(['0.0.0.0.0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  assert.strictEqual(h.$$('.bd-newprop').length, 0);
});

test('a code-behind class with no properties yet points to the Code-behind panel from the Binding tab', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'MainWindow', source: 'code-behind', props: [], members: [], types: {} } } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  assert.strictEqual(h.$$('#props-body .bd-newprop').length, 0);
  assert.ok(h.$('.empty-note').textContent.includes('Code-behind panel'));
  openNewPropertyForm(h);
  h.$('.code-newprop .bd-newprop-form input[placeholder^="Name"]').value = 'Heading';
  h.$$('.code-newprop .bd-newprop-form button').find((b) => b.textContent === 'Add property').click();
  eq(h.last('addProperty'), { type: 'addProperty', name: 'Heading', valueType: 'string' });
});

test('the new property form is not shown for a view bound to x:DataType with no members', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'Vm', source: 'x:DataType', props: [], members: [], types: {} } } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  assert.strictEqual(h.$$('.bd-newprop').length, 0);
});

// ---------------------------------------------------------------- the + in the Properties header
test('the Properties + menu adds a property, an event handler or focuses the toolbox for a code-behind view', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'MainWindow', source: 'code-behind', props: [], members: [], types: {} } } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  h.d.setSelection(['0']);
  h.$('#props-add').click();
  eq(h.$$('#ctxmenu .ctx-item').map((e) => e.firstChild.textContent), ['New property', 'New event handler', 'Add control']);
  // New property opens the Binding tab with the form already open
  h.$$('#ctxmenu .ctx-item')[0].click();
  assert.strictEqual(h.d.S.tab, 'bindings');
  assert.strictEqual(h.$('.bd-newprop-form').style.display, 'flex');
  // New event handler opens the Events tab
  h.$('#props-add').click();
  h.$$('#ctxmenu .ctx-item')[1].click();
  assert.strictEqual(h.d.S.tab, 'events');
  // Add control puts the cursor in the toolbox search
  h.$('#props-add').click();
  h.$$('#ctxmenu .ctx-item')[2].click();
  assert.strictEqual(h.document.activeElement, h.$('#tb-search'));
});

test('the + menu disables New property when the data class is not the view or its code-behind', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: BIND_INFO } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  h.$('#props-add').click();
  const np = h.$$('#ctxmenu .ctx-item')[0];
  assert.ok(np.className.includes('disabled'));
  assert.ok(np.textContent.includes('needs a data class you can edit here'));
});

test('the + menu in an item template offers adding all fields', () => {
  const h = boot();
  templateDoc(h, '<StackPanel/>');
  h.$('#props-add').click();
  eq(h.$$('#ctxmenu .ctx-item').map((e) => e.firstChild.textContent), ['Add all fields to this item', 'Add one field', 'Add control']);
  h.$$('#ctxmenu .ctx-item')[0].click();
  assert.ok(h.last('ops').ops.length >= 1, 'Add all fields sends the inserts');
});

test('New property is enabled when x:DataType names the view\'s own class', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'MainWindow', source: 'x:DataType', ownClass: true, props: [], members: [], types: {} } } }));
  h.doc('<Window><TextBlock Text="x"/></Window>');
  h.d.setSelection(['0']);
  h.$('#props-add').click();
  assert.ok(!h.$$('#ctxmenu .ctx-item')[0].className.includes('disabled'));
  h.$$('#ctxmenu .ctx-item')[0].click();
  assert.strictEqual(h.d.S.tab, 'bindings');
  assert.ok(h.$$('.bd-newprop button').length >= 1);
});

test('middle button drags the canvas and never selects or moves a control', () => {
  const h = boot();
  h.doc(DOC);
  const wrap = h.$('#canvas-wrap');
  h.mouse(h.$('.t-Button'), 'mousedown', { button: 1, clientX: 100, clientY: 100 });
  assert.ok(wrap.classList.contains('panning'));
  h.mouse(h.window, 'mousemove', { clientX: 140, clientY: 130 });
  h.mouse(h.window, 'mouseup', { button: 1, clientX: 140, clientY: 130 });
  assert.ok(!wrap.classList.contains('panning'));
  eq(h.d.S.selection, []);
});

test('the left rail switches between Toolbox, Code and Resources', () => {
  const h = boot();
  h.doc(DOC);
  const panelHidden = (id) => h.$(id).hidden;
  assert.strictEqual(panelHidden('#toolbox'), false);
  assert.strictEqual(panelHidden('#side-code'), true);
  h.$('#rail .rail-btn[data-side="code"]').click();
  assert.strictEqual(panelHidden('#toolbox'), true);
  assert.strictEqual(panelHidden('#side-code'), false);
  assert.strictEqual(h.$('#rail .rail-btn[data-side="code"]').getAttribute('aria-pressed'), 'true');
  h.$('#rail .rail-btn[data-side="resources"]').click();
  assert.strictEqual(panelHidden('#side-code'), true);
  assert.strictEqual(panelHidden('#side-res'), false);
});

test('the View menu holds the canvas options and closes on outside click', () => {
  const h = boot();
  h.doc(DOC);
  assert.strictEqual(h.$('#view-pop').hidden, true);
  h.$('#btn-view').click();
  assert.strictEqual(h.$('#view-pop').hidden, false);
  assert.ok(h.$('#view-pop #chk-gridlines'));
  h.window.document.body.click();
  assert.strictEqual(h.$('#view-pop').hidden, true);
});

test('the Resources panel lists project resources grouped by file', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.$('#rail .rail-btn[data-side="resources"]').click();
  const text = h.$('#res-list').textContent;
  assert.ok(text.includes('BrandBrush') && text.includes('#FF3366'));
  assert.ok(text.includes('Fluent theme'));
  assert.strictEqual(h.$$('#res-list .swatch').length, RES.length);
});

test('the Code panel lists bindable members and the wired event handlers, with Go to', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: BIND_INFO } }));
  h.$('#rail .rail-btn[data-side="code"]').click();
  const text = h.$('#code-list').textContent;
  assert.ok(text.includes('Title'));
  assert.ok(text.includes('go_Click'));
  h.$('#code-list .side-go').click();
  eq(h.d.S.selection, ['0.0']);
});

test('an accent color from the host sets the designer accent and a readable ink', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'accent', color: '#a94dc1' } }));
  const root = h.document.documentElement;
  assert.strictEqual(root.style.getPropertyValue('--ui-accent').trim(), '#a94dc1');
  assert.strictEqual(root.style.getPropertyValue('--ui-accent-ink').trim(), '#ffffff');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'accent', color: undefined } }));
  assert.strictEqual(root.style.getPropertyValue('--ui-accent').trim(), '');
});

test('choosing No resource clears a property that used a resource', () => {
  const h = boot();
  h.doc('<Window><Border Background="{DynamicResource SystemAccentColor}"/></Window>');
  h.mouse(h.$('.t-Border'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const btn = h.$('.pg-row[data-prop="Background"] .cm-trigger');
  btn.click();
  const clear = h.$('.cm-pop .cm-clear');
  assert.ok(clear.textContent.includes('No resource'));
  clear.click();
  const m = h.last('ops');
  assert.strictEqual(m.ops[0].changes.Background, null); // null removes the attribute
});

test('the Code panel has a blue Create button whose menu opens the property form or wires a handler', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: BIND_INFO } }));
  h.$('#rail .rail-btn[data-side="code"]').click();
  const create = h.$('#code-list .side-action.create');
  assert.strictEqual(create.textContent, 'Create');
  assert.strictEqual(h.$('#code-list .bd-newprop-form'), null, 'read-only class: no form');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { ...BIND_INFO, source: 'code-behind' } } }));
  h.$('#code-list .side-action.create').click();
  assert.ok(h.$('#ctxmenu').classList.contains('show'), 'the Create menu stays open');
  const items = () => h.$$('#ctxmenu .ctx-item');
  Array.from(items()).find((e) => e.firstChild.textContent === 'New property').click();
  assert.strictEqual(h.$('#code-list .bd-newprop-form').style.display, 'flex');
  assert.strictEqual(h.$('.ptab.active').dataset.tab, 'props', 'the right panel stays where it is');
  h.$('#code-list .side-action.create').click();
  h.d.setSelection(['0.0']);
  Array.from(items()).find((e) => e.firstChild.textContent === 'New event handler').click();
  assert.strictEqual(h.$('.ptab.active').dataset.tab, 'events');
});

test('the Create menu\'s New command opens a name form that sends addCommand', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { ...BIND_INFO, source: 'code-behind' } } }));
  h.$('#rail .rail-btn[data-side="code"]').click();
  h.$('#code-list .side-action.create').click();
  Array.from(h.$$('#ctxmenu .ctx-item')).find((e) => e.firstChild.textContent === 'New command').click();
  assert.strictEqual(h.$('#code-list .code-newcmd').style.display, 'flex');
  h.$('#code-list .code-newcmd input').value = 'Save';
  Array.from(h.$$('#code-list .code-newcmd button')).find((b) => b.textContent === 'Add command').click();
  eq(h.last('addCommand'), { type: 'addCommand', name: 'Save' });
});

test('the Code panel renames the own members of the view and removes unused ones', () => {
  const h = boot();
  h.doc(DOC);
  const own = { ...BIND_INFO, source: 'code-behind', ownClass: true, unused: ['Legacy'] };
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: own } }));
  h.$('#rail .rail-btn[data-side="code"]').click();
  const titleRow = Array.from(h.$$('#code-list .side-row')).find((r) => r.querySelector('.side-name').textContent === 'Title');
  titleRow.querySelector('.side-rename').click();
  assert.strictEqual(titleRow.querySelector('.side-renamer').hidden, false);
  const input = titleRow.querySelector('.side-renamer input');
  input.value = 'Heading';
  Array.from(titleRow.querySelectorAll('.side-renamer button')).find((b) => b.textContent === 'Rename').click();
  eq(h.last('renameMember'), { type: 'renameMember', from: 'Title', to: 'Heading' });
  const legacy = Array.from(h.$$('#code-list .side-row')).find((r) => r.querySelector('.side-name').textContent === 'Legacy');
  assert.ok(legacy, 'the unused member is listed');
  legacy.querySelector('.side-remove').click();
  eq(h.last('removeMember'), { type: 'removeMember', name: 'Legacy' });
});

test('the Create menu offers styled and attached properties, which send their own messages', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { ...BIND_INFO, source: 'code-behind', ownClass: true } } }));
  h.$('#rail .rail-btn[data-side="code"]').click();
  h.$('#code-list .side-action.create').click();
  Array.from(h.$$('#ctxmenu .ctx-item')).find((e) => e.firstChild.textContent === 'New styled property').click();
  assert.strictEqual(h.$('#code-list .code-avp-styled').style.display, 'flex');
  h.$('#code-list .code-avp-styled input').value = 'Padding';
  Array.from(h.$$('#code-list .code-avp-styled button')).find((b) => b.textContent === 'Add styled property').click();
  eq(h.last('addStyledProperty'), { type: 'addStyledProperty', name: 'Padding', valueType: 'string', twoWay: true });
  h.$('#code-list .side-action.create').click();
  Array.from(h.$$('#ctxmenu .ctx-item')).find((e) => e.firstChild.textContent === 'New attached property').click();
  h.$('#code-list .code-avp-attached input').value = 'Row';
  h.$('#code-list .code-avp-attached select').value = 'int';
  Array.from(h.$$('#code-list .code-avp-attached button')).find((b) => b.textContent === 'Add attached property').click();
  eq(h.last('addAttachedProperty'), { type: 'addAttachedProperty', name: 'Row', valueType: 'int' });
});

test('the Properties tab has a State style form that posts the selected control path', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save"/></Window>');
  h.d.setSelection(['0']);
  const form = h.$('#props-body .state-form');
  assert.ok(form, 'the state style form is shown for one selected control');
  const sels = form.querySelectorAll('select');
  sels[0].value = 'hover';
  sels[1].value = 'Background';
  form.querySelector('input').value = 'Transparent';
  Array.from(form.querySelectorAll('button')).find((b) => b.textContent === 'Apply').click();
  eq(h.last('setStateStyle'), { type: 'setStateStyle', path: '0', state: 'hover', property: 'Background', value: 'Transparent' });
});

test('the Resources panel + Resource opens the new resource dialog, which writes a corner radius, and sends style classes to their own step', () => {
  const h = boot();
  h.doc(DOC);
  h.$('#rail .rail-btn[data-side="resources"]').click();
  const add = Array.from(h.$$('#side-res button')).find((b) => b.textContent === '+ Resource');
  assert.ok(add, 'the + Resource button is in the Resources panel');
  add.click();
  const dlg = h.$('.res-dialog');
  assert.ok(dlg, 'the dialog opens');
  const kinds = h.$$('.res-dialog .rd-kind').map((b) => b.dataset.kind);
  assert.ok(!kinds.includes('brush') && !kinds.includes('color'), 'no single color kinds: ' + kinds.join());
  assert.strictEqual(h.$('.res-dialog .rd-kind[data-kind="brushes"] .rd-kind-name').textContent, 'Brushes');
  assert.strictEqual(h.$('.res-dialog .rd-kind[data-kind="colours"] .rd-kind-name').textContent, 'Colors');
  assert.ok(h.$('.res-dialog .rd-kind[data-kind="corner"]').classList.contains('on'), 'corner radius is the first form');
  const value = dlg.querySelector('.rd-value');
  value.value = '8';
  value.dispatchEvent(new h.window.Event('input'));
  const name = dlg.querySelector('.rd-name');
  name.value = 'CardRadius';
  name.dispatchEvent(new h.window.Event('input'));
  dlg.querySelector('.rd-create').click();
  eq(h.last('addResource'), { type: 'addResource', kind: 'corner', name: 'CardRadius', value: '8', scope: 'app' });
  assert.ok(!h.$('.res-dialog'), 'the dialog closes');
  // a style class starts by picking the control, in its own step
  add.click();
  h.$('.res-dialog .rd-kind[data-kind="styleClass"]').click();
  assert.ok(!h.$('.res-dialog:not(.new-class-dialog)'), 'the resource dialog gives way');
  assert.ok(h.$('.new-class-dialog'), 'the new styled class step opens');
});

test('a property value becomes a resource from its row, and the control is pointed at it', () => {
  const h = boot();
  h.doc('<Window><Border BorderBrush="#3B5BDB" Padding="16,8"/></Window>');
  h.d.setSelection(['0']);
  h.$('.pg-row[data-prop="BorderBrush"] .pg-mkres').click();
  // a colour opens the Brushes dialog, with the value already on the list
  const dlg = h.$('.bulk-dialog');
  assert.ok(dlg, 'the colors dialog opens');
  eq(h.$$('.bk-row .bk-name').map((e) => e.textContent), ['BlueBrush']);
  assert.ok(dlg.querySelector('.bk-apply').textContent.includes('Border.BorderBrush'));
  assert.ok(dlg.querySelector('.bk-apply input').checked);
  dlg.querySelector('.bk-create').click();
  eq(h.last('addResources'), { type: 'addResources', kind: 'brush', items: [{ name: 'BlueBrush', value: '#3B5BDB' }] });
  eq(h.last('ops').ops[0].changes, { BorderBrush: '{DynamicResource BlueBrush}' });
  assert.strictEqual(h.$('.bulk-dialog'), null);
  // a thickness makes a thickness resource
  h.$('.pg-row[data-prop="Padding"] .pg-mkres').click();
  const d2 = h.$('.res-dialog');
  assert.ok(d2.querySelector('.rd-kind[data-kind="thickness"]').classList.contains('on'));
  assert.ok(d2.querySelector('.rd-code').textContent.includes('<Thickness x:Key="Spacing16x8">16,8</Thickness>'));
});

test('resource references are previewed with the color they stand for', () => {
  const h = boot();
  h.doc('<Window><StackPanel><Border BorderBrush="{DynamicResource SystemAccentColor}" BorderThickness="2" CornerRadius="{StaticResource CardRadius}"/><Border Background="{DynamicResource AccentBrush}"/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'AccentBrush', kind: 'brush', value: '{DynamicResource BrandColor}', source: 'App.axaml' },
    { key: 'BrandColor', kind: 'color', value: '#FF3B5BDB', source: 'App.axaml' },
    { key: 'CardRadius', kind: 'corner', value: '12', source: 'App.axaml' },
    { key: 'SystemAccentColor', kind: 'color', value: '#0078D7', source: 'Fluent theme' },
  ] } }));
  const a = h.$('.ctl[data-path="0.0"]');
  assert.ok(/rgb\(0, 120, 215\)|#0078d7/i.test(a.style.borderColor), 'the Fluent accent is drawn: ' + a.style.borderColor);
  assert.strictEqual(a.style.borderRadius, '12px 12px 12px 12px');
  const b = h.$('.ctl[data-path="0.1"]');
  assert.ok(/rgb\(59, 91, 219\)|#3b5bdb/i.test(b.style.background), 'a brush that points at a color, with alpha first: ' + b.style.background);
  // the Resources panel reads #AARRGGBB the Avalonia way
  h.$('#rail .rail-btn[data-side="resources"]').click();
  const row = Array.from(h.$$('#res-list .side-row')).find((r) => r.textContent.includes('BrandColor'));
  assert.ok(/rgb\(59, 91, 219\)/.test(row.querySelector('.swatch').style.background), row.querySelector('.swatch').style.background);
});

/** Opens the styled class editor from the Properties panel, for the first class card. */
function pickState(h, st) {
  const b = h.$('.class-dialog .class-state[data-state="' + st + '"]') || h.$('.class-dialog .class-state-add[data-state="' + st + '"]');
  assert.ok(b, 'a state ' + st);
  b.click();
}
function openClassEditor(h) {
  h.$('#props-body .class-card .class-edit').click();
  const dlg = h.$('.class-dialog');
  assert.ok(dlg, 'the styled class editor opens');
  return dlg;
}

test('the Properties panel shows each class as a card, and Edit in studio opens the editor', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary ghost"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2D6CDF' }, { property: 'CornerRadius', value: '8' }] },
    { key: 'Button.primary:pointerover', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#4a8cff' }] },
  ] } }));
  h.d.setSelection(['0']);
  const cards = h.$$('#props-body .class-card');
  eq(cards.map((c) => c.dataset.cls), ['primary', 'ghost']);
  assert.ok(cards[0].textContent.includes('2 properties, hover'));
  assert.ok(cards[1].textContent.includes('Not styled yet'));
  assert.strictEqual(h.$('#props-body .class-state'), null, 'the editor is not inline any more');
  cards[1].querySelector('.class-edit').click();
  const dlg = h.$('.class-dialog');
  assert.ok(dlg.querySelector('.cs-title').textContent === 'Button.ghost');
  // Escape closes it
  dlg.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(h.$('.class-dialog'), null);
});

test('values set on the control move into its class from the styled class editor', () => {
  const h = boot();
  h.doc('<Window><Button Content="Add" Classes="primary" Background="#6C8CFF" CornerRadius="10"/></Window>');
  h.d.setSelection(['0']);
  const own = openClassEditor(h).querySelector('.class-locals');
  assert.ok(own, 'the values set on this control are listed');
  assert.ok(own.textContent.includes('Background') && own.textContent.includes('CornerRadius'));
  own.querySelector('.class-move').click();
  eq(h.last('moveToClass'), { type: 'moveToClass', path: '0', cls: 'primary', props: ['Background'], source: 'App.axaml' });
  h.$('.class-dialog .class-move-all').click();
  eq(h.last('moveToClass'), { type: 'moveToClass', path: '0', cls: 'primary', props: ['Background', 'CornerRadius'], source: 'App.axaml' });
});

test('New control class validates the name live, previews the events, and posts addControlClass', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { ...BIND_INFO, source: 'code-behind', ownClass: true } } }));
  h.$('#rail .rail-btn[data-side="code"]').click();
  h.$('#code-list .side-action.create').click();
  Array.from(h.$$('#ctxmenu .ctx-item')).find((e) => e.firstChild.textContent === 'New control class').click();
  const form = h.$('#side-code .ctl-create');
  assert.strictEqual(form.hidden, false);
  const go = form.querySelector('.ctl-go');
  assert.strictEqual(go.disabled, true, 'no name, no create');
  const name = form.querySelector('input');
  name.value = 'Border';
  name.dispatchEvent(new h.window.Event('input'));
  assert.strictEqual(go.disabled, true, 'a reserved Avalonia name is refused');
  name.value = 'HoverCard';
  name.dispatchEvent(new h.window.Event('input'));
  assert.strictEqual(go.disabled, false);
  const hover = form.querySelector('input[data-id="hover"]');
  hover.checked = true;
  hover.dispatchEvent(new h.window.Event('change'));
  assert.ok(form.querySelector('.ctl-preview').textContent.includes('HoverCard : Control with 1 event'));
  go.click();
  eq(h.last('addControlClass'), { type: 'addControlClass', name: 'HoverCard', base: 'Control', events: ['hover'], folder: '' });
});

test('a class card in Properties edits the Normal properties of the class in place', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary ghost"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2D6CDF' }, { property: 'CornerRadius', value: '8' }] },
    { key: 'Button.primary:pointerover', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#4a8cff' }] },
  ] } }));
  h.d.setSelection(['0']);
  const card = (c) => h.$('#props-body .qe-card[data-cls="' + c + '"]');
  eq(h.$$('#props-body .qe-card').map((c) => c.dataset.cls), ['primary', 'ghost']);
  assert.ok(card('primary').textContent.includes('Styles.axaml'), 'where it is saved');
  eq(Array.from(card('primary').querySelectorAll('.qe-prop')).map((p) => p.textContent), ['Background', 'CornerRadius'], 'only Normal, not hover');
  assert.ok(card('primary').querySelector('.qe-swatch'), 'a brush has a colour swatch');
  // change a value
  const radius = card('primary').querySelector('.qe-row[data-prop="CornerRadius"] .qe-input');
  radius.value = '12';
  radius.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.primary', property: 'CornerRadius', value: '12' });
  // remove one
  card('primary').querySelector('.qe-row[data-prop="Background"] .qe-x').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.primary', property: 'Background', value: null });
  // a class with no style yet starts in App.axaml
  assert.ok(card('ghost').textContent.includes('No properties yet'));
  card('ghost').querySelector('.qe-add').click();
  h.$('.add-prop-wrap .add-prop-item[data-prop="Foreground"]').click();
  eq(h.last('addResource'), { type: 'addResource', kind: 'styleClass', name: 'ghost', control: 'Button', property: 'Foreground', value: '#FFFFFF' });
  // collapse, and Edit in studio opens the full editor
  card('primary').querySelector('.qe-toggle').click();
  assert.strictEqual(card('primary').querySelector('.qe-body'), null);
  card('ghost').querySelector('.class-edit').click();
  assert.strictEqual(h.$('.class-dialog .cs-title').textContent, 'Button.ghost');
});

test('a control with no classes shows no Styled class section', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save"/></Window>');
  h.d.setSelection(['0']);
  assert.strictEqual(h.$('#props-body .qe-card'), null);
  assert.ok(!h.$('#props-body').textContent.includes('Styled class'));
});

test('the styled class editor lists the class properties and adds more to the same class', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'AccentBrush', kind: 'brush', value: '#2D6CDF', source: 'App.axaml' },
    { key: 'Button.primary', kind: 'style', value: 'Background: #2D6CDF', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2D6CDF' }] },
  ] } }));
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  assert.ok(dlg.textContent.includes('Writes Button.primary'), 'Normal is the tab shown first');
  assert.ok(dlg.querySelector('.cs-saved').textContent.includes('Styles.axaml'));
  const sample = dlg.querySelector('.theme-pane-light .ctl.t-Button.btn');
  assert.ok(sample, 'the preview is a real Button, drawn as on the canvas');
  assert.strictEqual(sample.textContent, 'Button');
  assert.ok(/rgb\(45, 108, 223\)/.test(sample.style.background), 'with the class applied: ' + sample.style.background);
  const existing = dlg.querySelector('.style-set input');
  assert.strictEqual(existing.value, '#2D6CDF');
  existing.value = '#ff0000';
  existing.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.primary', property: 'Background', value: '#ff0000' });
  // a resource can be picked for a value
  const pick = dlg.querySelector('.style-set .class-res');
  pick.value = 'AccentBrush';
  pick.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.primary', property: 'Background', value: '{DynamicResource AccentBrush}' });
  // new properties come from the Add property window; one the class sets already is marked
  dlg.querySelector('.class-add-open').click();
  const modal = h.$('.add-prop-wrap');
  assert.ok(modal, 'the Add property window opens');
  assert.ok(modal.querySelector('.add-prop-item[data-prop="Background"]').classList.contains('set'), 'a set property is marked');
  modal.querySelector('.add-prop-item[data-prop="Foreground"]').click();
  assert.ok(!h.$('.add-prop-wrap'), 'picking a property closes the window');
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.primary', property: 'Foreground', value: '#FFFFFF' });
  // the editor stays open, and redraws, when the file changes
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#ff0000' }, { property: 'Foreground', value: '#ffffff' }] },
  ] } }));
  eq(h.$$('.class-dialog .style-set:not(.class-add-prop) .style-prop').map((e) => e.textContent), ['Background', 'Foreground']);
});

test('a class with no style yet is created in App.axaml from the editor', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.d.setSelection(['0']);
  openClassEditor(h).querySelector('.class-add-open').click();
  h.$('.add-prop-wrap .add-prop-item[data-prop="Foreground"]').click();
  eq(h.last('addResource'), { type: 'addResource', kind: 'styleClass', name: 'primary', control: 'Button', property: 'Foreground', value: '#FFFFFF' });
});

test('the styled class editor edits a hover state of the class in the file of its other rules', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2D6CDF' }] },
    { key: 'Button.primary:pressed', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Opacity', value: '0.9' }] },
  ] } }));
  h.d.setSelection(['0']);
  openClassEditor(h);
  const tab = (st) => h.$('.class-dialog .class-state[data-state="' + st + '"]') || h.$('.class-dialog .class-state-add[data-state="' + st + '"]');
  assert.ok(tab('pressed').classList.contains('has'), 'a state with a rule is marked');
  assert.ok(!tab('hover').classList.contains('has'));
  tab('hover').click();
  const dlg = h.$('.class-dialog');
  assert.ok(dlg.textContent.includes('Writes Button.primary:pointerover'));
  dlg.querySelector('.class-add-open').click();
  assert.ok(h.$('.add-prop-wrap').textContent.includes('Button.primary:pointerover'), 'the window says where the property goes');
  h.$('.add-prop-wrap .add-prop-item[data-prop="Background"]').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.primary:pointerover', property: 'Background', value: '#2F6FED' });
  tab('pressed').click();
  assert.strictEqual(h.$('.class-dialog .style-set input').value, '0.9');
  // a state's rule can be removed from the footer
  h.$('.class-dialog .class-remove').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.primary:pressed', remove: true });
});

test('the canvas paints a control with its class styles, and shows the state being edited', () => {
  const h = boot();
  h.doc('<Window><StackPanel><Button Content="Save" Classes="primary"/><Button Content="Plain"/><Button Content="Local" Classes="primary" Background="#00ff00"/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'AccentBrush', kind: 'brush', value: '#2D6CDF', source: 'App.axaml' },
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '{DynamicResource AccentBrush}' }, { property: 'CornerRadius', value: '8' }] },
    { key: 'Button.primary:pointerover', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#4a8cff' }] },
  ] } }));
  const btn = (i) => h.$('.ctl[data-path="0.' + i + '"]');
  const bg = (e) => e.style.background;
  assert.ok(/rgb\(45, 108, 223\)|#2d6cdf/i.test(bg(btn(0))), 'the class Background, through its resource: ' + bg(btn(0)));
  assert.strictEqual(btn(0).style.borderRadius, '8px 8px 8px 8px');
  assert.strictEqual(bg(btn(1)), '', 'a Button without the class is not styled');
  assert.ok(/rgb\(0, 255, 0\)|#00ff00/i.test(bg(btn(2))), 'a local value wins over the style');
  // the hover rule becomes CSS on the element, so pointing at it shows the effect
  const sheet = h.window.document.getElementById('canvas-state-css').textContent;
  assert.ok(sheet.includes('[data-sx="0.0"]:hover') && sheet.includes('#4a8cff'));
  assert.ok(!sheet.includes('[data-sx="0.1"]'));
  // editing the Hover tab draws the class's controls hovered
  h.d.setSelection(['0.0']);
  openClassEditor(h);
  pickState(h, 'hover');
  assert.strictEqual(btn(0).dataset.forcedState, 'hover');
  assert.ok(/rgb\(74, 140, 255\)|#4a8cff/i.test(bg(btn(0))), 'the hover Background is drawn: ' + bg(btn(0)));
  pickState(h, 'normal');
  assert.strictEqual(btn(0).dataset.forcedState, undefined);
  // closing the editor stops forcing the state
  pickState(h, 'pressed');
  assert.strictEqual(btn(0).dataset.forcedState, 'pressed');
  h.$('.class-dialog .class-done').click();
  assert.strictEqual(btn(0).dataset.forcedState, undefined);
});

test('a style class from App.axaml is listed in the Resources panel with what it sets', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [{ key: 'Button.primary', kind: 'style', value: 'Background: {DynamicResource AccentBrush}', source: 'App.axaml', setters: [{ property: 'Background', value: '{DynamicResource AccentBrush}' }] }] } }));
  h.$('#rail .rail-btn[data-side="resources"]').click();
  const text = h.$('#res-list').textContent;
  assert.ok(text.includes('Button.primary'));
  assert.ok(text.includes('1 property'), 'the row sums up what the class sets');
  // a style is not offered in the colour and brush dropdowns
  h.doc('<Window><Border/></Window>');
  h.mouse(h.$('.t-Border'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const btn = h.$('.pg-row[data-prop="Background"] .cm-trigger');
  assert.ok(btn, 'the Background color menu is shown');
  btn.click();
  assert.ok(!h.$$('.cm-pop .cm-item').some((b) => b.textContent.includes('Button.primary')));
  h.d.closeColorMenu();
});

test('a new styled class starts by picking the control, which brings its states and properties', () => {
  const h = boot();
  h.doc(DOC);
  h.$('#rail .rail-btn[data-side="resources"]').click();
  Array.from(h.$$('#side-res button')).find((b) => b.textContent === '+ Resource').click();
  h.$$('.rd-kind').find((b) => b.dataset.kind === 'styleClass').click();
  const dlg = h.$('.new-class-dialog');
  assert.ok(dlg);
  const create = dlg.querySelector('.nc-create');
  assert.strictEqual(create.disabled, true, 'nothing picked yet');
  const card = (t) => h.$('.new-class-dialog .nc-card[data-type="' + t + '"]');
  assert.ok(card('Button').textContent.includes('Hover, Pressed'));
  assert.ok(card('ListBoxItem').textContent.includes('Selected'), 'an item shows Selected');
  // search narrows the cards
  const search = dlg.querySelector('.nc-search');
  search.value = 'item';
  search.dispatchEvent(new h.window.Event('input'));
  assert.ok(!card('Button') && card('ListBoxItem'));
  card('ListBoxItem').click();
  const chips = h.$$('.new-class-dialog .nc-chip').map((c) => c.textContent);
  eq(chips, ['Normal', 'Hover', 'Pressed', 'Selected', 'Focused', 'Disabled']);
  const name = h.$('.new-class-dialog .nc-name');
  name.value = 'row';
  name.dispatchEvent(new h.window.Event('input'));
  h.$('.new-class-dialog .nc-create').click();
  assert.strictEqual(h.$('.new-class-dialog'), null);
  const ed = h.$('.class-dialog');
  assert.strictEqual(ed.querySelector('.cs-title').textContent, 'ListBoxItem.row');
  eq(h.$$('.class-dialog .class-state, .class-dialog .class-state-add').map((b) => b.dataset.state), ['normal', 'hover', 'pressed', 'selected', 'focus', 'disabled']);
});

test('the class editor preview shows the control in the state being edited, an item inside its list', () => {
  const h = boot();
  h.doc('<Window><StackPanel><CheckBox Classes="big"/><ListBoxItem Classes="row" Content="A"/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'CheckBox.big:checked', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Foreground', value: '#ff0000' }] },
    { key: 'ListBoxItem.row:selected', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#00ff00' }] },
  ] } }));
  h.d.setSelection(['0.0']);
  openClassEditor(h);
  assert.ok(h.$('.theme-pane-light .t-CheckBox.chk'), 'a CheckBox, with its box and text');
  assert.ok(!h.$('.theme-pane-light .glyph.on, .theme-pane-light .on'), 'unchecked on Normal');
  pickState(h, 'checked');
  const chk = h.$('.theme-pane-light .t-CheckBox');
  assert.ok(chk.textContent.includes('\u2713'), 'Checked shows the check mark');
  assert.ok(/rgb\(255, 0, 0\)/.test(chk.style.color), 'and the checked style: ' + chk.style.color);
  h.$('.class-dialog .class-done').click();
  h.d.setSelection(['0.1']);
  openClassEditor(h);
  const items = h.$$('.theme-pane-light .t-ListBoxItem');
  eq(items.map((i) => i.textContent), ['Inbox', 'Drafts', 'Sent']);
  pickState(h, 'selected');
  const mid = h.$$('.theme-pane-light .t-ListBoxItem')[1];
  assert.ok(mid.classList.contains('selected-item'));
  assert.ok(/rgb\(0, 255, 0\)/.test(mid.style.background), 'the selected style on the middle item: ' + mid.style.background);
  assert.ok(!/rgb\(0, 255, 0\)/.test(h.$$('.theme-pane-light .t-ListBoxItem')[0].style.background), 'the plain items stay plain');
});

/** Opens the class editor for the only control of a page and returns a function that shows one state's preview. */
function previewOf(xaml) {
  const h = boot();
  h.doc(xaml);
  h.d.setSelection(['0.0']);
  openClassEditor(h);
  return (state) => {
    pickState(h, state);
    return h.$('.class-dialog .class-stage');
  };
}

test('the class editor preview of a TreeViewItem: children and arrow by state, none when Empty', () => {
  const show = previewOf('<Window><StackPanel><TreeViewItem Classes="node" Header="A"/></StackPanel></Window>');
  let stage = show('normal');
  let item = stage.querySelector('.ctl[data-path="pv"]');
  assert.strictEqual(item.querySelector('.tvi-head').textContent, '▸Photos', 'collapsed, with an arrow');
  assert.strictEqual(item.querySelectorAll('.tvi-kids.collapsed-kids > .tvi').length, 2, 'the children are there, hidden');
  stage = show('expanded');
  item = stage.querySelector('.ctl[data-path="pv"]');
  assert.strictEqual(item.querySelector('.tvi-arrow').textContent, '▾');
  eq(Array.from(item.querySelectorAll('.tvi-kids:not(.collapsed-kids) > .tvi')).map((k) => k.textContent), ['Holidays', 'Family']);
  stage = show('empty');
  item = stage.querySelector('.ctl[data-path="pv"]');
  assert.strictEqual(item.querySelectorAll('.tvi').length, 0, 'no child items');
  assert.strictEqual(item.querySelector('.tvi-arrow').textContent, '', 'and no arrow');
  assert.strictEqual(item.querySelector('.tvi-kids'), null);
  assert.ok(item.classList.contains('pv-st-empty'));
  stage = show('selected');
  assert.ok(stage.querySelector('.ctl[data-path="pv"] > .tvi-head').classList.contains('selected-item'), 'the header row is selected, not the children');
});

test('the class editor preview of a list: items, and none at all when Empty', () => {
  const show = previewOf('<Window><StackPanel><ListBox Classes="list"/></StackPanel></Window>');
  let stage = show('normal');
  eq(Array.from(stage.querySelectorAll('.t-ListBox > .t-ListBoxItem')).map((i) => i.textContent), ['Inbox', 'Drafts', 'Sent']);
  stage = show('empty');
  const box = stage.querySelector('.t-ListBox');
  assert.strictEqual(box.querySelectorAll('.ctl').length, 0, 'no items');
  assert.ok(box.classList.contains('empty-items'));
  assert.strictEqual(box.style.height, '112px', 'the same size as with items');
  stage = show('focuswithin');
  assert.ok(stage.querySelector('.t-ListBoxItem').classList.contains('pv-focus-ring'), 'an item inside holds focus');
});

test('the class editor preview of a TextBox shows focus and the error look with its message', () => {
  const show = previewOf('<Window><StackPanel><TextBox Classes="field"/></StackPanel></Window>');
  let stage = show('normal');
  assert.strictEqual(stage.querySelector('.t-TextBox .inp-text').textContent, 'jane@example.com');
  assert.strictEqual(stage.querySelector('.pv-error-msg'), null);
  stage = show('focus');
  assert.ok(stage.querySelector('.t-TextBox').classList.contains('pv-st-focus'));
  stage = show('error');
  assert.ok(stage.querySelector('.t-TextBox').classList.contains('pv-st-error'), 'the red border');
  assert.strictEqual(stage.querySelector('.pv-error-msg').textContent, 'Enter a valid email address.');
});

test('the class editor preview of a ComboBox shows the selected item, and the list when open', () => {
  const show = previewOf('<Window><StackPanel><ComboBox Classes="pick"/></StackPanel></Window>');
  let stage = show('normal');
  assert.strictEqual(stage.querySelector('.t-ComboBox .inp-text').textContent, 'Medium');
  assert.strictEqual(stage.querySelector('.pv-dropdown'), null, 'closed');
  stage = show('dropdownopen');
  const pop = stage.querySelector('.pv-dropdown');
  assert.ok(pop, 'the drop-down is open under the box');
  eq(Array.from(pop.querySelectorAll('.t-ComboBoxItem')).map((i) => i.textContent), ['Small', 'Medium', 'Large']);
  assert.ok(pop.querySelectorAll('.t-ComboBoxItem')[1].classList.contains('selected-item'));
  stage = show('error');
  assert.ok(stage.querySelector('.t-ComboBox.pv-st-error') && stage.querySelector('.pv-error-msg'));
});

test('the class editor preview of an Expander shows its content only when expanded', () => {
  const show = previewOf('<Window><StackPanel><Expander Classes="box"/></StackPanel></Window>');
  let stage = show('normal');
  assert.strictEqual(stage.querySelector('.exp-head').textContent, '▸Shipping options');
  assert.strictEqual(stage.querySelector('.exp-body'), null);
  stage = show('expanded');
  assert.strictEqual(stage.querySelector('.exp-arrow').textContent, '▾');
  assert.strictEqual(stage.querySelector('.exp-body').textContent, 'Free delivery on orders over 50.');
});

test('the class editor preview shows menus, tabs, indeterminate and keyboard focus', () => {
  let show = previewOf('<Window><StackPanel><MenuItem Classes="cmd" Header="A"/></StackPanel></Window>');
  let stage = show('normal');
  eq(Array.from(stage.querySelectorAll('.t-Menu > .mi > span:first-child')).map((s) => s.textContent), ['File', 'Edit', 'View']);
  stage = show('open');
  const mi = stage.querySelector('.ctl[data-path="pv"]');
  assert.ok(mi.classList.contains('pv-st-open') && mi.querySelector('.mi-sub').textContent.includes('Undo'), 'the submenu is shown');
  stage = show('checked');
  assert.strictEqual(stage.querySelector('.ctl[data-path="pv"] .mi-check').textContent, '✓');
  show = previewOf('<Window><StackPanel><TabItem Classes="tab" Header="A"/></StackPanel></Window>');
  stage = show('normal');
  assert.ok(!stage.querySelector('.tabhead[data-path="pv"]').classList.contains('sel'));
  stage = show('selected');
  assert.ok(stage.querySelector('.tabhead[data-path="pv"]').classList.contains('sel'));
  assert.strictEqual(stage.querySelector('.tabbody').textContent, 'Size, owner and the date it was made.');
  show = previewOf('<Window><StackPanel><CheckBox Classes="c"/></StackPanel></Window>');
  stage = show('indeterminate');
  assert.ok(stage.querySelector('.glyph.check.on.ind'), 'the filled indeterminate box');
  show = previewOf('<Window><StackPanel><Button Classes="b"/></StackPanel></Window>');
  stage = show('focusvisible');
  assert.ok(stage.querySelector('.t-Button').classList.contains('pv-st-focusvisible'));
  show = previewOf('<Window><StackPanel><ProgressBar Classes="p"/></StackPanel></Window>');
  stage = show('indeterminate');
  assert.ok(stage.querySelector('.progress.indeterminate'));
});

test('a TabItem style draws on its tab header, and a TreeViewItem leaf has no arrow on the canvas', () => {
  const h = boot();
  h.doc('<Window><StackPanel><TabControl><TabItem Header="One" Classes="t"/><TabItem Header="Two"/></TabControl><TreeView><TreeViewItem Header="Leaf"/></TreeView></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'TabItem.t', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#00ff00' }] },
  ] } }));
  const head = h.$('.tabhead[data-path="0.0.0"]');
  assert.ok(/rgb\(0, 255, 0\)/.test(head.style.background), head.style.background);
  assert.ok(!/rgb\(0, 255, 0\)/.test(h.$('.tabhead[data-path="0.0.1"]').style.background));
  assert.strictEqual(h.$('.ctl[data-path="0.1.0"] .tvi-arrow').textContent, '');
});

test('the class editor offers the states and properties of its control', () => {
  const h = boot();
  h.doc('<Window><StackPanel><CheckBox Classes="big"/><Button Classes="primary"/></StackPanel></Window>');
  h.d.setSelection(['0.0']);
  openClassEditor(h);
  const states = h.$$('.class-dialog .class-state, .class-dialog .class-state-add').map((b) => b.dataset.state);
  assert.ok(states.includes('checked') && states.includes('unchecked') && states.includes('indeterminate'), states.join());
  assert.ok(!states.includes('selected'));
  // the property list is the CheckBox's own, grouped, with the usual look properties first
  h.$('.class-dialog .class-add-open').click();
  const groups = h.$$('.add-prop-wrap .add-prop-group').map((g) => g.textContent);
  assert.strictEqual(groups[0], 'Look');
  const opts = h.$$('.add-prop-wrap .add-prop-item').map((o) => o.dataset.prop);
  assert.ok(opts.includes('FontFamily') && opts.includes('HorizontalAlignment'), 'more than the ten look properties');
  assert.ok(!opts.includes('Name') && !opts.includes('IsChecked'), 'identity and data are left out');
  // checked state, and an enum property gets a choice of its values
  pickState(h, 'checked');
  assert.ok(h.$('.class-dialog').textContent.includes('Writes CheckBox.big:checked'));
  h.$('.class-dialog .class-add-open').click();
  h.$('.add-prop-wrap .add-prop-item[data-prop="HorizontalAlignment"]').click();
  const choice = h.$('.class-dialog .class-pending .class-choice');
  assert.ok(choice, 'an enum gets a dropdown');
  assert.ok(Array.from(choice.options).some((o) => o.value === 'Center'));
  choice.value = 'Center';
  h.$('.class-dialog .class-add-go').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'CheckBox.big:checked', property: 'HorizontalAlignment', value: 'Center' });
  // a Button does not have Checked
  h.$('.class-dialog .class-done').click();
  h.d.setSelection(['0.1']);
  openClassEditor(h);
  const bs = h.$$('.class-dialog .class-state, .class-dialog .class-state-add').map((b) => b.dataset.state);
  eq(bs, ['normal', 'hover', 'pressed', 'focusvisible', 'disabled']);
});

test('Delete class removes the whole class, after a second click, from every file that holds it', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2D6CDF' }] },
    { key: 'Button.primary:pointerover', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#4a8cff' }] },
    { key: 'Button.primary:pointerover /template/ ContentPresenter#PART_ContentPresenter', kind: 'style', value: '', source: 'Styles.axaml', setters: [] },
    { key: 'Button.primary:pressed', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Opacity', value: '0.9' }] },
    { key: 'TextBlock.primary', kind: 'style', value: '', source: 'App.axaml', setters: [] },
  ] } }));
  h.d.setSelection(['0']);
  openClassEditor(h);
  pickState(h, 'hover');
  const del = h.$('.class-dialog .class-delete');
  assert.ok(del, 'Delete class is offered on every tab');
  const before = h.sent.length;
  del.click();
  assert.strictEqual(h.sent.length, before, 'the first click only asks');
  assert.ok(del.textContent.includes('4 rules'));
  del.click();
  eq(h.last('removeStyleClass'), { type: 'removeStyleClass', base: 'Button.primary', sources: ['Styles.axaml', 'App.axaml'] });
  assert.strictEqual(h.$('.class-dialog'), null, 'the editor closes');
});

test('Resources shows one row per style class, folding its states, and the row opens the styled class editor', () => {
  const h = boot();
  h.doc(DOC);
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: 'Background: #2d6cdf', source: 'App.axaml', setters: [{ property: 'Background', value: '#2d6cdf' }] },
    { key: 'Button.primary:pointerover', kind: 'style', value: 'Background: #4a8cff', source: 'App.axaml', setters: [{ property: 'Background', value: '#4a8cff' }] },
    { key: 'Button.primary:pointerover /template/ ContentPresenter#PART_ContentPresenter', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#4a8cff' }] },
    { key: 'Button.primary:pressed', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Opacity', value: '0.9' }] },
    { key: 'TextBlock', kind: 'style', value: 'FontSize: 14', source: 'App.axaml', setters: [{ property: 'FontSize', value: '14' }] },
    { key: 'StackPanel > Button.primary', kind: 'style', value: 'Margin: 4', source: 'App.axaml', setters: [{ property: 'Margin', value: '4' }] },
  ] } }));
  h.$('#rail .rail-btn[data-side="resources"]').click();
  const rows = Array.from(h.$$('#res-list .side-row'));
  eq(rows.filter((r) => r.dataset.styleClass).map((r) => r.dataset.styleClass), ['Button.primary', 'TextBlock']);
  const primary = rows.find((r) => r.dataset.styleClass === 'Button.primary');
  assert.ok(primary.textContent.includes('1 property, hover, pressed'), primary.textContent);
  assert.ok(!rows.some((r) => r.textContent.includes(':pointerover')), 'state rules are not listed on their own');
  primary.click();
  const dlg = h.$('.class-dialog');
  assert.ok(dlg, 'clicking the row opens the editor');
  assert.strictEqual(dlg.querySelector('.cs-title').textContent, 'Button.primary');
  pickState(h, 'hover');
  const val = h.$('.class-dialog .style-set input');
  assert.strictEqual(val.value, '#4a8cff');
  val.value = '#ff0000';
  val.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary:pointerover', property: 'Background', value: '#ff0000' });
  h.$('.class-dialog .class-done').click();
  assert.strictEqual(h.$('.class-dialog'), null, 'Done closes it');
  // a selector the editor cannot take apart keeps its own row and the inline editor
  rows.find((r) => r.textContent.includes('StackPanel > Button.primary')).click();
  assert.strictEqual(h.$('.class-dialog'), null);
  assert.strictEqual(h.$('#res-list .style-edit').hidden, false);
});
test('the Classes field shows chips and suggests only the classes for the control, with where each is saved', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="accent"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: 'Background: #2d6cdf', source: 'App.axaml', setters: [] },
    { key: 'Button.primary:pointerover', kind: 'style', value: 'Background: #4a8cff', source: 'App.axaml', setters: [] },
    { key: '.card', kind: 'style', value: 'Padding: 8', source: 'App.axaml', setters: [] },
    { key: 'Border.panel', kind: 'style', value: 'Padding: 4', source: 'App.axaml', setters: [] },
  ] } }));
  h.d.setSelection(['0']);
  const row = () => h.$('#props-body .pg-row[data-prop="Classes"]');
  eq(h.$$('#props-body .cls-chip-name').map((c) => c.textContent), ['accent']);
  const add = row().querySelector('.cls-add');
  add.dispatchEvent(new h.window.Event('focus'));
  const opts = () => h.$$('.cls-pop .cls-opt').map((o) => o.querySelector('.cls-opt-name').textContent + ' | ' + o.querySelector('.cls-opt-where').textContent);
  eq(opts(), ['card | App.axaml', 'primary | App.axaml'], 'only the classes for a Button, and where each is saved: no properties');
  assert.ok(!h.$('.cls-pop').textContent.includes('Background'));
  add.value = 'pri';
  add.dispatchEvent(new h.window.Event('input'));
  eq(opts(), ['primary | App.axaml', 'Add \u201cpri\u201d | no style yet'], 'the match first, then the typed name as a new class');
  add.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  eq(h.last('ops').ops[0].changes, { Classes: 'accent primary' });
  // a name no style has yet can still be typed
  const add2 = row().querySelector('.cls-add');
  add2.value = 'big';
  add2.dispatchEvent(new h.window.Event('input'));
  eq(opts(), ['Add “big” | no style yet']);
  add2.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  eq(h.last('ops').ops[0].changes, { Classes: 'accent big' }, 'the document still has only accent here');
  // a chip's x removes it
  row().querySelector('.cls-chip-x').click();
  eq(h.last('ops').ops[0].changes, { Classes: null }, 'removing the only class clears Classes');
});

test('Wrap in: the context menu and Ctrl+G open a picker that previews the content wrapped and sends a wrap op', () => {
  const h = boot();
  h.doc('<Window><StackPanel><TextBlock Text="Hello"/><Button Content="Save"/><Button Content="Cancel"/></StackPanel></Window>');
  h.d.setSelection(['0.0', '0.1']);
  h.$('.t-Button').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  const item = h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Wrap 2 controls in...');
  assert.ok(item, 'the menu offers to wrap the selection');
  item.click();
  const dlg = h.$('.wrap-dialog');
  assert.ok(dlg.querySelector('.rd-title').textContent.includes('Wrap 2 controls'));
  // the first preset is a card, previewed with the real controls inside
  assert.ok(dlg.querySelector('.wrap-item.on').textContent.includes('Card'));
  const pv = dlg.querySelector('.wrap-preview .t-Border');
  assert.ok(pv && pv.querySelector('.t-TextBlock') && pv.querySelector('.t-Button'), 'the selected content is drawn inside the Border');
  assert.ok(pv.querySelector('.t-StackPanel'), 'a Border holds one control, so a StackPanel goes inside');
  // arrows choose another container, and the preview follows
  dlg.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.ok(h.$('.wrap-dialog .wrap-item.on').textContent.includes('Column'));
  assert.ok(h.$('.wrap-dialog .wrap-preview .t-StackPanel .t-Button'));
  h.$('.wrap-dialog .wrap-go').click();
  eq(h.last('ops').ops, [{ type: 'wrap', paths: ['0.0', '0.1'], tag: 'StackPanel', attrs: { Spacing: '8' } }]);
  assert.strictEqual(h.$('.wrap-dialog'), null);
  // Ctrl+G opens it too; search finds any container, and Grid sets one row each
  h.d.setSelection(['0.1', '0.2']);
  h.document.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true }));
  const search = h.$('.wrap-dialog .wrap-search');
  search.value = 'grid';
  search.dispatchEvent(new h.window.Event('input'));
  h.$$('.wrap-dialog .wrap-item').find((b) => b.dataset.id === 'grid').click();
  h.$('.wrap-dialog .wrap-go').click();
  eq(h.last('ops').ops, [{ type: 'wrap', paths: ['0.1', '0.2'], tag: 'Grid', attrs: { RowDefinitions: 'Auto,Auto' }, childAttrs: [{}, { 'Grid.Row': '1' }] }]);
  // Delete inside the dialog does not delete the selected controls
  h.document.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true }));
  const before = h.all('ops').length;
  h.$('.wrap-dialog .wrap-item').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
  assert.strictEqual(h.all('ops').length, before);
});

test('Remove a container and keep its content, from the menu or Ctrl+Shift+G', () => {
  const h = boot();
  h.doc('<Window><Border Padding="8"><StackPanel><Button Content="A"/></StackPanel></Border></Window>');
  h.d.setSelection(['0.0']);
  h.$('.t-StackPanel').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  const item = h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Remove StackPanel, keep its content');
  assert.ok(item);
  item.click();
  eq(h.last('ops').ops, [{ type: 'unwrap', path: '0.0' }]);
  h.d.setSelection(['0']);
  h.document.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'G', ctrlKey: true, shiftKey: true, bubbles: true }));
  eq(h.last('ops').ops, [{ type: 'unwrap', path: '0' }]);
});

test('a ContentPage shows the navigation bar NavigationPage adds, and its settings change it', () => {
  const h = boot();
  h.doc('<ContentPage Header="Details"><TextBlock Text="Body"/></ContentPage>');
  let bar = h.$('.win .navbar');
  assert.ok(bar, 'the bar is drawn above the page');
  assert.strictEqual(bar.querySelector('.nav-title').textContent, 'Details');
  assert.ok(bar.querySelector('.nav-back svg'), 'a page the user navigated to gets a back arrow');
  // clicking the bar opens the page's Navigation bar settings
  bar.dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  const sec = h.$('#props-body .pg-cat[data-cat="Navigation bar"]');
  assert.ok(sec, 'the settings group is there');
  const names = [...sec.querySelectorAll('.pg-row')].map((r) => r.dataset.prop);
  for (const n of ['Preview', 'Header', 'NavigationPage.HasNavigationBar', 'NavigationPage.HasBackButton', 'NavigationPage.BackButtonContent', 'NavigationPage.BarHeightOverride', 'NavigationPage.BarLayoutBehavior']) assert.ok(names.includes(n), n);
  assert.strictEqual(sec.querySelector('[data-prop="NavigationPage.HasBackButton"] .pg-label').textContent, 'Back button');
  // previewing the first page takes the back button away; it is only a canvas setting
  const before = h.all('ops').length;
  sec.querySelector('.nav-seg-btn[data-preview="first"]').click();
  assert.strictEqual(h.$('.win .navbar .nav-back'), null);
  assert.strictEqual(h.all('ops').length, before);
  sec.querySelector('.nav-seg-btn[data-preview="pushed"]').click();
  // the page's own settings
  h.doc('<ContentPage Header="Edit" NavigationPage.BackButtonContent="Cancel" NavigationPage.IsBackButtonEnabled="False" NavigationPage.BarHeightOverride="64" NavigationPage.BarLayoutBehavior="Overlay"><TextBlock Text="Body"/></ContentPage>');
  bar = h.$('.win .navbar');
  assert.strictEqual(bar.querySelector('.nav-back').textContent, 'Cancel');
  assert.ok(bar.querySelector('.nav-back').classList.contains('disabled'));
  assert.strictEqual(bar.style.height, '64px');
  assert.ok(bar.classList.contains('overlay'));
  h.doc('<ContentPage Header="Edit" NavigationPage.HasBackButton="False"><TextBlock Text="Body"/></ContentPage>');
  assert.strictEqual(h.$('.win .navbar .nav-back'), null);
  h.doc('<ContentPage NavigationPage.HasNavigationBar="False"><TextBlock Text="Body"/></ContentPage>');
  assert.strictEqual(h.$('.win .navbar'), null);
  // a UserControl has no bar
  h.doc('<UserControl><TextBlock Text="Body"/></UserControl>');
  assert.strictEqual(h.$('.win .navbar'), null);
});

test('navigation bar visual editor posts style rules and canvas reflects them', () => {
  const h = boot();
  h.doc('<ContentPage Header="Details"><TextBlock Text="Body"/></ContentPage>');
  const bar = h.$('.win .navbar');
  bar.dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  const dlg = h.$('.nav-bar-dialog');
  assert.ok(dlg, 'visual editor opens');
  const inputs = h.$$('.nav-bar-dialog input.pg-input');
  assert.ok(inputs.length >= 4);
  // change background
  inputs[0].value = '#112233';
  inputs[0].dispatchEvent(new h.window.Event('change', { bubbles: true }));
  const msg = h.last('editStyle');
  assert.strictEqual(msg.selector, 'NavigationPage /template/ Border#PART_NavigationBar');
  assert.strictEqual(msg.property, 'Background');
  assert.strictEqual(msg.value, '#112233');
  assert.strictEqual(msg.source, 'App.axaml');

  // canvas reflects style rules
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'NavigationPage /template/ Border#PART_NavigationBar', kind: 'style', source: 'App.axaml', setters: [{ property: 'Background', value: '#112233' }, { property: 'MinHeight', value: '60' }] },
    { key: 'NavigationPage /template/ ContentPresenter#PART_Header', kind: 'style', source: 'App.axaml', setters: [{ property: 'TextElement.Foreground', value: '#ff0000' }, { property: 'TextElement.FontSize', value: '20' }, { property: 'TextElement.FontWeight', value: 'Bold' }] },
    { key: 'NavigationPage /template/ Path#PART_BackButtonDefaultIcon', kind: 'style', source: 'App.axaml', setters: [{ property: 'Fill', value: '#00ff00' }] },
  ] } }));
  const styled = h.$('.win .navbar');
  assert.strictEqual(styled.style.height, '60px');
  assert.strictEqual(styled.style.background, 'rgb(17, 34, 51)');
  assert.strictEqual(styled.querySelector('.nav-title').style.color, 'rgb(255, 0, 0)');
  assert.strictEqual(styled.querySelector('.nav-title').style.fontSize, '20px');
  assert.ok(['Bold','bold','700'].includes(styled.querySelector('.nav-title').style.fontWeight));
  assert.ok(styled.querySelector('.nav-back svg path').getAttribute('stroke').includes('0, 255, 0') || styled.querySelector('.nav-back svg path').getAttribute('stroke') === '#00ff00');
});

// ---------------------------------------------------------------- icon picker
const ICON_ROWS = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'media', 'icons.json'), 'utf8'));
const sendIcons = (h) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'icons', items: ICON_ROWS } }));

test('the bundled icon set has thousands of icons, each with a name and path data', () => {
  assert.ok(ICON_ROWS.length > 7000, 'the whole Material Design set');
  const names = new Set(ICON_ROWS.map((r) => r[0]));
  assert.strictEqual(names.size, ICON_ROWS.length, 'one row per icon');
  for (const r of ICON_ROWS) assert.ok(r[0] && /^[Mm]/.test(r[1]), r[0] + ' has path data');
  assert.ok(ICON_ROWS.some((r) => r[0] === 'Home') && ICON_ROWS.some((r) => r[0] === 'Cog'));
});

test('PathIcon Data opens an icon picker that searches every icon and sets the path data', () => {
  const h = boot();
  h.doc('<Window><PathIcon Width="16" Height="16" Data="M3,6H21V8H3V6Z"/></Window>');
  h.d.setSelection(['0']);
  const btn = h.$('#props-body [data-prop="Data"] .pg-btn');
  assert.ok(btn && btn.textContent.includes('Icons'), 'the Data field offers the picker');
  btn.click();
  assert.strictEqual(h.last('loadIcons').type, 'loadIcons', 'the icons are asked for from the host');
  assert.ok(h.$('.icon-dialog .icon-grid').textContent.includes('Loading'));
  sendIcons(h);
  assert.ok(h.$('.icon-dialog .rd-sub').textContent.startsWith(ICON_ROWS.length.toLocaleString('en-US')));
  assert.strictEqual(h.$$('.icon-dialog .icon-cell').length, 400, 'drawn in pages, not all at once');
  h.$('.icon-dialog .icon-grid').dispatchEvent(new h.window.Event('scroll'));
  assert.strictEqual(h.$$('.icon-dialog .icon-cell').length, 800, 'scrolling draws the next page');
  // every word of the search must match, and the exact name comes first
  const search = h.$('.icon-dialog .icon-search');
  search.value = 'home';
  search.dispatchEvent(new h.window.Event('search'));
  const first = h.$$('.icon-dialog .icon-cell')[0];
  assert.strictEqual(first.dataset.name, 'Home');
  assert.ok(first.querySelector('svg path').getAttribute('d').startsWith('M'), 'the real icon is drawn');
  assert.ok(h.$('.icon-dialog .rd-sub').textContent.includes(' of '));
  search.value = 'zzzzqqq';
  search.dispatchEvent(new h.window.Event('search'));
  assert.ok(h.$('.icon-dialog .icon-grid').textContent.includes('No icon matches'));
  search.value = 'home';
  search.dispatchEvent(new h.window.Event('search'));
  assert.ok(h.$('.icon-dialog .icon-use').disabled, 'nothing chosen yet');
  h.$$('.icon-dialog .icon-cell')[0].click();
  assert.strictEqual(h.$('.icon-dialog .icon-name').textContent, 'Home');
  assert.strictEqual(h.$$('.icon-dialog .icon-size').length, 4, 'shown at four sizes');
  h.$('.icon-dialog .icon-use').click();
  const home = ICON_ROWS.find((r) => r[0] === 'Home');
  eq(h.last('ops').ops, [{ type: 'setProps', paths: ['0'], changes: { Data: home[1] } }]);
  assert.strictEqual(h.$('.icon-dialog'), null, 'the picker closes');
});

test('the icon picker moves with the arrow keys, finds aliases, and Escape closes it', () => {
  const h = boot();
  h.doc('<Window><PathIcon Data="M3,6H21V8H3V6Z"/></Window>');
  h.d.setSelection(['0']);
  sendIcons(h);
  h.$('#props-body [data-prop="Data"] .pg-btn').click();
  const dlg = h.$('.icon-dialog-wrap');
  dlg.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.strictEqual(h.$('.icon-cell.on').dataset.i, '0');
  dlg.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.strictEqual(h.$('.icon-cell.on').dataset.i, '1');
  const alias = ICON_ROWS.find((r) => r[2]);
  const word = alias[2].split(' ')[0];
  const search = h.$('.icon-search');
  search.value = word;
  search.dispatchEvent(new h.window.Event('search'));
  assert.ok(h.$$('.icon-cell').some((c) => c.dataset.name === alias[0]), 'an icon is found by its other names');
  dlg.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(h.$('.icon-dialog'), null);
});

test('the toolbox card adds a PathIcon with the chosen icon and size, and the picker opens on the current icon', () => {
  const h = boot();
  const gear = ICON_ROWS.find((r) => r[0] === 'Cog');
  h.doc('<Window><StackPanel/></Window>');
  h.d.setSelection(['0']);
  sendIcons(h);
  h.$$('.tb-item').find((e) => e.dataset.tag === 'PathIcon').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }));
  h.$('#tool-peek .tp-icons').click();
  assert.strictEqual(h.$('#tool-peek'), null, 'the card gives way to the picker');
  const search = h.$('.icon-search');
  search.value = 'settings';
  search.dispatchEvent(new h.window.Event('search'));
  h.$$('.icon-cell').find((c) => c.dataset.name === 'Cog').click();
  h.$('.icon-size[data-size="32"]').click();
  assert.ok(h.$('.icon-code').textContent.includes('Width="32"'));
  h.$('.icon-use').click();
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.type, 'insert');
  assert.strictEqual(op.tag, 'PathIcon');
  assert.strictEqual(op.attrs.Data, gear[1]);
  assert.strictEqual(op.attrs.Width, '32');
  assert.strictEqual(op.attrs.Height, '32');
  // a field that already holds an icon's data opens with it chosen
  h.doc('<Window><PathIcon Data="' + gear[1] + '"/></Window>');
  h.d.setSelection(['0']);
  h.$('#props-body [data-prop="Data"] .pg-btn').click();
  assert.strictEqual(h.$('.icon-name').textContent, 'Cog');
});

// ---------------------------------------------------------------- new form from a class
const FORM_SRC = `namespace My.App.Models;
public enum Priority { Low, High }
public class TodoTask
{
    [Required] public string Title { get; set; } = "";
    public string? Notes { get; set; }
    public DateTimeOffset? DueDate { get; set; }
    public Priority Priority { get; set; }
    public int Estimate { get; set; }
    public bool IsDone { get; set; }
    public string Id { get; init; } = "";
    public List<string> Tags { get; set; } = new();
}
public class Person { public string Name { get; set; } = ""; public string Email { get; set; } = ""; }
`;
function sendFormModels(h) {
  const G = require('../out/axaml/formGen');
  const items = G.findModels([{ file: 'Models.cs', text: FORM_SRC }]).map((m) => Object.assign({}, m, { fields: m.fields.map((f) => Object.assign({}, f, { kinds: G.compatibleKinds(f.kind) })) }));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'formModels', items } }));
}
const changeTo = (h, el, value) => { el.value = value; el.dispatchEvent(new h.window.Event('change', { bubbles: true })); };

test('New form from a class: pick a class, shape the fields, see the form, create it', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  h.$('#page-add').click();
  const item = h.$('.page-gallery .pg-card[data-kind="Form"]');
  assert.ok(item, 'the page gallery offers it');
  item.click();
  assert.strictEqual(h.last('loadFormModels').type, 'loadFormModels', 'the classes are asked for from the host');
  assert.ok(h.$('.form-dialog .fm-models').textContent.includes('Reading'));
  sendFormModels(h);
  const names = h.$$('.fm-model').map((b) => b.dataset.name);
  assert.deepStrictEqual(names, ['Person', 'TodoTask']);
  // the first class is chosen, with a name and a title made from it
  assert.strictEqual(h.$('.fm-model.on').dataset.name, 'Person');
  h.$$('.fm-model').find((b) => b.dataset.name === 'TodoTask').click();
  assert.strictEqual(h.$('.fm-name').value, 'TodoTaskForm');
  assert.strictEqual(h.$('.fm-title').value, 'Todo Task');
  const rows = h.$$('.fm-fields .fm-row:not(.fm-head)').map((r) => r.dataset.member);
  assert.deepStrictEqual(rows, ['Title', 'Notes', 'DueDate', 'Priority', 'Estimate', 'IsDone', 'Id']);
  assert.ok(h.$('.fm-skipped').textContent.includes('Tags'), 'what a form cannot edit is said');
  const row = (m) => h.$(`.fm-row[data-member="${m}"]`);
  assert.strictEqual(row('Title').querySelector('.fm-req').checked, true, 'from the [Required] attribute');
  assert.strictEqual(row('IsDone').querySelector('.fm-label').value, 'Done');
  assert.deepStrictEqual([...row('IsDone').querySelectorAll('.fm-kind option')].map((o) => o.value), ['toggle', 'check', 'readonly'], 'only controls that suit the type');
  assert.strictEqual(row('Notes').querySelector('.fm-kind').value, 'multi');
  // the preview is the form drawn with the real controls
  const pv = () => h.$('.fm-preview .fm-stage');
  assert.ok(pv().querySelector('.t-TextBox') && pv().querySelector('.t-DatePicker') && pv().querySelector('.t-ToggleSwitch') && pv().querySelector('.t-NumericUpDown'));
  assert.ok(pv().textContent.includes('Title *') && pv().textContent.includes('Todo Task'));
  // change what the form has: a check box instead of a switch, a relabelled field, one property left out
  changeTo(h, row('IsDone').querySelector('.fm-kind'), 'check');
  assert.ok(pv().querySelector('.t-CheckBox') && !pv().querySelector('.t-ToggleSwitch'));
  const lab = row('Estimate').querySelector('.fm-label');
  lab.value = 'Hours';
  lab.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.ok(pv().textContent.includes('Hours'));
  const id = row('Id').querySelector('.fm-on');
  id.checked = false;
  id.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.ok(row('Id').classList.contains('off'));
  h.$('.fm-cols [data-cols="1"]').click();
  assert.strictEqual(h.$('.fm-span'), null, 'width only matters with two columns');
  h.$('.fm-cols [data-cols="2"]').click();
  changeTo(h, row('Title').querySelector('.fm-span'), '2');
  // a bad name stops it, a good one sends the wizard's choices to the host
  const nameIn = h.$('.fm-name');
  nameIn.value = '1 bad';
  nameIn.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.ok(h.$('.fm-create').disabled);
  assert.ok(/letters, digits|valid C# class name/.test(h.$('.fm-warn').textContent));
  nameIn.value = 'NewTask';
  nameIn.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.strictEqual(h.$('.fm-create').disabled, false);
  h.$('.fm-create').click();
  const msg = h.last('createForm');
  assert.strictEqual(msg.name, 'NewTask');
  eq(msg.model, { name: 'TodoTask', ns: 'My.App.Models' });
  assert.strictEqual(msg.columns, 2);
  assert.strictEqual(msg.buttons, true);
  eq(msg.fields.map((f) => f.member), ['Title', 'Notes', 'DueDate', 'Priority', 'Estimate', 'IsDone'], 'the property turned off is left out');
  const f = (m) => msg.fields.find((x) => x.member === m);
  assert.strictEqual(f('IsDone').kind, 'check');
  assert.strictEqual(f('Estimate').label, 'Hours');
  assert.strictEqual(f('Title').span, 2);
  assert.strictEqual(f('Title').required, true);
  assert.strictEqual(h.$('.form-dialog'), null, 'the dialog closes');
});

test('New form from a class says so when the project has no usable classes, and Escape closes it', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  h.$('#page-add').click();
  h.$('.page-gallery .pg-card[data-kind="Form"]').click();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'formModels', items: [] } }));
  assert.ok(h.$('.fm-models').textContent.includes('No class with editable properties'));
  assert.ok(h.$('.fm-create').disabled);
  h.$('.form-dialog-wrap').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(h.$('.form-dialog'), null);
});

// ---------------------------------------------------------------- project controls in the toolbox
const sendControls = (h, items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'projectControls', items } }));
const PROJECT_CONTROLS = [
  { tag: 'TodoTaskForm', ns: 'My.App.Views', desc: 'UserControl in Views/TodoTaskForm.axaml', file: 'Views/TodoTaskForm.axaml' },
  { tag: 'Badge', ns: 'My.App.Controls', desc: 'Control class in Controls/Badge.cs', file: 'Controls/Badge.cs' },
];

test('the toolbox lists the controls of the project first, and adds them with their namespace', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  assert.strictEqual(h.$('.tb-item.tb-proj'), null, 'nothing before the host sends them');
  sendControls(h, PROJECT_CONTROLS);
  const first = h.$$('#toolbox-list .tb-section')[0];
  assert.strictEqual(first.querySelector('.tb-head').textContent, 'Your components');
  assert.deepStrictEqual([...first.querySelectorAll('.tb-item')].map((r) => r.dataset.tag), ['TodoTaskForm', 'Badge']);
  const row = h.$('.tb-item[data-tag="TodoTaskForm"]');
  assert.ok(row.classList.contains('tb-proj') && row.title.includes('My.App.Views'), 'the tooltip says where it comes from');
  assert.ok(h.$$('#toolbox-list .tb-section').length > 2, 'the built in sections are still there');
  // double click adds it into the selected panel, with its namespace for the xmlns prefix
  h.d.setSelection(['0']);
  row.dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.type, 'insert');
  assert.strictEqual(op.tag, 'TodoTaskForm');
  assert.strictEqual(op.ns, 'My.App.Views');
  // a built in control has no namespace
  h.$$('.tb-item').find((e) => e.dataset.tag === 'Button').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  assert.strictEqual(h.last('ops').ops[0].ns, undefined);
  // the right click card offers adding it, but not a styled class for a control it knows nothing about
  row.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }));
  assert.strictEqual(h.$('#tool-peek .tp-name').textContent, 'TodoTaskForm');
  assert.strictEqual(h.$('#tool-peek .tp-style'), null);
  h.$('#tool-peek .tp-add').click();
  assert.strictEqual(h.last('ops').ops[0].ns, 'My.App.Views');
  // the list updates when the project changes, and goes away when it has none
  sendControls(h, [PROJECT_CONTROLS[1]]);
  assert.deepStrictEqual(h.$$('.tb-item.tb-proj').map((r) => r.dataset.tag), ['Badge']);
  sendControls(h, []);
  assert.strictEqual(h.$('.tb-item.tb-proj'), null);
  // the section stays, with the button that creates a control
  assert.strictEqual(h.$$('#toolbox-list .tb-section')[0].querySelectorAll('.tb-item').length, 0);
  assert.ok(h.$('#toolbox-list .tb-new'));
});

// ---------------------------------------------------------------- new user control wizard
test('New user control: name it, shape a new model, see the layout, create it', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  h.$('#page-add').click();
  const item = h.$('.page-gallery .pg-card[data-kind="Model"]');
  assert.ok(item, 'the page menu offers it');
  item.click();
  assert.ok(h.$('.cc-modes [data-mode="none"]').classList.contains('on'), 'no model by default');
  h.$('.cc-modes [data-mode="new"]').click();
  assert.strictEqual(h.last('loadFormModels').type, 'loadFormModels', 'the classes of the project are asked for');
  assert.strictEqual(h.$('.cc-name').value, 'MyControl');
  assert.strictEqual(h.$('.cc-mname').value, 'MyControlModel');
  assert.ok(h.$('.cc-hint').textContent.length > 0);
  // the model follows the name until it is edited
  const name = h.$('.cc-name');
  name.value = 'TodoCard';
  name.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.strictEqual(h.$('.cc-mname').value, 'TodoCardModel');
  const mname = h.$('.cc-mname');
  mname.value = 'TodoTask';
  mname.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  name.value = 'TodoCard2';
  name.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.strictEqual(h.$('.cc-mname').value, 'TodoTask', 'an edited model name is kept');
  name.value = 'TodoCard';
  name.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  // the starting layout has a row and a binding for each property
  assert.deepStrictEqual(h.$$('.cc-bind').map((e) => e.textContent), ['{Binding Title}', '{Binding Description}', '{Binding IsCompleted}']);
  assert.ok(h.$('.cc-c-title') && h.$('.cc-c-bool'));
  assert.deepStrictEqual(h.$$('.cc-file-name').map((e) => e.textContent), ['TodoCard.axaml', 'TodoCard.axaml.cs', 'TodoTask.cs']);
  // add, retype and remove properties
  h.$('.cc-add').click();
  const last = h.$$('.cc-pname')[3];
  assert.strictEqual(last.value, 'Property4');
  last.value = 'Cost';
  last.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const ty = h.$$('.cc-ptype')[3];
  ty.value = 'decimal';
  ty.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.ok(h.$$('.cc-bind').map((e) => e.textContent).includes('{Binding Cost}'));
  h.$$('.cc-remove')[1].click();
  assert.deepStrictEqual(h.$$('.cc-pname').map((e) => e.value), ['Title', 'IsCompleted', 'Cost']);
  // a bad name stops it, with the reason
  const bad = h.$$('.cc-pname')[0];
  bad.value = 'my title';
  bad.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.ok(h.$('.cc-create').disabled && h.$('.cc-warn').textContent.includes('my title'));
  bad.value = 'Title';
  bad.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.ok(!h.$('.cc-create').disabled);
  h.$('.cc-create').click();
  eq(h.last('createControl'), { type: 'createControl', name: 'TodoCard', folder: '', model: { mode: 'new', name: 'TodoTask', ns: '', observable: true, props: [{ name: 'Title', type: 'string' }, { name: 'IsCompleted', type: 'bool' }, { name: 'Cost', type: 'decimal' }] } });
  assert.strictEqual(h.$('.cc-dialog'), null, 'closes once it is created');
});

test('New user control: an existing class of the project, or no model at all', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  h.$('#page-add').click();
  h.$('.page-gallery .pg-card[data-kind="Model"]').click();
  sendFormModels(h);
  h.$('.cc-modes [data-mode="existing"]').click();
  assert.deepStrictEqual(h.$$('.cc-models .fm-model').map((b) => b.dataset.name), ['Person', 'TodoTask']);
  assert.strictEqual(h.$('.cc-models .fm-model.on').dataset.name, 'Person', 'the first one is picked');
  assert.deepStrictEqual(h.$$('.cc-bind').map((e) => e.textContent), ['{Binding Name}', '{Binding Email}']);
  assert.ok(h.$('.cc-code').textContent.includes('x:DataType="models:Person"'));
  h.$$('.cc-models .fm-model')[1].click();
  assert.ok(h.$$('.cc-bind').length > 4, 'the properties of the other class');
  assert.deepStrictEqual(h.$$('.cc-file-name').map((e) => e.textContent), ['MyControl.axaml', 'MyControl.axaml.cs'], 'an existing class is not written again');
  h.$('.cc-create').click();
  const msg = h.last('createControl');
  assert.strictEqual(msg.model.mode, 'existing');
  assert.strictEqual(msg.model.name, 'TodoTask');
  assert.strictEqual(msg.model.props, undefined, 'the host reads the properties from the source');
  // no model
  h.$('#page-add').click();
  h.$('.page-gallery .pg-card[data-kind="Model"]').click();
  h.$('.cc-modes [data-mode="none"]').click();
  assert.ok(h.$('.cc-note').textContent.includes('No model'));
  h.$('.cc-create').click();
  eq(h.last('createControl'), { type: 'createControl', name: 'MyControl', folder: '', model: { mode: 'none', name: '', ns: '' } });
});

test('New user control: a name that is taken is refused, the toolbox button opens it, Escape closes it', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'pages', current: 'C:/p/Main.axaml', items: [{ file: 'C:/p/Main.axaml', name: 'Main', kind: 'Window', rel: 'Main.axaml' }, { file: 'C:/p/TodoCard.axaml', name: 'TodoCard', kind: 'UserControl', rel: 'TodoCard.axaml' }] } }));
  h.$('#toolbox-list .tb-new:not(.tb-new-comp)').click();
  assert.ok(h.$('.cc-dialog'), 'the toolbox button opens it');
  const name = h.$('.cc-name');
  name.value = 'TodoCard';
  name.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.ok(h.$('.cc-create').disabled && h.$('.cc-warn').textContent.includes('already exists'));
  // a model class the project already has is refused too
  h.$('.cc-modes [data-mode="new"]').click();
  name.value = 'Fresh';
  name.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const mname = h.$('.cc-mname');
  mname.value = 'Person';
  mname.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  sendFormModels(h);
  assert.ok(h.$('.cc-create').disabled && h.$('.cc-warn').textContent.includes('Person'));
  h.$('.cc-dialog').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(h.$('.cc-dialog'), null);
});

test('New user control: a class that changed since the list was cached is not sent stale', () => {
  const G = require('../out/axaml/formGen');
  const mk = (src) => G.findModels([{ file: 'T.cs', text: src }]).map((m) => Object.assign({}, m, { fields: m.fields.map((f) => Object.assign({}, f, { kinds: G.compatibleKinds(f.kind) })) }));
  const send = (h, items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'formModels', items } }));
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  send(h, mk('namespace Old; public class TodoTask { public string Title { get; set; } = ""; }'));
  h.$('#page-add').click();
  h.$('.page-gallery .pg-card[data-kind="Model"]').click();
  h.$('.cc-modes [data-mode="existing"]').click();
  assert.strictEqual(h.$('.cc-models .fm-model.on').dataset.name, 'TodoTask');
  // the project is read again and the class now lives in another namespace
  send(h, mk('namespace AvaloniaSample; public class TodoTask { public string Title { get; set; } = ""; public bool Done { get; set; } }'));
  assert.strictEqual(h.$('.cc-models .fm-model.on').dataset.name, 'TodoTask', 'still picked');
  h.$('.cc-create').click();
  assert.strictEqual(h.last('createControl').model.ns, 'AvaloniaSample', 'the current namespace, not the cached one');
  // a class that is gone leaves another one picked, never a dead pick
  h.$('#page-add').click();
  h.$('.page-gallery .pg-card[data-kind="Model"]').click();
  h.$('.cc-modes [data-mode="existing"]').click();
  send(h, mk('namespace A; public class Other { public string Name { get; set; } = ""; }'));
  assert.strictEqual(h.$('.cc-models .fm-model.on').dataset.name, 'Other');
});

// ---------------------------------------------------------------- canvas navigation: zoom, fit, pan, hover, breadcrumb
/** Gives the canvas a size and a scroll position jsdom does not have, and a surface that moves with the scroll. */
function fakeCanvas(h, { w = 1000, hgt = 700, left = 40, top = 40 } = {}) {
  const wrap = h.$('#canvas-wrap');
  const surface = h.$('#surface-inner');
  const scroll = { x: 0, y: 0 };
  Object.defineProperty(wrap, 'clientWidth', { value: w, configurable: true });
  Object.defineProperty(wrap, 'clientHeight', { value: hgt, configurable: true });
  Object.defineProperty(wrap, 'scrollLeft', { get: () => scroll.x, set: (v) => { scroll.x = Math.max(0, v); }, configurable: true });
  Object.defineProperty(wrap, 'scrollTop', { get: () => scroll.y, set: (v) => { scroll.y = Math.max(0, v); }, configurable: true });
  // how far there is to scroll: a scroll size set by a test, else room to spare
  Object.defineProperty(wrap, 'scrollWidth', { get: () => scroll.width ?? 5000, configurable: true });
  Object.defineProperty(wrap, 'scrollHeight', { get: () => scroll.height ?? 5000, configurable: true });
  wrap.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: hgt, width: w, height: hgt });
  surface.getBoundingClientRect = () => ({ left: left - scroll.x, top: top - scroll.y, right: 0, bottom: 0, width: 0, height: 0 });
  return { wrap, surface, scroll };
}
const wheel = (h, target, init) => target.dispatchEvent(new h.window.WheelEvent('wheel', Object.assign({ bubbles: true, cancelable: true }, init)));

test('Ctrl+wheel zooms toward the cursor, so the point under it stays put', () => {
  const h = boot();
  h.doc(DOC);
  const { wrap, scroll } = fakeCanvas(h);
  wheel(h, wrap, { ctrlKey: true, deltaY: -100, clientX: 300, clientY: 200 });
  assert.strictEqual(h.$('#zoomlabel').textContent, '125%');
  // the point at 300,200 was 260,160 from the surface corner; at 125% it is 325,200 from it
  assert.strictEqual(Math.round(scroll.x), 65, 'the content under the cursor did not move');
  assert.strictEqual(Math.round(scroll.y), 40);
  // zooming back out returns to where it was
  wheel(h, wrap, { ctrlKey: true, deltaY: 100, clientX: 300, clientY: 200 });
  assert.strictEqual(h.$('#zoomlabel').textContent, '100%');
  assert.strictEqual(Math.round(scroll.x), 0);
  assert.strictEqual(Math.round(scroll.y), 0);
});

test('the wheel steps from a zoom that is between steps without skipping one', () => {
  const h = boot();
  h.doc(DOC);
  const { wrap } = fakeCanvas(h);
  h.d.S.zoom = 1.37;
  wheel(h, wrap, { ctrlKey: true, deltaY: -100, clientX: 10, clientY: 10 });
  assert.strictEqual(h.$('#zoomlabel').textContent, '150%', 'up goes to the next step, not past it');
  h.d.S.zoom = 1.37;
  wheel(h, wrap, { ctrlKey: true, deltaY: 100, clientX: 10, clientY: 10 });
  assert.strictEqual(h.$('#zoomlabel').textContent, '125%');
});

test('Fit puts the whole preview in view, from the zoom menu and with Ctrl+0, and Ctrl+1 is 100%', () => {
  const h = boot();
  h.doc(DOC);
  const { scroll } = fakeCanvas(h, { w: 1000, hgt: 700 });
  scroll.x = 80; scroll.y = 50;
  const z = h.$('#zoomsel');
  assert.ok([...z.options].some((o) => o.value === 'fit'), 'the zoom menu has Fit');
  z.value = 'fit';
  z.dispatchEvent(new h.window.Event('change'));
  // the window is 500 x 300 and the frame sits 40 from the corner: (1000 - 40 - 40) / 500 is the tighter one
  const pct = parseInt(h.$('#zoomlabel').textContent, 10);
  assert.ok(pct >= 180 && pct <= 184, 'fits the width: ' + pct);
  assert.strictEqual(scroll.x, 0);
  assert.strictEqual(scroll.y, 0);
  assert.strictEqual(h.$('#zoomsel').value, String(pct), 'the menu shows the zoom it ended on, not "Fit"');
  assert.ok(h.$('#zoomsel option[data-custom]'), 'a zoom between the steps has an entry of its own');
  const key = (init) => h.window.dispatchEvent(new h.window.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init)));
  key({ key: '1', code: 'Digit1', ctrlKey: true });
  assert.strictEqual(h.$('#zoomlabel').textContent, '100%');
  assert.ok(!h.$('#zoomsel option[data-custom]'), 'the entry goes when it is not needed');
  key({ key: '0', code: 'Digit0', ctrlKey: true });
  assert.strictEqual(parseInt(h.$('#zoomlabel').textContent, 10), pct);
  // a smaller view fits at a smaller zoom
  fakeCanvas(h, { w: 400, hgt: 300 });
  key({ key: '0', code: 'Digit0', ctrlKey: true });
  assert.ok(parseInt(h.$('#zoomlabel').textContent, 10) < 100);
});

test('holding Space pans the canvas with the left button, and letting go stops it', () => {
  const h = boot();
  h.doc(DOC);
  const { wrap, scroll } = fakeCanvas(h);
  scroll.x = 100; scroll.y = 100;
  const win = h.window;
  const btn = h.$('[data-path="0.0"]');
  win.document.body.dispatchEvent(new win.KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
  assert.ok(wrap.classList.contains('space-pan'));
  btn.dispatchEvent(new win.MouseEvent('mousedown', { button: 0, clientX: 200, clientY: 200, bubbles: true, cancelable: true }));
  assert.ok(wrap.classList.contains('panning'));
  win.dispatchEvent(new win.MouseEvent('mousemove', { clientX: 150, clientY: 170, bubbles: true }));
  assert.strictEqual(scroll.x, 150);
  assert.strictEqual(scroll.y, 130);
  win.dispatchEvent(new win.MouseEvent('mouseup', { button: 0, bubbles: true }));
  assert.ok(!wrap.classList.contains('panning'));
  eq(h.d.S.selection, [], 'the click that panned did not select the control under it');
  win.dispatchEvent(new win.KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true }));
  assert.ok(!wrap.classList.contains('space-pan'));
  // without Space the same click selects
  btn.dispatchEvent(new win.MouseEvent('mousedown', { button: 0, clientX: 200, clientY: 200, bubbles: true, cancelable: true }));
  win.dispatchEvent(new win.MouseEvent('mouseup', { button: 0, bubbles: true }));
  eq(h.d.S.selection, ['0.0']);
});

test('Space typed into a field does not start panning', () => {
  const h = boot();
  h.doc(DOC);
  const input = h.$('#pg-search');
  input.dispatchEvent(new h.window.KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
  assert.ok(!h.$('#canvas-wrap').classList.contains('space-pan'));
});

test('hovering a control outlines it and names it, and leaving clears it', () => {
  const h = boot();
  h.doc(DOC);
  assert.strictEqual(h.$('.hover-box'), null);
  const btn = h.$('[data-path="0.0"]');
  btn.dispatchEvent(new h.window.MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 }));
  assert.strictEqual(h.$$('.hover-box').length, 1);
  assert.ok(h.$('.hover-label').textContent.startsWith('go : Button'), h.$('.hover-label').textContent);
  // another control moves it
  h.$('[data-path="0.1.0"]').dispatchEvent(new h.window.MouseEvent('mousemove', { bubbles: true }));
  assert.strictEqual(h.$$('.hover-box').length, 1);
  assert.ok(h.$('.hover-label').textContent.startsWith('TextBlock'));
  // the selected control is not outlined a second time
  h.d.setSelection(['0.1.0']);
  h.$('[data-path="0.1.0"]').dispatchEvent(new h.window.MouseEvent('mousemove', { bubbles: true }));
  assert.strictEqual(h.$('.hover-box'), null);
  // it follows an update of the overlay, and goes with the pointer
  btn.dispatchEvent(new h.window.MouseEvent('mousemove', { bubbles: true }));
  h.d.setSelection(['0.1']);
  assert.strictEqual(h.$$('.hover-box').length, 1, 'still there after the selection changed');
  h.$('#surface-inner').dispatchEvent(new h.window.MouseEvent('mouseleave', { bubbles: false }));
  assert.strictEqual(h.$('.hover-box'), null);
  // not while a button is held (dragging)
  btn.dispatchEvent(new h.window.MouseEvent('mousemove', { bubbles: true, buttons: 1 }));
  assert.strictEqual(h.$('.hover-box'), null);
});

test('the status bar shows the path to the selection and a click selects that parent', () => {
  const h = boot();
  h.doc(DOC);
  const crumbs = () => h.$$('#status-sel .crumb').map((b) => b.textContent);
  eq(crumbs(), ['Window'], 'the root alone when nothing is selected');
  assert.ok(!h.$('#status-sel .crumb.cur'));
  h.d.setSelection(['0.1.0']);
  eq(crumbs(), ['Window', 'Grid', 'StackPanel', 'TextBlock']);
  assert.strictEqual(h.$('#status-sel .crumb.cur').textContent, 'TextBlock');
  h.d.setSelection(['0.0']);
  eq(crumbs(), ['Window', 'Grid', 'Button #go'], 'a named control shows its name');
  h.d.setSelection(['0.1.0']);
  const grid = h.$$('#status-sel .crumb').find((b) => b.textContent === 'Grid');
  grid.click();
  eq(h.d.S.selection, ['0']);
  eq(h.last('selection'), { type: 'selection', paths: ['0'] });
  eq(crumbs(), ['Window', 'Grid']);
  // the root can be picked too
  h.$$('#status-sel .crumb')[0].click();
  eq(h.d.S.selection, ['']);
  // pointing at a part outlines that control on the canvas
  h.d.setSelection(['0.1.0']);
  h.$$('#status-sel .crumb').find((b) => b.textContent === 'StackPanel').dispatchEvent(new h.window.MouseEvent('mouseenter'));
  assert.ok(h.$('.hover-label').textContent.startsWith('StackPanel'));
  h.$$('#status-sel .crumb')[0].dispatchEvent(new h.window.MouseEvent('mouseleave'));
  assert.strictEqual(h.$('.hover-box'), null);
  // several selected: the primary one gives the path, the count is said
  h.d.setSelection(['0.0', '0.1.1']);
  assert.ok(h.$('#status-sel .crumb-size').textContent.startsWith('2 selected'));
});

// ---------------------------------------------------------------- margin and padding overlay
const SPACING_DOC = `<Window xmlns="https://github.com/avaloniaui" Width="500" Height="300">
    <StackPanel>
        <Border Margin="20,10" Padding="16" BorderThickness="2" BorderBrush="Red"><TextBlock Text="a" /></Border>
        <Button Content="plain" />
        <Button Content="m" Margin="-5,4" />
    </StackPanel>
</Window>`;

test('the selected control shows its margin and padding as shaded bands with their sizes', () => {
  const h = boot();
  h.doc(SPACING_DOC);
  assert.strictEqual(h.$('.spacing'), null, 'nothing selected, nothing shaded');
  h.d.setSelection(['0.0']);
  const margin = h.$('.sp-ring.sp-margin');
  const padding = h.$('.sp-ring.sp-padding');
  assert.ok(margin && padding);
  // the control is 0 x 0 in jsdom, so the margin ring is exactly the margin around it
  assert.strictEqual(margin.style.left, '-20px');
  assert.strictEqual(margin.style.top, '-10px');
  assert.strictEqual(margin.style.width, '40px');
  assert.strictEqual(margin.style.height, '20px');
  assert.strictEqual(margin.style.borderTopWidth, '10px');
  assert.strictEqual(margin.style.borderLeftWidth, '20px');
  // the padding sits inside the 2px border
  assert.strictEqual(padding.style.left, '2px');
  assert.strictEqual(padding.style.top, '2px');
  assert.strictEqual(padding.style.borderTopWidth, '16px');
  // the sizes are written on the sides that are thick enough
  const marginLabels = h.$$('.sp-label.sp-margin').map((l) => l.textContent).sort();
  assert.deepStrictEqual(marginLabels, ['20', '20'], 'the 10px top and bottom are too thin for a number, the 20px sides are not');
  assert.ok(h.$$('.sp-label.sp-padding').every((l) => l.textContent === '16'));
  // it is under the selection outline and never catches the pointer
  const kids = [...h.$('.overlay').children].map((c) => c.className.split(' ')[0]);
  assert.ok(kids.indexOf('spacing') < kids.indexOf('sel-box'));
});

test('a control without margin or padding, the root, and negative margins show nothing wrong', () => {
  const h = boot();
  h.doc(SPACING_DOC);
  h.d.setSelection(['0.1']);
  assert.strictEqual(h.$('.spacing'), null, 'a button with neither has no bands');
  h.d.setSelection(['']);
  assert.strictEqual(h.$('.spacing'), null, 'the window itself is not shaded');
  h.d.setSelection(['0.2']);
  const margin = h.$('.sp-ring.sp-margin');
  assert.strictEqual(margin.style.left, '0px', 'a negative side has no band');
  assert.strictEqual(margin.style.top, '-4px');
  assert.strictEqual(h.$('.sp-ring.sp-padding'), null);
});

test('small bands lose their numbers when zoomed out, and the View menu turns the shading off', () => {
  const h = boot();
  h.doc(SPACING_DOC);
  h.d.setSelection(['0.0']);
  const n100 = h.$$('.sp-label').length;
  assert.ok(n100 > 0);
  h.d.S.zoom = 0.5;
  h.d.setSelection(['0.0']);
  assert.ok(h.$$('.sp-label').length < n100, 'a 20px band is 10px at 50%: too thin for its number');
  assert.ok(h.$('.sp-ring.sp-margin'), 'the band itself stays');
  const chk = h.$('#chk-spacing');
  assert.ok(chk.checked);
  chk.checked = false;
  chk.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.strictEqual(h.$('.spacing'), null);
  chk.checked = true;
  chk.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.ok(h.$('.spacing'));
});

// ---------------------------------------------------------------- item type of a list, picked in the designer
const sendProjectControls = (h, items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'projectControls', items } }));
const CARD = { tag: 'TodoTaskCard', ns: 'App.Views', desc: 'UserControl in TodoTaskCard.axaml', file: 'TodoTaskCard.axaml', dataType: 'TodoTask' };

test('a list that does not say what its items are lets you pick the class, and shows each with a project control typed to it', () => {
  const h = boot();
  bindTab(h, '<Window><ListBox ItemsSource="{x:Static local:TodoStore.Tasks}"/></Window>', '0');
  assert.strictEqual(h.last('loadFormModels').type, 'loadFormModels', 'the classes of the project are asked for');
  sendFormModels(h);
  sendProjectControls(h, [CARD, { tag: 'PersonBadge', ns: 'App.Views', desc: '', file: '', dataType: 'Person' }]);
  assert.ok(h.$('.bd-items .bd-note').textContent.includes('bind ItemsSource'), 'still says how it works from a binding');
  assert.strictEqual(h.$('.bd-create'), null, 'nothing to create until a class is picked');
  const type = h.$('.bd-type');
  assert.ok([...type.options].map((o) => o.value).includes('TodoTask'));
  setSel(h, type, 'TodoTask');
  // the control typed to TodoTask is offered, the one for Person is not, and it is the default
  assert.deepStrictEqual([...h.$('.bd-with').options].map((o) => o.value), ['', 'TodoTaskCard']);
  assert.strictEqual(h.$('.bd-with').value, 'TodoTaskCard');
  h.$('.bd-create').click();
  eq(h.last('createItemTemplate'), { type: 'createItemTemplate', path: '0', itemType: 'TodoTask', control: { tag: 'TodoTaskCard', ns: 'App.Views' } });
  // or a TextBlock with a property of the class
  setSel(h, h.$('.bd-with'), '');
  const prop = [...h.$$('.bd-items select')].find((s) => [...s.options].some((o) => o.value === 'Title'));
  assert.ok(prop, 'the properties of the picked class');
  setSel(h, prop, 'Notes');
  h.$('.bd-create-edit').click();
  eq(h.last('createItemTemplate'), { type: 'createItemTemplate', path: '0', itemType: 'TodoTask', prop: 'Notes', edit: true });
  // another class gets the control typed to it
  setSel(h, h.$('.bd-type'), 'Person');
  assert.deepStrictEqual([...h.$('.bd-with').options].map((o) => o.value), ['', 'PersonBadge']);
  h.$('.bd-create').click();
  eq(h.last('createItemTemplate').control, { tag: 'PersonBadge', ns: 'App.Views' });
  // sending the project controls again with none typed to the class leaves the text way only
  sendProjectControls(h, [CARD]);
  setSel(h, h.$('.bd-type'), 'Person');
  assert.strictEqual(h.$('.bd-with'), null);
  h.$('.bd-create').click();
  assert.strictEqual(h.last('createItemTemplate').control, undefined);
});

test('a list with a template can have its item type changed from the designer', () => {
  const h = boot();
  const doc = '<Window xmlns:m="using:App"><ListBox ItemsSource="{x:Static m:S.Tasks}"><ListBox.ItemTemplate><DataTemplate x:DataType="m:Person"><TextBlock Text="{Binding Name}"/></DataTemplate></ListBox.ItemTemplate></ListBox></Window>';
  bindTab(h, doc, '0');
  sendFormModels(h);
  assert.ok(h.$('.bd-items .bd-note').textContent.includes('already has an ItemTemplate'));
  assert.ok(h.$('.bd-pick .bd-note').textContent.includes('Person'), 'says what the template is typed to now');
  assert.strictEqual(h.$('.bd-type').value, 'Person');
  assert.strictEqual(h.$('.bd-settype'), null, 'nothing to change while it is the same');
  setSel(h, h.$('.bd-type'), 'TodoTask');
  assert.strictEqual(h.$('.bd-settype').textContent, 'Use TodoTask as the item type');
  h.$('.bd-settype').click();
  eq(h.last('setItemType'), { type: 'setItemType', path: '0', itemType: 'TodoTask' });
  assert.strictEqual(h.$('.bd-create'), null, 'a template is never created over the one there is');
});

test('the classes arriving after the panel was drawn redraw it', () => {
  const h = boot();
  bindTab(h, '<Window><ListBox/></Window>', '0');
  assert.ok(![...h.$('.bd-type').options].some((o) => o.value === 'TodoTask'), 'only what the page knows before the project is read');
  sendFormModels(h);
  assert.ok([...h.$('.bd-type').options].some((o) => o.value === 'TodoTask'), 'the classes of the project are added');
});

// ---------------------------------------------------------------- design data and user controls drawn where used
const sendTrees = (h, trees) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'projectControls', items: [], trees } }));
const tn = (local, attrs, extra) => Object.assign({ path: '0', tag: local, local, attrs: attrs || {}, propElements: [], locked: [], text: '', children: [], hasPropElements: false }, extra || {});

test('a binding shows the value of the Design.DataContext in scope', () => {
  const h = boot();
  const tree = tn('Window', {}, { path: '', designData: { type: 'TodoTask', values: { Title: 'Buy milk' }, lists: {} }, children: [tn('TextBlock', { Text: '{Binding Title}' }, { path: '0' }), tn('TextBlock', { Text: '{Binding Missing}' }, { path: '1' })] });
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree, errors: [], kind: 'Window', file: 'a.axaml' } }));
  const texts = h.$$('.t-TextBlock').map((e) => e.textContent);
  assert.strictEqual(texts[0], 'Buy milk');
  assert.strictEqual(texts[1], 'Missing', 'an unknown member keeps the usual way an unresolved binding is shown');
});

test('a user control of the project is drawn where it is used, with the data of that place', () => {
  const h = boot();
  const card = tn('UserControl', {}, { path: '', children: [tn('TextBlock', { Text: '{Binding Title}' }, { path: '0' })] });
  const tree = tn('Window', {}, { path: '', designData: { type: 'TodoTask', values: { Title: 'Hello' }, lists: {} }, children: [tn('TodoTaskCard', {}, { path: '0' })] });
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree, errors: [], kind: 'Window', file: 'a.axaml' } }));
  assert.ok(h.$('.t-TodoTaskCard .unk-label'), 'a labelled box until the control is known');
  sendTrees(h, { TodoTaskCard: card });
  assert.strictEqual(h.$('.t-TodoTaskCard .unk-label'), null);
  assert.strictEqual(h.$('.t-TodoTaskCard .t-TextBlock').textContent, 'Hello');
  assert.strictEqual(h.$$('.t-TodoTaskCard [data-path]').length, 0, 'what is drawn inside cannot be selected as part of this page');
  assert.strictEqual(h.$('.t-TodoTaskCard').dataset.path, '0', 'the control itself can');
});

test('a control that contains itself stops after a few levels', () => {
  const h = boot();
  const loop = tn('UserControl', {}, { path: '', children: [tn('Loop', {}, { path: '0' })] });
  h.doc('<Window><Loop/></Window>');
  sendTrees(h, { Loop: loop });
  assert.ok(h.$$('.t-Loop').length >= 1 && h.$$('.t-Loop').length < 12);
});

test('a list shows its sample rows through its ItemTemplate, one control per sample item', () => {
  const h = boot();
  const card = tn('UserControl', {}, { path: '', children: [tn('TextBlock', { Text: '{Binding Title}' }, { path: '0' })] });
  const list = tn('ListBox', { ItemsSource: '{Binding Tasks}' }, { path: '0', itemTemplate: tn('TodoTaskCard', {}, { path: '0.0' }), propElements: ['ItemTemplate'] });
  const rows = [{ type: 'TodoTask', values: { Title: 'One' }, lists: {} }, { type: 'TodoTask', values: { Title: 'Two' }, lists: {} }];
  const tree = tn('Window', {}, { path: '', designData: { type: 'Store', values: {}, lists: { Tasks: rows } }, children: [list] });
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree, errors: [], kind: 'Window', file: 'a.axaml' } }));
  sendTrees(h, { TodoTaskCard: card });
  assert.deepStrictEqual(h.$$('.bound-item.sample .t-TextBlock').map((e) => e.textContent), ['One', 'Two']);
});

test('without sample data a bound list keeps its three placeholders', () => {
  const h = boot();
  h.doc('<Window><ListBox ItemsSource="{Binding Tasks}"/></Window>');
  assert.strictEqual(h.$$('.bound-item').length, 3);
});

test('the Binding tab writes the design data of the selected element', () => {
  const h = boot();
  bindTab(h, '<Window><StackPanel/></Window>', '0');
  sendFormModels(h);
  const dd = h.$('.dd');
  assert.ok(dd, 'a Design data section');
  setSel(h, h.$('.dd-type'), 'TodoTask');
  const inputs = h.$$('.dd-input');
  assert.ok(inputs.length > 0);
  const title = inputs.find((i) => i.getAttribute('aria-label') === 'Title');
  title.value = 'Buy milk';
  h.$('.dd-apply').click();
  const m = h.last('setDesignData');
  assert.strictEqual(m.path, '0');
  assert.strictEqual(m.itemType, 'TodoTask');
  assert.strictEqual(m.values.Title, 'Buy milk');
  assert.strictEqual(h.$('.dd-clear'), null, 'nothing to remove yet');
});

test('existing design data fills the section and can be removed', () => {
  const h = boot();
  const tree = tn('Window', {}, { path: '', designData: { type: 'TodoTask', values: { Title: 'X' }, lists: {} }, children: [] });
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: BIND_INFO } }));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree, errors: [], kind: 'Window', file: 'a.axaml' } }));
  h.d.setSelection(['']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  sendFormModels(h);
  assert.strictEqual(h.$('.dd-type').value, 'TodoTask');
  assert.strictEqual(h.$$('.dd-input').find((i) => i.getAttribute('aria-label') === 'Title').value, 'X');
  h.$('.dd-clear').click();
  eq(h.last('setDesignData'), { type: 'setDesignData', path: '', itemType: '', values: {} });
});

test('a list with a template and a sample object on it, but no ItemsSource, shows that object as an item', () => {
  const h = boot();
  const card = tn('UserControl', {}, { path: '', children: [tn('TextBlock', { Text: '{Binding Title}' }, { path: '0' }), tn('ToggleSwitch', { IsChecked: '{Binding IsComplete, Mode=OneWay}' }, { path: '1' })] });
  const list = tn('ListBox', {}, { path: '0', itemTemplate: tn('TodoTaskCard', {}, { path: '0.0' }), designData: { type: 'TodoTask', values: { Title: 'Do the dishes', IsComplete: 'true' }, lists: {} } });
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree: tn('Window', {}, { path: '', children: [list] }), errors: [], kind: 'Window', file: 'a.axaml' } }));
  sendTrees(h, { TodoTaskCard: card });
  assert.strictEqual(h.$('.bound-item.sample .t-TextBlock').textContent, 'Do the dishes');
  assert.strictEqual(h.$$('.bound-item.sample').length, 1);
});

test('a bound list with several sample objects on it shows one item for each', () => {
  const h = boot();
  const card = tn('UserControl', {}, { path: '', children: [tn('TextBlock', { Text: '{Binding Title}' }, { path: '0' })] });
  const a = { type: 'TodoTask', values: { Title: 'One' }, lists: {} }, b = { type: 'TodoTask', values: { Title: 'Two' }, lists: {} };
  const list = tn('ListBox', { ItemsSource: '{Binding Todos}' }, { path: '0', itemTemplate: tn('TodoTaskCard', {}, { path: '0.0' }), designData: Object.assign({}, a, { items: [a, b] }) });
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', tree: tn('Window', {}, { path: '', children: [list] }), errors: [], kind: 'Window', file: 'a.axaml' } }));
  sendTrees(h, { TodoTaskCard: card });
  assert.deepStrictEqual(h.$$('.bound-item.sample .t-TextBlock').map((e) => e.textContent), ['One', 'Two']);
});

test('the color menu searches resources and named colors, and takes a typed hex value', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.doc('<Window><Border Background="Red"/></Window>');
  h.mouse(h.$('.t-Border'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  h.$('.pg-row[data-prop="Background"] .cm-trigger').click();
  assert.ok(h.$('.cm-pop .cm-named.on').textContent.includes('Red'), 'the current named color is marked');
  const search = h.$('.cm-search-input');
  search.value = 'blue';
  search.dispatchEvent(new h.window.Event('input'));
  const named = h.$$('.cm-pop .cm-named').map((b) => b.dataset.value);
  assert.ok(named.length > 3 && named.every((n) => /blue/i.test(n)), named.join());
  search.value = 'zzzz';
  search.dispatchEvent(new h.window.Event('input'));
  assert.ok(h.$('.cm-pop .cm-empty'));
  search.value = '#12ab34';
  search.dispatchEvent(new h.window.Event('input'));
  h.key('Enter', {}, search);
  assert.strictEqual(h.last('ops').ops[0].changes.Background, '#12AB34');
});

test('the Add colors fields open the color menu with named colors only', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.doc('<Window><Border/></Window>');
  h.d.openBulkDialog();
  h.$('.bk-field .cm-open').click();
  assert.ok(h.$('.cm-pop'));
  assert.strictEqual(h.$$('.cm-pop .cm-res').length, 0, 'a resource is not a color value here');
  h.$$('.cm-pop .cm-named').find((b) => b.dataset.value === 'Tomato').click();
  assert.strictEqual(h.$('.bk-value-input').value, 'Tomato');
  assert.strictEqual(h.$('.cm-pop'), null);
});
test('opening any dropdown shows the styled menu; picking fires change on the select', () => {
  const h = boot();
  h.doc('<Window><Border/></Window>');
  const sel = h.document.createElement('select');
  ['Left', 'Center', 'Right', 'Stretch'].forEach((t) => { const o = h.document.createElement('option'); o.value = t; o.textContent = t; sel.appendChild(o); });
  sel.value = 'Center';
  h.document.body.appendChild(sel);
  let changed = null;
  sel.addEventListener('change', () => { changed = sel.value; });
  h.mouse(sel, 'mousedown');
  assert.ok(h.$('.sm-pop'), 'the menu opens');
  assert.strictEqual(h.$('.sm-pop .cm-search-input'), null, 'a short list has no search box');
  eq(h.$$('.sm-pop .sm-item').map((b) => b.dataset.value), ['Left', 'Center', 'Right', 'Stretch']);
  assert.strictEqual(h.$('.sm-pop .sm-item.on').dataset.value, 'Center');
  h.$$('.sm-pop .sm-item').find((b) => b.dataset.value === 'Right').click();
  assert.strictEqual(changed, 'Right');
  assert.strictEqual(sel.value, 'Right');
  assert.strictEqual(h.$('.sm-pop'), null, 'the menu closes');
  // the keyboard opens it too, and Escape closes it
  h.key('Enter', {}, sel);
  assert.ok(h.$('.sm-pop'));
  h.key('Escape', {}, h.$('.sm-pop .sm-item'));
  assert.strictEqual(h.$('.sm-pop'), null);
  // data-native keeps the browser's menu
  sel.dataset.native = '';
  h.mouse(sel, 'mousedown');
  assert.strictEqual(h.$('.sm-pop'), null);
});

test('a long dropdown gets a search box, and groups keep their headings', () => {
  const h = boot();
  h.doc('<Window><Border/></Window>');
  const sel = h.document.createElement('select');
  const blank = h.document.createElement('option'); blank.value = ''; blank.textContent = 'None'; sel.appendChild(blank);
  for (const [label, items] of [['Fruit', ['Apple', 'Banana', 'Cherry', 'Grape', 'Mango']], ['Veg', ['Carrot', 'Leek', 'Onion', 'Pea']]]) {
    const g = h.document.createElement('optgroup'); g.label = label;
    items.forEach((t) => { const o = h.document.createElement('option'); o.value = t; o.textContent = t; g.appendChild(o); });
    sel.appendChild(g);
  }
  h.document.body.appendChild(sel);
  h.mouse(sel, 'mousedown');
  const search = h.$('.sm-pop .cm-search-input');
  assert.ok(search, 'a search box for ten choices');
  eq(h.$$('.sm-pop .cm-head').map((e) => e.textContent), ['Fruit', 'Veg']);
  search.value = 'an';
  search.dispatchEvent(new h.window.Event('input'));
  eq(h.$$('.sm-pop .sm-item').map((b) => b.dataset.value), ['Banana', 'Mango']);
  h.key('Enter', {}, search);
  assert.strictEqual(sel.value, 'Banana');
});
test('PlaceholderForeground is a color property of text inputs and colors the placeholder on the canvas', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [{ key: 'MutedBrush', kind: 'brush', value: '#8A8F98', source: 'App.axaml' }] } }));
  h.doc('<Window><StackPanel><TextBox PlaceholderText="Search..." PlaceholderForeground="#FF0000"/><ComboBox PlaceholderText="Pick" PlaceholderForeground="{DynamicResource MutedBrush}"/><TextBox Watermark="Old" WatermarkForeground="Blue"/><TextBox Text="Typed" PlaceholderText="x" PlaceholderForeground="#FF0000"/></StackPanel></Window>');
  const hints = h.$$('.inp-text.hint');
  assert.strictEqual(hints.length, 3);
  assert.ok(/rgb\(255, 0, 0\)|#ff0000/i.test(hints[0].style.color), hints[0].style.color);
  assert.ok(/rgb\(138, 143, 152\)|#8a8f98/i.test(hints[1].style.color), 'a resource is followed: ' + hints[1].style.color);
  assert.strictEqual(hints[2].style.color, 'blue', 'the old WatermarkForeground still draws');
  const typed = h.$$('.inp-text').find((s) => s.textContent === 'Typed');
  assert.strictEqual(typed.style.color, '', 'typed text is not drawn as a placeholder');
  // the property grid offers it, with the colour menu
  h.mouse(h.$('.t-TextBox'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const row = h.$('.pg-row[data-prop="PlaceholderForeground"]');
  assert.ok(row, 'TextBox has PlaceholderForeground');
  assert.ok(row.querySelector('.cm-trigger'), 'with the color menu');
});

// ---------------------------------------------------------------- Avalonia 12 pages
const tool = (h, tag) => h.$$('.tb-item').find((e) => e.dataset.tag === tag);

test('a TabbedPage draws its pages as tabs, switches with a click, and adds into the shown page', () => {
  const h = boot();
  h.doc('<TabbedPage xmlns="https://github.com/avaloniaui"><ContentPage Header="Inbox"><StackPanel/></ContentPage><ContentPage Header="Sent"><StackPanel/></ContentPage></TabbedPage>');
  const heads = h.$$('.tabbedpage > .tabstrip > .tabhead');
  eq(heads.map((x) => x.textContent), ['Inbox', 'Sent']);
  assert.ok(heads[0].classList.contains('sel'));
  assert.ok(h.$('.tabbedpage.tabs-top'), 'Auto previews as on desktop, at the top');
  h.mouse(heads[1], 'mousedown');
  eq(h.last('ops').ops, [{ type: 'setProps', paths: [''], changes: { SelectedIndex: '1' } }]);
  // the second tab shown: a control added with the page selected goes into that page
  h.doc('<TabbedPage xmlns="https://github.com/avaloniaui" SelectedIndex="1" TabPlacement="Bottom"><ContentPage Header="Inbox"><StackPanel/></ContentPage><ContentPage Header="Sent"><StackPanel/></ContentPage></TabbedPage>');
  assert.ok(h.$('.tabbedpage.tabs-bottom'));
  assert.ok(h.$$('.tabbedpage > .tabstrip > .tabhead')[1].classList.contains('sel'));
  h.d.setSelection(['']);
  tool(h, 'Button').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.type, 'insert');
  assert.strictEqual(op.parent, '1.0');
});

test('Add Page on a tab adds a ContentPage and shows it', () => {
  const h = boot();
  h.doc('<TabbedPage xmlns="https://github.com/avaloniaui"><ContentPage Header="Tab 1"><StackPanel/></ContentPage><ContentPage Header="Tab 2"/></TabbedPage>');
  h.$('.tabbedpage .t-ContentPage').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === 'Add Page').click();
  const ops = h.last('ops').ops;
  assert.strictEqual(ops[0].type, 'insert');
  assert.strictEqual(ops[0].parent, '');
  assert.match(ops[0].snippet, /<ContentPage Header="Tab 3">/);
  eq(ops[1], { type: 'setProps', paths: [''], changes: { SelectedIndex: '2' } });
});

test('a CarouselPage shows one page with dots that pick the page to edit', () => {
  const h = boot();
  h.doc('<CarouselPage xmlns="https://github.com/avaloniaui"><ContentPage Header="Welcome"><TextBlock Text="first"/></ContentPage><ContentPage Header="Sign in"><TextBlock Text="second"/></ContentPage></CarouselPage>');
  const pips = h.$$('.cp-pips .cp-pip');
  assert.strictEqual(pips.length, 2);
  assert.ok(pips[0].classList.contains('sel'));
  eq(h.$$('.carouselpage .t-TextBlock').map((e) => e.textContent), ['first']);
  h.mouse(pips[1], 'mousedown');
  eq(h.last('ops').ops, [{ type: 'setProps', paths: [''], changes: { SelectedIndex: '1' } }]);
});

test('a DrawerPage hides a closed drawer, and its menu button opens it in the designer without editing the file', () => {
  const h = boot();
  const DRAWER = '<DrawerPage xmlns="https://github.com/avaloniaui" DrawerHeader="Menu" DrawerFooter="v1"><DrawerPage.Drawer><StackPanel><Button Content="Home"/></StackPanel></DrawerPage.Drawer><ContentPage Header="Home"><StackPanel/></ContentPage></DrawerPage>';
  h.doc(DRAWER);
  assert.ok(h.$('.drawerpage > .dp-drawer.dp-closed'));
  const before = h.all('ops').length;
  h.mouse(h.$('.dp-toggle'), 'mousedown');
  assert.strictEqual(h.all('ops').length, before, 'opening it in the designer writes nothing');
  const drawer = h.$('.drawerpage > .dp-drawer');
  assert.ok(!drawer.classList.contains('dp-closed'));
  assert.ok(drawer.classList.contains('dp-overlay'), 'Overlay is the default layout');
  assert.strictEqual(drawer.style.width, '320px');
  assert.strictEqual(h.$('.dp-header').textContent, 'Menu');
  assert.strictEqual(h.$('.dp-footer').textContent, 'v1');
  assert.ok(h.$('.dp-backdrop'));
  assert.strictEqual(drawer.dataset.slot, 'pane');
  // a control in the drawer can be selected
  const btn = h.$('.dp-drawer .t-Button');
  h.mouse(btn, 'mousedown');
  h.mouse(h.window, 'mouseup');
  eq(h.d.S.selection, [btn.dataset.path]);
  // it stays open across a refresh, and the button closes it again
  h.doc(DRAWER);
  assert.ok(!h.$('.drawerpage > .dp-drawer').classList.contains('dp-closed'));
  h.mouse(h.$('.dp-toggle'), 'mousedown');
  assert.ok(h.$('.drawerpage > .dp-drawer.dp-closed'));
  // a control added with the DrawerPage selected goes into the main page, not beside it
  h.d.setSelection(['']);
  tool(h, 'Button').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  assert.strictEqual(h.last('ops').ops[0].parent, '1.0');
});

test('DrawerPage layouts: Split sits beside the page, Compact keeps a strip, Bottom and Locked are drawn', () => {
  const h = boot();
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui" IsOpen="True" DrawerLayoutBehavior="Split" DrawerLength="200"><ContentPage/></DrawerPage>');
  let d = h.$('.drawerpage > .dp-drawer');
  assert.ok(!d.classList.contains('dp-overlay'));
  assert.strictEqual(d.style.width, '200px');
  assert.ok(!h.$('.dp-backdrop'));
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui" DrawerLayoutBehavior="CompactInline" CompactDrawerLength="56"><ContentPage/></DrawerPage>');
  d = h.$('.drawerpage > .dp-drawer');
  assert.ok(!d.classList.contains('dp-closed'));
  assert.strictEqual(d.style.width, '56px');
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui" DrawerPlacement="Bottom" DrawerBehavior="Locked" DrawerLength="150"><ContentPage/></DrawerPage>');
  assert.ok(h.$('.drawerpage.dp-bottom'));
  assert.strictEqual(h.$('.drawerpage > .dp-drawer').style.height, '150px');
  assert.ok(!h.$('.dp-toggle'), 'a locked drawer has no menu button');
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui" IsOpen="True" DrawerBehavior="Disabled"><ContentPage/></DrawerPage>');
  assert.ok(h.$('.drawerpage > .dp-drawer.dp-closed'));
});

test('a NavigationPage inside a tab draws the bar of its page', () => {
  const h = boot();
  h.doc('<TabbedPage xmlns="https://github.com/avaloniaui"><NavigationPage Header="Mail"><ContentPage Header="Inbox"><StackPanel/></ContentPage></NavigationPage></TabbedPage>');
  eq(h.$$('.tabbedpage > .tabstrip > .tabhead').map((x) => x.textContent), ['Mail']);
  assert.strictEqual(h.$('.navpage > .navbar .nav-title').textContent, 'Inbox');
  // adding goes through the NavigationPage into its page
  h.d.setSelection(['']);
  tool(h, 'Button').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  assert.strictEqual(h.last('ops').ops[0].parent, '0.0.0');
});

// ---------------------------------------------------------------- controls tree
const treeRows = (h) => h.$$('#tree-list .tr-row');
const treeRow = (h, path) => h.$('#tree-list .tr-row[data-node="' + path + '"]');
const menuItems = (h) => h.$$('#ctxmenu .ctx-item').map((e) => e.firstChild.textContent);
const clickMenu = (h, label) => h.$$('#ctxmenu .ctx-item').find((e) => e.firstChild.textContent === label).click();
const rightClick = (h, target) => target.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
const pickControl = (h, query) => {
  const s = h.$('#add-picker .ap-search');
  s.value = query;
  s.dispatchEvent(new h.window.Event('input'));
  s.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
};

test('the Controls tree lists every control and selects with the canvas both ways', () => {
  const h = boot();
  h.doc(DOC);
  h.$('#rail .rail-btn[data-side="tree"]').click();
  assert.ok(!h.$('#side-tree').hidden);
  assert.ok(h.$('#toolbox').hidden);
  eq(treeRows(h).map((r) => r.dataset.node), ['', '0', '0.0', '0.1', '0.1.0', '0.1.1']);
  eq(treeRows(h).map((r) => r.querySelector('.tr-type').textContent), ['Window', 'Grid', 'Button', 'StackPanel', 'TextBlock', 'CheckBox']);
  assert.strictEqual(treeRow(h, '0.0').querySelector('.tr-hint').textContent, '#go');
  assert.strictEqual(treeRow(h, '0.1.0').querySelector('.tr-hint').textContent, '"hello"');
  // a row selects its control
  treeRow(h, '0.1').click();
  eq(h.d.S.selection, ['0.1']);
  assert.ok(treeRow(h, '0.1').classList.contains('sel'));
  // the canvas selects the row
  h.mouse(h.$('.t-CheckBox'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  assert.ok(treeRow(h, '0.1.1').classList.contains('sel'));
  assert.ok(!treeRow(h, '0.1').classList.contains('sel'));
  // ctrl adds to the selection
  treeRow(h, '0.0').dispatchEvent(new h.window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
  eq(h.d.S.selection, ['0.1.1', '0.0']);
});

test('right-click in the tree adds a control inside, before or after, picked by search', () => {
  const h = boot();
  h.doc(DOC);
  h.$('#rail .rail-btn[data-side="tree"]').click();
  rightClick(h, treeRow(h, '0.1'));
  const items = menuItems(h);
  assert.ok(items.includes('Add Control Inside...') && items.includes('Add Control Before...') && items.includes('Add Control After...'), items.join());
  clickMenu(h, 'Add Control Inside...');
  assert.ok(h.$('#add-picker'));
  assert.strictEqual(h.$('#add-picker .ap-title').textContent, 'Add inside StackPanel');
  assert.ok(h.$$('#add-picker .ap-item').length > 20, 'every toolbox control is offered');
  pickControl(h, 'butt');
  assert.ok(!h.$('#add-picker'), 'picking closes it');
  eq(h.last('ops').ops, [{ type: 'insert', parent: '0.1', tag: 'Button', attrs: {} }]);
  // before and after go into the parent at the control's place
  rightClick(h, treeRow(h, '0.1.1'));
  clickMenu(h, 'Add Control Before...');
  pickControl(h, 'TextBox');
  eq(h.last('ops').ops, [{ type: 'insert', parent: '0.1', tag: 'TextBox', attrs: {}, index: 1 }]);
  rightClick(h, treeRow(h, '0.1.1'));
  clickMenu(h, 'Add Control After...');
  pickControl(h, 'Slider');
  eq(h.last('ops').ops, [{ type: 'insert', parent: '0.1', tag: 'Slider', attrs: {}, index: 2 }]);
  // in a Grid a control that is not stretched by default is stretched, as a drop there does
  rightClick(h, treeRow(h, '0'));
  clickMenu(h, 'Add Control Inside...');
  pickControl(h, 'Button');
  eq(h.last('ops').ops[0].attrs, { HorizontalAlignment: 'Stretch' });
});

test('the picker: arrow keys move, a click picks, Escape and a click outside close it', () => {
  const h = boot();
  h.doc(DOC);
  h.$('#rail .rail-btn[data-side="tree"]').click();
  rightClick(h, treeRow(h, '0.1'));
  clickMenu(h, 'Add Control Inside...');
  const s = h.$('#add-picker .ap-search');
  s.value = 'button';
  s.dispatchEvent(new h.window.Event('input'));
  const names = h.$$('#add-picker .ap-item').map((r) => r.dataset.tag);
  assert.strictEqual(names[0], 'Button', 'a name that starts with the search comes first');
  assert.ok(names.indexOf('RadioButton') > 0 && names.length > 2);
  s.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.ok(h.$$('#add-picker .ap-item')[1].classList.contains('active'));
  s.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(!h.$('#add-picker'));
  const before = h.all('ops').length;
  rightClick(h, treeRow(h, '0.1'));
  clickMenu(h, 'Add Control Inside...');
  h.mouse(h.document.body, 'mousedown');
  assert.ok(!h.$('#add-picker'));
  assert.strictEqual(h.all('ops').length, before, 'closing adds nothing');
  rightClick(h, treeRow(h, '0.1'));
  clickMenu(h, 'Add Control Inside...');
  h.mouse(h.$$('#add-picker .ap-item').find((r) => r.dataset.tag === 'ToggleSwitch'), 'mousedown');
  eq(h.last('ops').ops[0].tag, 'ToggleSwitch');
});

test('the tree only offers places that can take a control', () => {
  const h = boot();
  h.doc('<Window xmlns="https://github.com/avaloniaui"><StackPanel><Border><TextBlock Text="in"/></Border><Button Content="b"/></StackPanel></Window>');
  h.$('#rail .rail-btn[data-side="tree"]').click();
  // a Border that already has its child takes no other; controls go beside it
  rightClick(h, treeRow(h, '0.0'));
  let items = menuItems(h);
  assert.ok(!items.includes('Add Control Inside...'));
  assert.ok(items.includes('Add Control Before...') && items.includes('Add Control After...'));
  // the only child of a Border has no place beside it, and a TextBlock holds no controls
  rightClick(h, treeRow(h, '0.0.0'));
  items = menuItems(h);
  assert.ok(!items.some((i) => i.startsWith('Add Control')), items.join());
  assert.ok(items.includes('TextBlock cannot hold another control'));
  // the Window already has its content
  rightClick(h, treeRow(h, ''));
  items = menuItems(h);
  assert.ok(!items.some((i) => i.startsWith('Add Control')));
  assert.ok(!items.includes('Delete'), 'the root cannot be deleted');
});

test('the tree shows a drawer and can add to it', () => {
  const h = boot();
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui"><ContentPage Header="Home"/></DrawerPage>');
  h.$('#rail .rail-btn[data-side="tree"]').click();
  rightClick(h, treeRow(h, ''));
  clickMenu(h, 'Add Control to Drawer...');
  pickControl(h, 'StackPanel');
  eq(h.last('ops').ops, [{ type: 'insert', parent: '', tag: 'StackPanel', attrs: {}, slot: 'pane' }]);
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui"><DrawerPage.Drawer><StackPanel/></DrawerPage.Drawer><ContentPage Header="Home"/></DrawerPage>');
  const rows = treeRows(h);
  eq(rows.map((r) => r.querySelector('.tr-type').textContent), ['DrawerPage', 'StackPanel', 'ContentPage']);
  assert.strictEqual(rows[1].querySelector('.tr-slot').textContent, 'Drawer');
  rightClick(h, treeRow(h, ''));
  assert.ok(!menuItems(h).includes('Add Control to Drawer...'), 'the drawer holds one control');
});

test('tree rows collapse, and selecting a hidden control opens its parents', () => {
  const h = boot();
  h.doc(DOC);
  h.$('#rail .rail-btn[data-side="tree"]').click();
  treeRow(h, '0.1').querySelector('.tr-caret').click();
  assert.ok(!treeRow(h, '0.1.0'), 'children are hidden');
  assert.strictEqual(treeRow(h, '0.1').querySelector('.tr-caret').textContent, '▸');
  h.d.setSelection(['0.1.1']);
  assert.ok(treeRow(h, '0.1.1'), 'the selected control is shown');
  assert.ok(treeRow(h, '0.1.1').classList.contains('sel'));
  rightClick(h, treeRow(h, '0'));
  clickMenu(h, 'Collapse All');
  eq(treeRows(h).map((r) => r.dataset.node), ['', '0']);
  rightClick(h, treeRow(h, '0'));
  clickMenu(h, 'Expand All');
  assert.strictEqual(treeRows(h).length, 6);
});

test('the canvas context menu can add a control inside a container its child fills', () => {
  const h = boot();
  h.doc('<Window xmlns="https://github.com/avaloniaui"><StackPanel><Button Content="only"/></StackPanel></Window>');
  rightClick(h, h.$('.t-StackPanel'));
  assert.ok(menuItems(h).includes('Add Control Inside...'));
  clickMenu(h, 'Add Control Inside...');
  pickControl(h, 'TextBlock');
  eq(h.last('ops').ops, [{ type: 'insert', parent: '0', tag: 'TextBlock', attrs: {} }]);
});

test('right-click on the control picker, the breadcrumb or below the tree rows shows the Add Control menu', () => {
  const h = boot();
  h.doc(DOC);
  // the picker at the top of Properties acts on the control it shows
  h.d.setSelection(['0.1']);
  const ev = new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 });
  h.$('#outline').dispatchEvent(ev);
  assert.ok(ev.defaultPrevented, 'the browser menu (Cut, Copy, Paste) is not shown');
  let items = menuItems(h);
  assert.ok(items.includes('Add Control Inside...') && items.includes('Add Control After...'), items.join());
  clickMenu(h, 'Add Control Inside...');
  assert.strictEqual(h.$('#add-picker .ap-title').textContent, 'Add inside StackPanel');
  pickControl(h, 'Button');
  eq(h.last('ops').ops[0].parent, '0.1');
  // a part of the breadcrumb acts on that control
  const crumbs = h.$$('#status-sel .crumb');
  rightClick(h, crumbs.find((b) => b.dataset.path === '0'));
  eq(h.d.S.selection, ['0']);
  assert.ok(menuItems(h).includes('Add Control Inside...'));
  // the empty part of the tree acts on the selection
  h.$('#rail .rail-btn[data-side="tree"]').click();
  rightClick(h, h.$('#tree-list'));
  assert.ok(menuItems(h).includes('Add Control Inside...'));
});

// ---------------------------------------------------------------- preview size bar
const frameSize = designSizeOf;
const sizeBtn = (h, size) => h.$('#sizebar .sb-btn[data-size="' + size + '"]');
const dragGrip = (h, dir, dx, dy) => {
  h.mouse(h.$('.win-grip.grip-' + dir), 'mousedown', { clientX: 0, clientY: 0 });
  h.window.dispatchEvent(new h.window.MouseEvent('mousemove', { bubbles: true, clientX: dx, clientY: dy }));
};

test('the size bar previews Phone, Tablet and Desktop without changing the file', () => {
  const h = boot();
  h.doc(DOC);
  assert.ok(sizeBtn(h, 'file').classList.contains('on'));
  eq(frameSize(h), ['500px', '300px']);
  assert.strictEqual(h.$('#size-readout').textContent, '500 x 300');
  const before = h.all('ops').length;
  sizeBtn(h, 'phone').click();
  eq(frameSize(h), ['390px', '844px']);
  assert.ok(sizeBtn(h, 'phone').classList.contains('on'));
  assert.strictEqual(sizeBtn(h, 'phone').getAttribute('aria-pressed'), 'true');
  assert.ok(!sizeBtn(h, 'file').classList.contains('on'));
  assert.strictEqual(h.$('#size-readout').textContent, '390 x 844 (preview only)');
  assert.strictEqual(h.$('#size-w').value, '390');
  sizeBtn(h, 'tablet').click();
  eq(frameSize(h), ['768px', '1024px']);
  sizeBtn(h, 'desktop').click();
  eq(frameSize(h), ['1280px', '800px']);
  assert.strictEqual(h.all('ops').length, before, 'nothing is written to the file');
  // an edit of the file keeps the preview size
  h.doc(DOC.replace('Width="500"', 'Width="520"'));
  eq(frameSize(h), ['1280px', '800px']);
  // back to the size of the file
  sizeBtn(h, 'file').click();
  eq(frameSize(h), ['520px', '300px']);
  assert.strictEqual(h.$('#size-readout').textContent, '520 x 300');
  eq(h.d.S.preview, null);
});

test('a width typed in the size bar previews at that width with the height of the file', () => {
  const h = boot();
  h.doc(DOC);
  const inp = h.$('#size-w');
  inp.value = '600';
  inp.dispatchEvent(new h.window.Event('change'));
  eq(frameSize(h), ['600px', '300px']);
  assert.ok(inp.classList.contains('on'));
  assert.ok(!h.$$('#sizebar .sb-btn').some((b) => b.classList.contains('on')), 'no preset is marked');
  // out of range is clamped, and nonsense puts the shown width back
  inp.value = '20';
  inp.dispatchEvent(new h.window.Event('change'));
  eq(frameSize(h), ['100px', '300px']);
  inp.value = '';
  inp.dispatchEvent(new h.window.Event('change'));
  assert.strictEqual(inp.value, '100');
});

test('dragging a grip shows the live size, and with a preview size it sizes the preview only', () => {
  const h = boot();
  h.doc(DOC);
  // the size of the file: the grip sets Width, as before
  dragGrip(h, 'e', 320, 0);
  assert.ok(h.$('#size-readout').classList.contains('live'));
  assert.match(h.$('#size-readout').textContent, /^320 x \d+$/);
  assert.strictEqual(h.$('#size-w').value, '320');
  h.mouse(h.window, 'mouseup');
  eq(h.last('ops').ops, [{ type: 'setProps', paths: [''], changes: { Width: '320' } }]);
  assert.ok(!h.$('#size-readout').classList.contains('live'));
  // a preview size: the grip changes the preview, not the file
  sizeBtn(h, 'phone').click();
  const before = h.all('ops').length;
  dragGrip(h, 'e', 480, 0);
  h.mouse(h.window, 'mouseup');
  assert.strictEqual(h.all('ops').length, before, 'nothing is written to the file');
  eq(h.d.S.preview, { kind: 'custom', w: 480 });
  assert.strictEqual(designSizeOf(h)[0], '480px');
  assert.ok(h.$('#size-w').classList.contains('on'));
});

test('the item template editor has no size bar', () => {
  const h = boot();
  templateDoc(h, '<StackPanel/>');
  assert.ok(h.$('#sizebar').hidden);
});

test('the middle button pans with no edge: past where the canvas scrolls it moves the preview, and makes room', () => {
  const h = boot();
  h.doc(DOC);
  const { wrap, surface, scroll } = fakeCanvas(h);
  scroll.width = 1000; // no room to scroll at first
  scroll.height = 700;
  const drag = (x0, y0, x1, y1) => {
    h.mouse(h.$('.t-Button'), 'mousedown', { button: 1, clientX: x0, clientY: y0 });
    h.mouse(h.window, 'mousemove', { clientX: x1, clientY: y1 });
    h.mouse(h.window, 'mouseup', { button: 1, clientX: x1, clientY: y1 });
  };
  // right and down from the top left corner: the preview itself moves away from the corner
  drag(100, 100, 250, 180);
  eq(h.d.S.framePos, { x: 190, y: 120 });
  assert.strictEqual(surface.style.left, '190px');
  assert.strictEqual(surface.style.top, '120px');
  eq([scroll.x, scroll.y], [0, 0]);
  // left and up, further than it came: back to the corner, then on by scrolling into room made for it
  drag(400, 400, 0, 100);
  eq(h.d.S.framePos, { x: 0, y: 24 }, 'the preview stops at the corner (below the label strip)');
  eq([scroll.x, scroll.y], [210, 204]);
  assert.ok(parseInt(h.$('#zoomer').style.width, 10) >= 210 + 1000, 'the canvas grew so it can scroll there');
  // and back again: it scrolls first
  drag(0, 0, 50, 40);
  eq([scroll.x, scroll.y], [160, 164]);
  eq(h.d.S.framePos, { x: 0, y: 24 });
  eq(h.d.S.selection, [], 'panning never selects');
  assert.ok(!wrap.classList.contains('panning'));
  // double-clicking the title bar puts the preview back and drops the extra room
  h.$('.titlebar').dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  eq(h.d.S.framePos, { x: 40, y: 40 });
  eq(h.d.S.panRoom, { w: 0, h: 0 });
});

// ---------------------------------------------------------------- size rules (edit for one size only)
const SR = require('../out/axaml/responsive');
const { parseAxaml: parseSR } = require('../out/axaml/parser');
const PLANS = `<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="A.Plans" Width="1280" Height="800">
    <Grid>
        <TextBlock Text="Choose a plan" />
        <StackPanel x:Name="cards" Orientation="Horizontal" Spacing="12">
            <Border />
        </StackPanel>
    </Grid>
</UserControl>`;
const docSR = (h, text, extra) => h.doc(text, Object.assign({ sizeRules: SR.readSizeRules(parseSR(text).root), kind: 'UserControl' }, extra || {}));
const pick = (h, prop, value) => {
  const inp = h.$('.pg-row[data-prop="' + prop + '"] .pg-input');
  inp.value = value;
  inp.dispatchEvent(new h.window.Event('change', { bubbles: true }));
};

test('previewing at Phone does not change where edits go until Edit for Phone only is on', () => {
  const h = boot();
  h.init();
  docSR(h, PLANS, { selectPath: '0.1' });
  assert.ok(h.$('#size-edit').hidden, 'no toggle at a Desktop width');
  sizeBtn(h, 'phone').click();
  const eb = h.$('#size-edit');
  assert.ok(!eb.hidden);
  assert.strictEqual(eb.textContent, 'Edit for Phone only');
  assert.strictEqual(eb.getAttribute('aria-pressed'), 'false');
  assert.match(h.$('#size-badge .sz-note').textContent, /apply to every size/);
  pick(h, 'Orientation', 'Vertical');
  eq(h.last('ops').ops, [{ type: 'setProps', paths: ['0.1'], changes: { Orientation: 'Vertical' } }]);
  assert.strictEqual(h.all('setSizeProps').length, 0);
  // opt in
  eb.click();
  assert.strictEqual(eb.getAttribute('aria-pressed'), 'true');
  assert.ok(h.document.body.classList.contains('size-editing'));
  assert.strictEqual(h.$('#size-badge .sz-title').textContent, 'Editing for Phone only');
  const opsBefore = h.all('ops').length;
  pick(h, 'Orientation', 'Vertical');
  const m = h.last('setSizeProps');
  eq({ paths: m.paths, range: m.range, changes: m.changes, ops: m.ops }, { paths: ['0.1'], range: 'phone', changes: { Orientation: 'Vertical' }, ops: [] });
  assert.strictEqual(h.all('ops').length, opsBefore, 'nothing else is sent');
  // the badge's Done turns it off again
  h.$('#size-badge .sz-toggle').click();
  assert.strictEqual(eb.getAttribute('aria-pressed'), 'false');
  assert.ok(!h.document.body.classList.contains('size-editing'));
});

test('leaving the size turns Edit for one size off', () => {
  const h = boot();
  h.init();
  docSR(h, PLANS, { selectPath: '0.1' });
  sizeBtn(h, 'phone').click();
  h.$('#size-edit').click();
  sizeBtn(h, 'tablet').click();
  assert.strictEqual(h.$('#size-edit').textContent, 'Edit for Tablet only');
  assert.strictEqual(h.$('#size-edit').getAttribute('aria-pressed'), 'false');
  sizeBtn(h, 'desktop').click();
  assert.ok(h.$('#size-edit').hidden);
  assert.ok(h.$('#size-badge').hidden);
});

test('the canvas and panel show the values for the preview width, with dots and Reset', () => {
  let text = SR.setSizeProps(PLANS, ['0.1'], 'phone', { Orientation: 'Vertical' }).text;
  text = SR.setSizeProps(text, ['1.1'], 'tablet', { Spacing: '4' }).text;
  const h = boot();
  h.init();
  docSR(h, text, { selectPath: '1.1' });
  const val = (p) => h.$('.pg-row[data-prop="' + p + '"] .pg-input').value;
  const dot = (p) => h.$('.pg-row[data-prop="' + p + '"]').classList.contains('size-own');
  // Desktop: the base values, no dots
  assert.strictEqual(val('Orientation'), 'Horizontal');
  assert.strictEqual(val('Spacing'), '12');
  assert.ok(!dot('Orientation'));
  // Tablet: its Spacing, and the dot on it
  sizeBtn(h, 'tablet').click();
  assert.strictEqual(val('Orientation'), 'Horizontal');
  assert.strictEqual(val('Spacing'), '4');
  assert.ok(dot('Spacing') && !dot('Orientation'));
  // Phone: its Orientation, and Tablet's Spacing carries down
  sizeBtn(h, 'phone').click();
  assert.strictEqual(val('Orientation'), 'Vertical');
  assert.strictEqual(val('Spacing'), '4');
  assert.ok(dot('Orientation') && !dot('Spacing'));
  assert.match(h.$('#size-badge .sz-note').textContent, /marked with a dot/);
  // the tree marks the control
  h.$('.rail-btn[data-side="tree"]').click();
  assert.ok(h.$('.tr-row[data-node="1.1"]').classList.contains('size-own'));
  assert.ok(!h.$('.tr-row[data-node="1.0"]').classList.contains('size-own'));
  // Reset for Phone
  const reset = h.$('#size-badge .sz-reset');
  assert.strictEqual(reset.textContent, 'Reset for Phone');
  reset.click();
  const m = h.last('setSizeProps');
  eq({ paths: m.paths, range: m.range, changes: m.changes }, { paths: ['1.1'], range: 'phone', changes: { Orientation: null } });
});

test('while editing for one size, the page itself and names still change for every size', () => {
  const h = boot();
  h.init();
  docSR(h, PLANS, { selectPath: '' });
  sizeBtn(h, 'phone').click();
  h.$('#size-edit').click();
  assert.match(h.$('#size-badge .sz-note').textContent, /same at every size/);
  h.d.setProps(['', '0.1'], { Opacity: '0.5', Name: 'x' });
  const m = h.last('setSizeProps');
  eq(m.paths, ['0.1']);
  eq(m.changes, { Opacity: '0.5' });
  eq(m.ops, [{ type: 'setProps', paths: [''], changes: { Opacity: '0.5' } }, { type: 'setProps', paths: ['', '0.1'], changes: { Name: 'x' } }]);
});

test('Grid rows cannot be edited for one size, and a rule for them is flagged', () => {
  const GRIDDOC = `<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="A.G" Width="1280" Height="800" Container.Name="page" Container.Sizing="Width">
    <UserControl.Styles>
        <ContainerQuery Name="page" Query="max-width:599">
            <Style Selector="Grid#grid">
                <Setter Property="RowDefinitions" Value="40,*" />
            </Style>
        </ContainerQuery>
    </UserControl.Styles>
    <Grid x:Name="grid" RowDefinitions="*">
        <Button x:Name="button1" />
    </Grid>
</UserControl>`;
  const h = boot();
  h.init();
  docSR(h, GRIDDOC, { selectPath: '1' });
  sizeBtn(h, 'phone').click();
  assert.ok(h.$('.pg-row[data-prop="RowDefinitions"]').classList.contains('size-bad'));
  assert.match(h.$('#size-badge .sz-bad').textContent, /RowDefinitions cannot be set by a style/);
  h.$('#size-edit').click();
  const before = h.sent.length;
  h.d.setProps(['1'], { RowDefinitions: '60,*' });
  assert.strictEqual(h.sent.length, before, 'nothing is sent');
  assert.match(h.$('#toast').textContent, /RowDefinitions cannot differ by size/);
  // Reset still removes it
  h.$('#size-badge .sz-reset').click();
  eq(h.last('setSizeProps').changes, { RowDefinitions: null });
});

test('a Button takes the Fluent alignment (Left, Center) and a hidden control is marked to take no space', () => {
  const h = boot();
  h.init();
  h.doc(`<Window xmlns="https://github.com/avaloniaui" x:Class="A.W" Width="480" Height="360">
    <Grid RowDefinitions="60,*">
        <DockPanel>
            <Button Content="Add" DockPanel.Dock="Right" IsVisible="False" />
            <TextBox />
        </DockPanel>
        <Button Content="Go" Grid.Row="1" />
    </Grid>
</Window>`);
  const docked = h.$('[data-path="0.0.0"]');
  assert.strictEqual(docked.style.alignSelf, 'center', 'centered across the dock, not stretched to the row');
  assert.ok(docked.classList.contains('hidden-ctl'));
  const inGrid = h.$('[data-path="0.1"]');
  assert.strictEqual(inGrid.style.alignSelf, 'center');
  assert.strictEqual(inGrid.style.justifySelf, 'start');
  const { propsFor } = require('../out/axaml/catalog');
  assert.strictEqual(propsFor('Button').find((p) => p.name === 'VerticalAlignment').default, 'Center');
  assert.strictEqual(propsFor('Button').find((p) => p.name === 'HorizontalAlignment').default, 'Left');
  assert.strictEqual(propsFor('Border').find((p) => p.name === 'VerticalAlignment').default, 'Stretch');
});

test('layout rules measured against Avalonia: fixed sizes center, caps fill, pickers and Viewbox', () => {
  const h = boot();
  h.init();
  h.doc(`<UserControl xmlns="https://github.com/avaloniaui" x:Class="A.F" Width="400" Height="300">
    <StackPanel>
        <Border x:Name="fixed" Width="100" Height="20" />
        <Border x:Name="capped" MaxWidth="500" Height="20" Margin="10,0,30,0" />
        <DatePicker x:Name="date" />
        <Label x:Name="lbl" Content="Hi" />
        <ScrollViewer x:Name="sv"><StackPanel /></ScrollViewer>
        <Viewbox x:Name="vb" Stretch="Fill"><Button Content="x" /></Viewbox>
    </StackPanel>
</UserControl>`, { kind: 'UserControl' });
  const at = (i) => h.$('[data-path="0.' + i + '"]');
  // a fixed Width with Stretch is centered across the StackPanel
  assert.strictEqual(at(0).style.alignSelf, 'center');
  assert.strictEqual(at(0).dataset.w, '1');
  // only a MaxWidth: fills the width less the margins, centered
  assert.strictEqual(at(1).style.alignSelf, 'center');
  assert.strictEqual(at(1).style.width, 'calc(100% - 40px)');
  // the Fluent pickers sit at the left
  assert.strictEqual(at(2).style.alignSelf, 'flex-start');
  assert.ok(at(3).classList.contains('label'));
  assert.ok(at(4).classList.contains('scrollv'));
  assert.ok(at(5).classList.contains('viewbox'));
  assert.strictEqual(at(5).dataset.stretch, 'Fill');
  // the frame is the client area plus its border; a UserControl has no title bar
  eq([h.$('.win').style.width, h.$('.win').dataset.chromeH], ['402px', '2']);
});

test('a styled class can drop the default look, and the canvas draws it bare', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="plain"/></Window>');
  const res = (setters) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.plain', kind: 'style', value: '', source: 'Styles.axaml', setters },
  ] } }));
  res([{ property: 'Foreground', value: 'Red' }]);
  h.d.setSelection(['0']);
  let dlg = openClassEditor(h);
  dlg.querySelector('.class-default').click();
  assert.ok(h.$('.class-dialog').textContent.includes('Fluent theme draws'), 'the Default look page explains what the theme draws');
  h.$('.class-dialog .class-bare-go').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'Styles.axaml', selector: 'Button.plain', bare: true });
  assert.ok(!h.$('.ctl[data-path="0"]').classList.contains('bare'));
  // once the class has its template: the canvas draws it bare, the editor offers Restore and hides the Template setter
  res([{ property: 'Foreground', value: 'Red' }, { property: 'Background', value: 'Transparent' }, { property: 'Template', value: '', element: true }]);
  assert.ok(h.$('.ctl[data-path="0"]').classList.contains('bare'));
  dlg = h.$('.class-dialog');
  assert.ok(dlg.querySelector('.class-bare-go').classList.contains('on'), 'Remove default look is the one chosen');
  assert.ok(dlg.querySelector('.class-default').textContent.includes('Removed'));
  dlg.querySelector('.class-state').click();
  eq(Array.from(h.$('.class-dialog').querySelectorAll('.style-set .style-prop')).map((e) => e.textContent), ['Foreground', 'Background']);
  h.$('.class-dialog .class-default').click();
  h.$('.class-dialog .class-bare-keep').click();
  eq(h.last('editStyle').bare, false);
});

test('only controls that show content offer to drop the default look', () => {
  const h = boot();
  h.doc('<Window><CheckBox Classes="tick"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [] } }));
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  dlg.querySelector('.class-default').click();
  assert.strictEqual(h.$('.class-dialog .class-bare-go'), null, 'a CheckBox has no default look to remove');
});

test('a PathIcon is 20 units by default, and its path data may be a resource', () => {
  const h = boot();
  h.doc('<Window><PathIcon Data="{StaticResource Star}"/><PathIcon Data="M0,0 L4,4" Width="48" Height="48"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [{ key: 'Star', kind: 'other', value: 'M1,1 L9,1 L5,9 Z', source: 'Icons.axaml' }] } }));
  const svgs = h.$$('.ctl.t-PathIcon svg');
  eq([svgs[0].getAttribute('width'), svgs[0].getAttribute('height')], ['20', '20']);
  assert.strictEqual(svgs[0].querySelector('path').getAttribute('d'), 'M1,1 L9,1 L5,9 Z');
  eq([svgs[1].getAttribute('width'), svgs[1].getAttribute('height')], ['48', '48']);
  assert.ok(svgs[1].dataset.fitGeometry, 'the view box is fitted to the geometry once drawn');
});

test('a project control shows the properties its class registers in the Properties panel', () => {
  const h = boot();
  h.doc('<Window xmlns:local="using:AvaloniaSample"><local:SearchInput Text="hi"/></Window>');
  sendControls(h, [{ tag: 'SearchInput', ns: 'AvaloniaSample', desc: 'UserControl', file: 'SearchInput.axaml', props: [{ name: 'Text', type: 'string?' }, { name: 'IsBusy', type: 'bool' }, { name: 'Count', type: 'int' }] }]);
  h.d.setSelection(['0']);
  assert.ok(h.$('.pg-row[data-prop="Text"]'), 'Text is offered');
  assert.ok(h.$('.pg-row[data-prop="Text"] .pg-label').classList.contains('is-set'), 'and shows it is set');
  assert.ok(h.$('.pg-row[data-prop="IsBusy"]'), 'a bool is offered');
  assert.ok(h.$('.pg-row[data-prop="Count"]'), 'a number is offered');
  assert.ok(h.$('.pg-row[data-prop="Width"]'), 'the common properties stay');
  const cat = h.$('.pg-row[data-prop="Text"]').closest('.pg-cat');
  assert.ok(/SearchInput properties/.test(cat.textContent), 'under its own heading');
});

test('the Code panel can expose a control property as a property of the view', () => {
  const h = boot();
  h.doc('<UserControl x:Class="Demo.Searchbar"><Border><TextBox x:Name="Box" Text="Hi" PlaceholderText="Search..."/></Border></UserControl>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { ...BIND_INFO, source: 'code-behind', ownClass: true } } }));
  h.$('#rail .rail-btn[data-side="code"]').click();
  h.$('#code-list .side-action.create').click();
  Array.from(h.$$('#ctxmenu .ctx-item')).find((e) => e.firstChild.textContent === 'Expose a control property').click();
  const form = h.$('#code-list .code-expose');
  assert.strictEqual(form.style.display, 'flex');
  const [ctl, prop] = form.querySelectorAll('select');
  assert.ok(Array.from(ctl.options).some((o) => /Box : TextBox/.test(o.textContent)), 'the controls of the view are listed');
  assert.strictEqual(prop.value, 'Text', 'the content property is picked first');
  assert.strictEqual(form.querySelector('input[type=text]').value, 'Text', 'and names the new property');
  form.querySelector('input[type=text]').value = 'SearchValue';
  Array.from(form.querySelectorAll('button')).find((b) => b.textContent === 'Expose property').click();
  const m = h.last('exposeProperty');
  eq(m, { type: 'exposeProperty', path: m.path, prop: 'Text', name: 'SearchValue', valueType: 'string', twoWay: true });
  assert.strictEqual(h.d.S.tree.children[0].children[0].path, m.path);
});

function boot12(h) {
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#2F6FED' }, { property: 'CornerRadius', value: '8' }] },
  ] } }));
  h.d.setSelection(['0']);
  return openClassEditor(h);
}
const setRes = (h, items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items } }));

test('the class editor search only filters the properties the state already sets', () => {
  const h = boot();
  boot12(h);
  const names = () => h.$$('.class-dialog .style-set:not(.class-pending) .style-prop').map((e) => e.textContent);
  eq(names(), ['Background', 'CornerRadius']);
  const search = h.$('.class-dialog .class-search');
  search.value = 'corner';
  search.dispatchEvent(new h.window.Event('input'));
  eq(names(), ['CornerRadius']);
  h.$('.class-dialog .class-search').value = 'borderbrush';
  h.$('.class-dialog .class-search').dispatchEvent(new h.window.Event('input'));
  eq(names(), []);
  assert.ok(h.$('.class-dialog').textContent.includes('No property set in this state matches'), 'an unset property is not found here');
  // a word that describes the property finds it too
  h.$('.class-dialog .class-search').value = 'radius';
  h.$('.class-dialog .class-search').dispatchEvent(new h.window.Event('input'));
  eq(names(), ['CornerRadius']);
});

test('the Add property window searches every property and adds the one picked', () => {
  const h = boot();
  boot12(h);
  h.$('.class-dialog .class-add-open').click();
  const items = () => h.$$('.add-prop-wrap .add-prop-item').map((b) => b.dataset.prop);
  assert.ok(items().includes('BorderBrush') && items().includes('Padding'), 'lists the properties of the control');
  const inp = h.$('.add-prop-wrap .add-prop-search');
  inp.value = 'border';
  inp.dispatchEvent(new h.window.Event('input'));
  assert.ok(items().includes('BorderBrush') && items().includes('BorderThickness') && items().includes('CornerRadius'), items().join());
  assert.ok(!items().includes('Padding'));
  inp.value = 'zzzz';
  inp.dispatchEvent(new h.window.Event('input'));
  assert.ok(h.$('.add-prop-wrap .add-prop-none'));
  inp.value = 'borderbrush';
  inp.dispatchEvent(new h.window.Event('input'));
  h.$('.add-prop-wrap .add-prop-item[data-prop="BorderBrush"]').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary', property: 'BorderBrush', value: '#6C8CFF' });
  // a property that needs a value asks for it in the editor
  h.$('.class-dialog .class-add-open').click();
  h.$('.add-prop-wrap .add-prop-item[data-prop="FontFamily"]').click();
  const pending = h.$('.class-dialog .class-pending');
  assert.ok(pending && pending.textContent.includes('FontFamily'));
  pending.querySelector('input').value = 'Consolas';
  pending.querySelector('.class-add-go').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary', property: 'FontFamily', value: 'Consolas' });
  // Escape closes the window
  h.$('.class-dialog .class-add-open').click();
  h.$('.add-prop-wrap').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(!h.$('.add-prop-wrap'));
});

test('a color property can be saved as a resource with a light and a dark tone', () => {
  const h = boot();
  boot12(h);
  const row = () => h.$$('.class-dialog .style-set').find((r) => r.querySelector('.style-prop').textContent === 'Background');
  row().querySelector('.style-prop').click();
  let box = h.$('.class-dialog .class-color');
  assert.ok(box, 'the color card opens');
  assert.strictEqual(box.querySelector('.class-color-mode.on').dataset.mode, 'one', 'a fixed color starts on One color');
  box.querySelector('.class-color-mode[data-mode="themes"]').click();
  box = h.$('.class-dialog .class-color');
  assert.ok(box.textContent.includes('Each theme gets its own tone'));
  assert.strictEqual(box.querySelector('.class-res-name').value, 'PrimaryBackground');
  const hex = box.querySelectorAll('.class-tone-hex');
  assert.strictEqual(hex[0].value, '#2F6FED');
  assert.ok(/^#[0-9A-F]{6}$/.test(hex[1].value) && hex[1].value !== '#2F6FED', 'a dark tone is suggested: ' + hex[1].value);
  hex[1].value = '#6C9BFF';
  hex[1].dispatchEvent(new h.window.Event('change'));
  box.querySelector('.class-save-res').click();
  eq(h.last('saveColorResource'), { type: 'saveColorResource', name: 'PrimaryBackground', light: '#2F6FED', dark: '#6C9BFF', source: 'App.axaml', selector: 'Button.primary', property: 'Background' });
});

test('a saved name that is taken, or not a name, is refused in the editor', () => {
  const h = boot();
  boot12(h);
  setRes(h, [
    { key: 'PrimaryBackground', kind: 'brush', value: '#000', source: 'App.axaml' },
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#2F6FED' }] },
  ]);
  const row = h.$$('.class-dialog .style-set').find((r) => r.querySelector('.style-prop').textContent === 'Background');
  row.querySelector('.style-prop').click();
  h.$('.class-dialog .class-color .class-color-mode[data-mode="themes"]').click();
  const box = h.$('.class-dialog .class-color');
  assert.strictEqual(box.querySelector('.class-res-name').value, 'PrimaryBackground2', 'a taken name gets a number');
  const nm = box.querySelector('.class-res-name');
  nm.value = 'PrimaryBackground';
  nm.dispatchEvent(new h.window.Event('input'));
  const before = h.d.sent ? h.d.sent.length : 0;
  box.querySelector('.class-save-res').click();
  assert.ok(box.querySelector('.class-color-err').textContent.includes('already a resource'));
  nm.value = '9';
  nm.dispatchEvent(new h.window.Event('input'));
  box.querySelector('.class-save-res').click();
  assert.ok(box.querySelector('.class-color-err').textContent.includes('letters and digits'));
  assert.ok(!h.msgs || h.msgs.filter((m) => m.type === 'saveColorResource').length === 0);
  void before;
});

test('a property that uses a light and dark resource shows both tones and edits each one', () => {
  const h = boot();
  boot12(h);
  setRes(h, [
    { key: 'PrimaryBackground', kind: 'brush', value: '#2F6FED', source: 'App.axaml', themes: { Light: { value: '#2F6FED' }, Dark: { value: '#6C9BFF' } } },
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '{DynamicResource PrimaryBackground}' }] },
  ]);
  const row = h.$$('.class-dialog .style-set').find((r) => r.querySelector('.style-prop').textContent === 'Background');
  assert.strictEqual(row.querySelectorAll('.cs-sw').length, 2, 'a light and a dark swatch');
  row.querySelector('.style-prop').click();
  const box = h.$('.class-dialog .class-color');
  assert.ok(box.textContent.includes('Resource PrimaryBackground'));
  const hex = box.querySelectorAll('.class-tone-hex');
  eq([hex[0].value, hex[1].value], ['#2F6FED', '#6C9BFF']);
  hex[1].value = '#112233';
  hex[1].dispatchEvent(new h.window.Event('change'));
  eq(h.last('setBrushTone'), { type: 'setBrushTone', key: 'PrimaryBackground', theme: 'Dark', value: '#112233', source: 'App.axaml' });
  hex[0].value = '#abcdef';
  hex[0].dispatchEvent(new h.window.Event('change'));
  eq(h.last('setBrushTone'), { type: 'setBrushTone', key: 'PrimaryBackground', theme: 'Light', value: '#ABCDEF', source: 'App.axaml' });
  box.querySelector('.class-suggest').click();
  const m = h.last('setBrushTone');
  assert.strictEqual(m.theme, 'Dark');
  assert.ok(/^#[0-9A-F]{6}$/.test(m.value));
  // both themes are previewed at once: each pane uses the tone of its theme
  const light = h.$('.class-dialog .theme-pane-light .ctl.t-Button.btn');
  const dark = h.$('.class-dialog .theme-pane-dark .ctl.t-Button.btn');
  assert.ok(/rgb\(108, 155, 255\)/.test(dark.style.background), dark.style.background);
  assert.ok(/rgb\(\d+, \d+, \d+\)/.test(light.style.background) && !/rgb\(108, 155, 255\)/.test(light.style.background), light.style.background);
});

test('the class editor writes transitions and an animation for the class', () => {
  const h = boot();
  boot12(h);
  const dlg = () => h.$('.class-dialog');
  assert.ok(dlg().textContent.includes('Animate changes') && dlg().textContent.includes('When class is added'));
  dlg().querySelector('.class-trans-node').click();
  const chip = (txt) => Array.from(dlg().querySelectorAll('.cs-panel .class-chip')).find((c) => c.textContent === txt);
  chip('+ Background').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary', transitions: [{ property: 'Background', ms: 200, easing: 'CubicEaseOut' }] });
  // the rule comes back with its transitions: a row with duration and easing
  setRes(h, [{ key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#2F6FED' }],
    transitions: [{ property: 'Background', ms: 200, easing: 'CubicEaseOut' }] }]);
  const row = dlg().querySelector('.class-trans[data-prop="Background"]');
  assert.ok(row, 'a row for Background');
  const ms = row.querySelector('.class-trans-ms');
  ms.value = '350';
  ms.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle').transitions, [{ property: 'Background', ms: 350, easing: 'CubicEaseOut' }]);
  const ease = row.querySelector('.class-trans-ease');
  ease.value = 'BackEaseOut';
  ease.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle').transitions, [{ property: 'Background', ms: 200, easing: 'BackEaseOut' }]);
  row.querySelector('.class-x').click();
  eq(h.last('editStyle').transitions, []);
  // presets
  dlg().querySelector('.class-anim-node').click();
  dlg().querySelector('.class-presets [data-preset="shake"]').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary', animation: { preset: 'shake', ms: 600, iter: 1 } });
  setRes(h, [{ key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#2F6FED' }], animation: { preset: 'shake', ms: 600, iter: 1 } }]);
  assert.strictEqual(dlg().querySelector('.class-presets [data-preset="shake"]').getAttribute('aria-pressed'), 'true');
  const dur = dlg().querySelector('.class-anim-ms');
  dur.value = '900';
  dur.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle').animation, { preset: 'shake', ms: 900, iter: 1 });
  const rep = dlg().querySelector('.class-anim-iter');
  rep.value = '0';
  rep.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle').animation, { preset: 'shake', ms: 600, iter: 0 });
  dlg().querySelector('.class-presets [data-preset="none"]').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary', animation: null });
});

test('searching the toolbox by a group name lists the controls of that group', () => {
  const h = boot();
  h.doc('<Window/>');
  const search = h.$('#tb-search');
  search.value = 'container';
  search.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  eq(h.$$('#toolbox-list .tb-head').map((e) => e.textContent), ['Containers']);
  assert.ok(h.$$('#toolbox-list .tb-item').length > 3, 'every control of the group is listed');
  search.value = 'custom';
  search.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  eq(h.$$('#toolbox-list .tb-head').map((e) => e.textContent), ['Your components']);
});

test('the status bar lists the next steps for the selection with their keys', () => {
  const h = boot();
  h.doc('<Window><StackPanel><Button Content="A"/><Button Content="B"/></StackPanel></Window>');
  const keys = () => h.$$('#statusbar .status-key kbd').map((k) => k.textContent);
  h.d.setSelection(['0.0']);
  assert.ok(keys().includes('Ctrl+D') && keys().includes('Enter'), 'one control: ' + keys());
  h.d.setSelection(['0.0', '0.1']);
  assert.ok(keys().includes('Arrows') && !keys().includes('Enter'), 'several: ' + keys());
});

test('a color resource shows its color in Resources, and a themed one shows its light and dark tones', () => {
  const h = boot();
  h.doc('<Window/>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Test', kind: 'color', value: '#FFF', source: 'App.axaml', themes: { Light: { value: '#FFF' }, Dark: { value: '#000' } } },
    { key: 'Accent', kind: 'brush', value: '#2F6FED', source: 'App.axaml' },
  ] } }));
  h.$('.rail-btn[data-side="resources"]').click();
  const sw = (k) => h.$('#res-list .side-row[data-res-key="' + k + '"] .swatch');
  assert.ok(sw('Test').classList.contains('swatch-split'));
  assert.ok(/(#FFF|255, 255, 255)/i.test(sw('Test').style.background) && /(#000|0, 0, 0)/.test(sw('Test').style.background), sw('Test').style.background);
  assert.ok(/47, 111, 237/.test(sw('Accent').style.background));
});

test('a step opened from the New resource gallery has a back button to the gallery', () => {
  const h = boot();
  h.doc('<Window/>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [] } }));
  h.$('#rail .rail-btn[data-side="resources"]').click();
  const open = () => Array.from(h.$$('#side-res button')).find((b) => b.textContent === '+ Resource').click();
  for (const kind of ['colours', 'brushes', 'fonts', 'gradient', 'styleClass']) {
    open();
    h.$('.res-dialog .rd-kind[data-kind="' + kind + '"]').click();
    const back = h.$('.rd-back');
    assert.ok(back, kind + ' has a back button');
    back.click();
    assert.ok(h.$('.res-dialog .rd-kinds'), kind + ': back shows the gallery again');
    assert.strictEqual(h.$$('.res-dialog-wrap').length, 1, kind + ': the step is closed');
    h.$('.res-dialog .rd-close').click();
  }
  open();
  assert.strictEqual(h.$('.res-dialog .rd-kind[data-kind="colours"] .rd-kind-name').textContent, 'Colors');
});

test('the page and New resource galleries can be searched', () => {
  const h = boot();
  h.doc('<Window/>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'pages', current: 'C:/p/MainWindow.axaml', items: [{ file: 'C:/p/MainWindow.axaml', name: 'MainWindow', kind: 'Window', rel: 'MainWindow.axaml' }] } }));
  const type = (input, v) => { input.value = v; input.dispatchEvent(new h.window.Event('input', { bubbles: true })); };
  const visible = (sel) => h.$$(sel).filter((c) => !c.hidden).map((c) => c.dataset.kind);
  h.$('#page-add').click();
  const s1 = h.$('.page-gallery .gallery-search');
  assert.ok(s1, 'the page gallery has a search');
  type(s1, 'tab');
  eq(visible('.page-gallery .pg-card'), ['TabbedPage']);
  type(s1, 'zzz');
  assert.ok(!h.$('.page-gallery .gallery-none').hidden, 'says nothing matches');
  h.$('.page-gallery .rd-close').click();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [] } }));
  h.$('#rail .rail-btn[data-side="resources"]').click();
  Array.from(h.$$('#side-res button')).find((b) => b.textContent === '+ Resource').click();
  const s2 = h.$('.res-dialog .gallery-search');
  assert.ok(s2, 'the New resource gallery has a search');
  type(s2, 'font');
  eq(visible('.res-dialog .rd-kind'), ['fonts']);
});

test('the Class Studio previews both themes, or only one with the whole width', () => {
  const h = boot();
  boot12(h);
  const panes = () => h.$$('.class-dialog .cs-pane').map((p) => (p.classList.contains('theme-pane-light') ? 'light' : 'dark'));
  eq(panes(), ['light', 'dark']);
  assert.strictEqual(h.$('.class-dialog .cs-activity'), null, 'no activity list');
  h.$('.class-dialog .class-themes [data-view="dark"]').click();
  eq(panes(), ['dark']);
  h.$('.class-dialog .class-themes [data-view="light"]').click();
  eq(panes(), ['light']);
  h.$('.class-dialog .class-themes [data-view="both"]').click();
  eq(panes(), ['light', 'dark']);
});

test('the Class Studio lists every color resource of the project, and one can be used for a property', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#2F6FED' }] },
    { key: 'SearchbarContainerBackground', kind: 'brush', value: '#F5F7F9', source: 'App.axaml', themes: { Light: { value: '#F5F7F9' }, Dark: { value: '#1F2326' } } },
    { key: 'Test', kind: 'color', value: '#FFF', source: 'App.axaml', themes: { Light: { value: '#FFF' }, Dark: { value: '#000' } } },
  ] } }));
  h.d.setSelection(['0']);
  openClassEditor(h);
  h.$('.class-dialog .class-colors').click();
  const names = h.$$('.class-dialog .cs-res .cs-pr-name').map((e) => e.textContent);
  assert.ok(names.includes('SearchbarContainerBackground') && names.includes('Test'), names.join());
  Array.from(h.$$('.class-dialog .cs-res .cs-pr-name')).find((e) => e.textContent === 'SearchbarContainerBackground').click();
  h.$('.class-dialog .class-use-for [data-prop="Background"]').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary', property: 'Background', value: '{DynamicResource SearchbarContainerBackground}' });
});

test('Enter in an event box and the change that follows wire the handler once', () => {
  const h = boot();
  h.doc('<Window><Button Name="Save"/></Window>');
  h.d.setSelection(['0']);
  const tab = h.$('#props .ptab[data-tab="events"]');
  if (tab) tab.click();
  const input = h.$('.ev-row[data-event="Click"] input');
  input.value = 'Save_Click';
  input.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  input.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.strictEqual(h.sent.filter((m) => m.type === 'wireEvent').length, 1);
});

test('the color card previews a light and dark draft in each theme pane before it is saved', () => {
  const h = boot();
  boot12(h);
  const row = () => h.$$('.class-dialog .style-set').find((r) => r.querySelector('.style-prop').textContent === 'Background');
  row().querySelector('.style-prop').click();
  h.$('.class-dialog .class-color .class-color-mode[data-mode="themes"]').click();
  const hex = () => h.$$('.class-dialog .class-color .class-tone-hex');
  hex()[1].value = '#112233';
  hex()[1].dispatchEvent(new h.window.Event('change'));
  const light = h.$('.class-dialog .theme-pane-light .ctl.t-Button.btn');
  const dark = h.$('.class-dialog .theme-pane-dark .ctl.t-Button.btn');
  assert.ok(/rgb\(17, 34, 51\)/.test(dark.style.background), 'the dark pane shows the dark draft: ' + dark.style.background);
  assert.ok(/rgb\(47, 111, 237\)/.test(light.style.background), 'the light pane the light one: ' + light.style.background);
  assert.ok(!h.all('saveColorResource').length && !h.all('editStyle').length, 'nothing written yet');
  // back to One color: both panes the fixed color again
  h.$('.class-dialog .class-color .class-color-mode[data-mode="one"]').click();
  assert.ok(/rgb\(47, 111, 237\)/.test(h.$('.class-dialog .theme-pane-dark .ctl.t-Button.btn').style.background));
});

test('the color card closes with its x, with Escape, and with a click outside it', () => {
  const h = boot();
  boot12(h);
  const open = () => h.$$('.class-dialog .style-set').find((r) => r.querySelector('.style-prop').textContent === 'Background').querySelector('.style-prop').click();
  open();
  h.$('.class-dialog .class-color-close').click();
  assert.strictEqual(h.$('.class-dialog .class-color'), null, 'the x');
  open();
  h.$('.class-dialog .class-color').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(h.$('.class-dialog .class-color'), null, 'Escape closes the card');
  assert.ok(h.$('.class-dialog'), 'and only the card, not the studio');
  open();
  h.$('.class-dialog .class-color .class-color-mode[data-mode="themes"]').click();
  assert.ok(h.$('.class-dialog .class-color'), 'a click inside keeps it open');
  h.$('.class-dialog .cs-pane').click();
  assert.strictEqual(h.$('.class-dialog .class-color'), null, 'a click outside closes it');
});

test('a Window class is previewed as a small window with a title bar and its class applied', () => {
  const h = boot();
  h.doc('<Window Title="Main" Classes="shell"><Button Content="Save"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Window.shell', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#112233' }, { property: 'Foreground', value: '#FFEEDD' }, { property: 'Title', value: 'My notes' }] },
  ] } }));
  h.d.setSelection([h.d.S.tree.path]);
  const edit = h.$('#props-body .qe-card[data-cls="shell"] .class-edit');
  assert.ok(edit, 'the window shows its class card');
  edit.click();
  const win = h.$('.class-dialog .theme-pane-light .pv-window');
  assert.ok(win, 'a window, not a plain box');
  assert.strictEqual(win.querySelector('.titlebar .title').textContent, 'My notes', 'the Title the class sets');
  assert.strictEqual(win.querySelectorAll('.tbtn').length, 3, 'minimize, maximize and close');
  const client = win.querySelector('.pv-win-client');
  assert.ok(/rgb\(17, 34, 51\)/.test(client.style.background), client.style.background);
  assert.ok(/rgb\(255, 238, 221\)/.test(client.style.color), client.style.color);
  assert.ok(client.textContent.includes('Welcome back'), 'with sample content');
});

test('Window can be picked in New styled class', () => {
  const h = boot();
  h.doc('<Window/>');
  h.$('#rail .rail-btn[data-side="resources"]').click();
  [...h.$$('#side-res button')].find((b) => b.textContent === '+ Resource').click();
  h.$$('.rd-kind').find((b) => b.dataset.kind === 'styleClass').click();
  const card = h.$('.new-class-dialog .nc-card[data-type="Window"]');
  assert.ok(card && card.querySelector('.pv-window'), 'its thumbnail is a window');
});

test('the canvas draws the root Window with the classes it has', () => {
  const h = boot();
  h.doc('<Window Title="Main" Classes="shell"><Button Content="Save"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Window.shell', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#112233' }, { property: 'Foreground', value: '#FFEEDD' }, { property: 'Padding', value: '12' }] },
  ] } }));
  const client = h.$('.win .client[data-root="1"]');
  assert.ok(/rgb\(17, 34, 51\)/.test(client.style.background), 'Background from Window.shell: ' + client.style.background);
  assert.ok(/rgb\(255, 238, 221\)/.test(client.style.color));
  assert.strictEqual(client.style.padding, '12px');
  // a value written on the Window wins over the class, as in Avalonia
  h.doc('<Window Title="Main" Classes="shell" Background="#445566"><Button Content="Save"/></Window>');
  assert.ok(/rgb\(68, 85, 102\)/.test(h.$('.win .client[data-root="1"]').style.background));
});

test('the properties of one state are copied and pasted into another state from the states list', () => {
  const h = boot();
  h.doc('<Window><Border Classes="SearchBarContainer"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Border.SearchBarContainer', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Padding', value: '8' }] },
    { key: 'Border.SearchBarContainer:pointerover', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'BorderBrush', value: '#D97757' }, { property: 'Background', value: '#FFF5F0' }] },
  ] } }));
  h.d.setSelection(['0']);
  h.$('#props-body .qe-card .class-edit').click();
  const act = (st) => h.$('.class-dialog .cs-state-row .cs-state-act[data-state="' + st + '"]');
  assert.ok(act('hover') && act('hover').textContent === 'Copy', 'a state with values can be copied');
  act('hover').click();
  assert.strictEqual(act('hover').textContent, 'Copied');
  assert.strictEqual(act('normal').textContent, 'Paste', 'the other states offer Paste');
  const clip = h.$('.class-dialog .cs-clip');
  assert.match(clip.textContent, /Copied 2 properties from Border\.SearchBarContainer Hover/);
  // Focus inside is not added yet: it is a target in the copied box
  const into = [...clip.querySelectorAll('.class-paste-into')].find((b) => b.dataset.state === 'focuswithin');
  assert.ok(into, 'Focus inside can be pasted into');
  into.click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Border.SearchBarContainer:focus-within', setters: [{ property: 'BorderBrush', value: '#D97757' }, { property: 'Background', value: '#FFF5F0' }] });
  assert.strictEqual(h.$('.class-dialog .cs-clip'), null, 'pasting ends the copy');
  assert.strictEqual(h.d.S.classDialog.state, 'focuswithin', 'and shows the state pasted into');
});

test('Escape forgets a copied state before it closes the studio', () => {
  const h = boot();
  h.doc('<Window><Border Classes="box"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Border.box', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Padding', value: '8' }] },
  ] } }));
  h.d.setSelection(['0']);
  h.$('#props-body .qe-card .class-edit').click();
  h.$('.class-dialog .class-state-copy[data-state="normal"]').click();
  assert.ok(h.$('.class-dialog .cs-clip'));
  h.$('.class-dialog').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.strictEqual(h.$('.class-dialog .cs-clip'), null);
  assert.ok(h.$('.class-dialog'), 'the studio stays open');
});

test('a class in the Resources panel is a clickable row: hand cursor, Tab and Enter', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#D97757' }] },
  ] } }));
  h.$('#rail .rail-btn[data-side="resources"]').click();
  const row = h.$('#side-res .side-row[data-style-class="Button.primary"]');
  assert.ok(row.classList.contains('clickable'));
  assert.match(require('fs').readFileSync(require('path').join(__dirname, '../ui/designer.css'), 'utf8'), /\.side-row\.clickable \{ cursor: pointer; \}/, 'the hand cursor');
  assert.strictEqual(row.tabIndex, 0);
  row.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.strictEqual(h.$('.class-dialog .cs-title').textContent, 'Button.primary', 'Enter opens it');
});

test('colors with alpha (#AARRGGBB), and without the #, are taken in the class studio and in Properties', () => {
  const h = boot();
  boot12(h);
  const row = () => h.$$('.class-dialog .style-set').find((r) => r.querySelector('.style-prop').textContent === 'Background');
  // the value field of the property
  const inp = row().querySelector('.class-val input.cs-in');
  inp.value = '14FFFFFF';
  inp.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.primary', property: 'Background', value: '#14FFFFFF' });
  // the One color field of the color card
  row().querySelector('.style-prop').click();
  const hex = h.$('.class-dialog .class-color .class-tone-hex');
  hex.value = '#80D97757';
  hex.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle').value, '#80D97757');
  // Light and dark keeps the alpha in the suggested dark tone
  setRes(h, [{ key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#14FFFFFF' }] }]);
  if (!h.$('.class-dialog .class-color')) row().querySelector('.style-prop').click();
  h.$('.class-dialog .class-color .class-color-mode[data-mode="themes"]').click();
  const tones = h.$$('.class-dialog .class-color .class-tone-hex').map((t) => t.value);
  assert.strictEqual(tones[0], '#14FFFFFF');
  assert.ok(/^#14[0-9A-F]{6}$/.test(tones[1]), 'the dark tone keeps the 14 alpha: ' + tones[1]);
});

test('the Properties color field takes #AARRGGBB, and the picker keeps the alpha', () => {
  const h = boot();
  h.doc('<Window><Border Background="#14FFFFFF"/></Window>');
  h.d.setSelection(['0']);
  const cell = h.$('#props-body .pg-row[data-prop="Background"] .pg-color');
  const sw = cell.querySelector('.pg-swatch');
  sw.click();
  const pop = h.$('.cp-pop');
  assert.ok(pop, 'the swatch opens the picker');
  assert.strictEqual(pop.querySelector('.cp-hex').value, '#14FFFFFF', 'the picker reads alpha first, as Avalonia does');
  assert.strictEqual(pop.querySelector('.cp-rgb').value, '255, 255, 255, 0.08');
  // a step down in the square keeps the alpha
  pop.querySelector('.cp-area').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  eq(h.last('ops').ops[0].changes, { Background: '#14FAFAFA' });
  pop.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(!h.$('.cp-pop'), 'Escape closes it');
  const t = cell.querySelector('.pg-input');
  t.value = '0FD97757';
  t.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0].changes, { Background: '#0FD97757' });
});

test('a color resource can be deleted from the class studio, with its x, its menu or Delete resource', () => {
  const h = boot();
  boot12(h);
  setRes(h, [
    { key: 'PrimaryBackground', kind: 'brush', value: '#2F6FED', source: 'Theme/Colors.axaml', themes: { Light: { value: '#2F6FED' }, Dark: { value: '#6C9BFF' } } },
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '{DynamicResource PrimaryBackground}' }] },
  ]);
  h.$('.class-dialog .class-colors').click();
  const row = () => h.$$('.class-dialog .cs-res').find((r) => r.querySelector('.cs-pr-name').textContent === 'PrimaryBackground');
  row().querySelector('.class-res-delete').click();
  eq(h.last('deleteResource'), { type: 'deleteResource', what: 'resource', key: 'PrimaryBackground', source: 'Theme/Colors.axaml' });
  // opened: Delete resource, which says the class uses it
  row().querySelector('.cs-pr-name').click();
  const full = row().querySelector('.class-res-delete-full');
  assert.ok(row().textContent.includes('This class uses it in 1 property'));
  full.click();
  eq(h.all('deleteResource').length, 2);
  // the right-click menu
  row().dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
  [...h.$$('#ctxmenu .ctx-item')].find((e) => e.textContent.includes('Delete PrimaryBackground')).click();
  eq(h.all('deleteResource').length, 3);
});

test('a drawer opened in the designer says so outside the page and closes from there, the shade or Escape', () => {
  const h = boot();
  const DRAWER = (open) => '<DrawerPage xmlns="https://github.com/avaloniaui"' + (open ? ' IsOpen="True"' : '') + '><DrawerPage.Drawer><StackPanel><Button Content="Home"/></StackPanel></DrawerPage.Drawer><ContentPage Header="Home"><StackPanel/></ContentPage></DrawerPage>';
  const closed = () => !!h.$('.drawerpage > .dp-drawer.dp-closed');
  h.doc(DRAWER(false));
  assert.strictEqual(h.$('.win-peek'), null, 'nothing to say while the page is as the file has it');
  h.mouse(h.$('.dp-toggle'), 'mousedown');
  assert.ok(!closed());
  assert.strictEqual(h.$('.drawerpage .dp-close'), null, 'no designer button inside the page');
  const tag = h.$('.win > .win-peek');
  assert.ok(tag && !tag.closest('.drawerpage'), 'the tag is on the frame, outside the page');
  assert.match(tag.textContent, /Drawer opened in the designer/);
  h.mouse(tag.querySelector('.win-peek-btn'), 'mousedown');
  assert.ok(closed(), 'Close in the tag closes it');
  assert.strictEqual(h.$('.win-peek'), null);
  h.mouse(h.$('.dp-toggle'), 'mousedown');
  h.mouse(h.$('.dp-backdrop'), 'mousedown');
  assert.ok(closed(), 'a click on the shade closes it, as in the app');
  h.mouse(h.$('.dp-toggle'), 'mousedown');
  h.window.document.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(closed(), 'Escape closes it');
  // open in the file: closed in the designer to see the page, and the tag shows it again
  const before = h.all('ops').length;
  h.doc(DRAWER(true));
  assert.ok(!closed());
  h.mouse(h.$('.dp-backdrop'), 'mousedown');
  assert.ok(closed());
  assert.match(h.$('.win-peek').textContent, /Drawer closed in the designer/);
  h.mouse(h.$('.win-peek .win-peek-btn'), 'mousedown');
  assert.ok(!closed(), 'Show it opens it as the file has it');
  assert.strictEqual(h.all('ops').length, before, 'the file keeps IsOpen as it is');
});

test('a DrawerPage draws the 48px bar with its menu button as Avalonia does, but not when locked, disabled or compact', () => {
  const h = boot();
  const dp = (attrs) => '<DrawerPage xmlns="https://github.com/avaloniaui"' + attrs + '><ContentPage Header="Home"/></DrawerPage>';
  h.doc(dp(''));
  assert.ok(h.$('.dp-content.dp-has-bar > .dp-bar > .dp-toggle'), 'the menu button sits in the bar');
  for (const a of [' DrawerBehavior="Locked"', ' DrawerBehavior="Disabled"', ' DrawerLayoutBehavior="CompactOverlay"', ' DrawerLayoutBehavior="CompactInline"']) {
    h.doc(dp(a));
    assert.strictEqual(h.$('.dp-bar'), null, a + ' has no bar');
  }
  h.doc(dp(' DrawerLayoutBehavior="Split"'));
  assert.ok(h.$('.dp-bar'), 'Split keeps the bar');
  h.doc(dp(' Background="Red"'));
  assert.ok(h.$('.drawerpage').style.background || h.$('.drawerpage').style.backgroundColor, 'the page Background is drawn');
});

test('a control dropped on an empty open drawer goes into the drawer, not the page', () => {
  const h = boot();
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui"><ContentPage Header="Home"/></DrawerPage>');
  h.mouse(h.$('.dp-toggle'), 'mousedown');
  const body = h.$('.dp-drawer .dp-body');
  h.document.elementsFromPoint = () => [body, h.$('.dp-drawer'), h.$('.drawerpage')];
  const dt = { types: ['application/x-avalonia-tool'], getData: (t) => (t === 'application/x-avalonia-tool' ? 'Grid' : ''), dropEffect: '' };
  const ev = new h.window.Event('drop', { bubbles: true, cancelable: true });
  Object.assign(ev, { dataTransfer: dt, clientX: 10, clientY: 10 });
  h.$('#canvas-wrap').dispatchEvent(ev);
  const m = h.last('ops');
  assert.strictEqual(m.ops[0].tag, 'Grid');
  assert.strictEqual(m.ops[0].slot, 'pane', JSON.stringify(m.ops[0]));
});

test('the DrawerPage top bar takes the TopBarBackground property, not the page Background', () => {
  const h = boot();
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui" Background="Red"><ContentPage Header="Home"/></DrawerPage>');
  assert.ok(!/red/i.test(h.$('.dp-bar').style.background || ''), 'the page Background does not color the bar');
  h.doc('<DrawerPage xmlns="https://github.com/avaloniaui" Background="Red"><DrawerPage.Resources><SolidColorBrush x:Key="NavigationControlNavBarBackground" Color="#FF112233"/></DrawerPage.Resources><ContentPage Header="Home"/></DrawerPage>');
  assert.ok(/17, ?34, ?51|112233/i.test(h.$('.dp-bar').style.background), h.$('.dp-bar').getAttribute('style'));
});

test('a ListBox can create a blank item template before the project has any data class', () => {
  const h = boot();
  bindTab(h, '<Window><ListBox/></Window>', '0');
  assert.ok(h.$('.bd-create-blank'), 'offered with no collection bound and no classes');
  h.$('.bd-create-blank').click();
  eq(h.last('createItemTemplate'), { type: 'createItemTemplate', path: '0', itemType: '' });
  h.$('.bd-create-blank-edit').click();
  eq(h.last('createItemTemplate'), { type: 'createItemTemplate', path: '0', itemType: '', edit: true });
  // also next to the generated one when a collection is bound
  bindTab(h, '<Window><ListBox ItemsSource="{Binding People}"/></Window>', '0');
  assert.ok(h.$('.bd-create-blank'));
});

test('a ListBox offers the blank item template on the Binding tab even when there are no data properties at all', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'MainWindow', source: 'code-behind', props: [], members: [], types: {} } } }));
  h.doc('<Window><ListBox/></Window>');
  h.d.setSelection(['0']);
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  assert.ok(h.$('#props-body .bd-create-blank'), 'blank template is offered');
  h.$('#props-body .bd-create-blank-edit').click();
  eq(h.last('createItemTemplate'), { type: 'createItemTemplate', path: '0', itemType: '', edit: true });
});

test('selecting a control inside a closed drawer, from the tree or the path, opens the drawer so it is on the canvas', () => {
  const h = boot();
  h.doc('<Window xmlns="https://github.com/avaloniaui"><DrawerPage><DrawerPage.Drawer><Grid><Button Content="A"/></Grid></DrawerPage.Drawer><ContentPage Header="Home"><TextBlock Text="x"/></ContentPage></DrawerPage></Window>');
  h.$('#rail .rail-btn[data-side="tree"]').click();
  assert.ok(h.$('.drawerpage > .dp-drawer.dp-closed'));
  h.$('#tree-list .tr-row[data-node="0.0.0.0"]').click();
  assert.ok(!h.$('.drawerpage > .dp-drawer').classList.contains('dp-closed'), 'the drawer opened');
  assert.ok(h.$('.dp-drawer .t-Button'), 'the button is on the canvas');
  eq(h.d.S.selection, ['0.0.0.0']);
  // a control of the page does not open it
  h.mouse(h.$('.dp-toggle'), 'mousedown');
  assert.ok(h.$('.drawerpage > .dp-drawer.dp-closed'));
  h.$('#tree-list .tr-row[data-node="0.1.0"]').click();
  assert.ok(h.$('.drawerpage > .dp-drawer.dp-closed'), 'page controls leave it closed');
});

test('the item data lives in a Data tab that opens with an item template, and the Toolbox holds only tools', () => {
  const h = boot();
  h.doc(DOC);
  const dataBtn = () => h.$('#rail .rail-btn[data-side="data"]');
  assert.ok(dataBtn().hidden, 'no Data tab on a normal page');
  assert.strictEqual(h.$('#toolbox #fields-box'), null, 'the fields are not in the Toolbox');
  assert.ok(h.$('#side-data #fields-box'), 'they are in the Data panel');
});

test('opening an item template shows the Data tab and selects it; leaving the template goes back to the Toolbox', () => {
  const h = boot();
  templateDoc(h, '<StackPanel><TextBlock Text="{Binding Title}"/></StackPanel>');
  const btn = h.$('#rail .rail-btn[data-side="data"]');
  assert.ok(!btn.hidden, 'the Data tab appears');
  assert.strictEqual(btn.getAttribute('aria-pressed'), 'true', 'and opens');
  assert.ok(!h.$('#side-data').hidden);
  assert.ok(h.$('#toolbox').hidden, 'the Toolbox is not showing the fields');
  eq(h.$$('#side-data .field-item').map((r) => r.dataset.field), ['Title', 'Description', 'IsCompleted']);
  h.doc(DOC);
  assert.ok(btn.hidden, 'no Data tab on a normal page');
  assert.ok(!h.$('#toolbox').hidden, 'the Toolbox is back');
});

test('the class studio has a Back button that returns to the designer', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2D6CDF' }] },
  ] } }));
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  const back = dlg.querySelector('.class-back');
  assert.ok(back, 'a Back button is in the studio header');
  assert.ok(back.textContent.includes('Back'));
  assert.strictEqual(dlg.querySelector('.cs-header').firstElementChild, back, 'it comes first');
  back.click();
  assert.strictEqual(h.$('.class-dialog'), null, 'the studio closes');
  eq(h.d.S.selection, ['0']);
});

test('a ListBox class offers Remove default look for the highlight of its items', () => {
  const h = boot();
  h.doc('<Window><ListBox Classes="nav" ItemsSource="{Binding NavItems}"/></Window>');
  const res = (items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items } }));
  res([{ key: 'ListBox.nav', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#202020' }] }]);
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  dlg.querySelector('.class-default').click();
  assert.ok(h.$('.class-dialog .class-bare-go'), 'the button is offered for a ListBox class');
  assert.ok(h.$('.class-dialog').textContent.includes('items of a ListBox'), 'and says what it does');
  h.$('.class-dialog .class-bare-go').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'ListBox.nav', itemsBare: true });
  // once the rules exist the choice shows as taken
  const part = ' /template/ ContentPresenter#PART_ContentPresenter';
  res([{ key: 'ListBox.nav', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#202020' }] }]
    .concat([':pointerover', ':pressed', ':selected', ':selected:pointerover', ':selected:pressed', ':selected:focus'].map((st) => ({ key: 'ListBox.nav ListBoxItem' + st + part, kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: 'Transparent' }] }))));
  h.$('.class-dialog .class-default').click();
  assert.ok(h.$('.class-dialog .class-bare-go').classList.contains('on'), 'Remove default look is the one chosen');
  h.$('.class-dialog .class-bare-keep').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'ListBox.nav', itemsBare: false });
});

test('the class editor FontFamily has a Fonts menu with the fonts on this computer and a way to load a file', () => {
  const h = boot();
  h.doc('<Window><TextBlock Text="x" Classes="title"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'systemFonts', items: ['Segoe UI', 'Cascadia Code'] } }));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'TextBlock.title', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'FontFamily', value: 'Arial' }] },
  ] } }));
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  const btn = dlg.querySelector('.cs-fontpick');
  assert.ok(btn, 'a Fonts button sits next to the FontFamily value');
  btn.click();
  const pop = h.$('.fm-pop');
  assert.ok(pop, 'the font menu opens');
  const names = [...pop.querySelectorAll('.fm-system .cm-label')].map((x) => x.textContent);
  eq(names, ['Segoe UI', 'Cascadia Code']);
  assert.ok(pop.textContent.includes('On this computer'));
  // picking one sends it as the class value
  pop.querySelector('.fm-system[data-value="Cascadia Code"]').click();
  const m = h.all('editStyle').filter((x) => x.property === 'FontFamily').pop();
  assert.ok(m && m.value === 'Cascadia Code' && m.selector === 'TextBlock.title', JSON.stringify(m));
  // loading a file asks the host, and the font that comes back is picked
  h.$('.cs-fontpick').click();
  h.$('.fm-pop .fm-load').click();
  assert.ok(h.last('importFont'));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'fontImported', items: [{ family: 'Inter', value: 'avares://App/Assets/Fonts#Inter' }] } }));
  const m2 = h.all('editStyle').filter((x) => x.property === 'FontFamily').pop();
  assert.strictEqual(m2.value, 'avares://App/Assets/Fonts#Inter');
});

test('the class studio checks a value before writing it and offers choices for enums and brushes', () => {
  const h = boot();
  h.doc('<Window><Button Content="x" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Padding', value: '8' }, { property: 'HorizontalAlignment', value: 'Left' }] },
    { key: 'AccentBrush', kind: 'brush', value: '#FF0000', source: 'App.axaml' },
  ] } }));
  h.d.setSelection(['0']);
  const pad = [...h.$$('.qe-input')].find((i) => /^Padding/.test(i.getAttribute('aria-label')));
  const before = h.all('editStyle').length;
  pad.value = 'abc';
  pad.dispatchEvent(new h.window.Event('change'));
  assert.strictEqual(h.all('editStyle').length, before, 'a bad Padding is not sent');
  assert.ok(pad.classList.contains('bad'));
  assert.ok(/1, 2 or 4 numbers/.test(pad.parentElement.querySelector('.cs-err').textContent));
  pad.value = '4,8';
  pad.dispatchEvent(new h.window.Event('change'));
  assert.ok(h.all('editStyle').length > before, 'a good Padding is sent');
  const ha = [...h.$$('.qe-input')].find((i) => /^HorizontalAlignment/.test(i.getAttribute('aria-label')));
  const dl = ha.ownerDocument.getElementById(ha.getAttribute('list'));
  assert.ok(dl && [...dl.querySelectorAll('option')].some((o) => o.value === 'Center'), 'enum values are offered');
});

test('C# names: keywords and bad characters are refused before anything is sent', () => {
  const h = boot();
  h.doc('<Window><Button/></Window>');
  const fn = h.d.csNameProblem;
  assert.ok(/keyword/.test(fn('class')));
  assert.ok(/keyword/.test(fn('int')));
  assert.ok(fn('9a') && fn('a-b') && fn(''));
  assert.strictEqual(fn('Title'), '');
  const v = h.d.valueProblemKind;
  assert.ok(v('thickness', '1,2,3') && v('thickness', 'abc') && v('number', '12px') && v('brush', 'banana') && v('bool', 'yes'));
  assert.strictEqual(v('thickness', '16,8'), '');
  assert.strictEqual(v('brush', '#2D6CDF'), '');
  assert.strictEqual(v('brush', '{DynamicResource Accent}'), '');
  assert.strictEqual(v('number', '14'), '');
});

test('IsVisible inside a drawer has an "Only while the drawer is open" switch that hides it in a closed Compact drawer', () => {
  const h = boot();
  h.doc('<Window><DrawerPage DrawerLayoutBehavior="CompactInline"><DrawerPage.Drawer><StackPanel><TextBlock Text="Home" IsVisible="{Binding $parent[DrawerPage].IsOpen}"/><TextBlock Text="Other"/></StackPanel></DrawerPage.Drawer><ContentPage/></DrawerPage></Window>');
  assert.ok(h.$$('.dp-body .hidden-ctl').length === 1, 'the bound control is hidden while the drawer is closed');
  h.d.setSelection(['0.0.0.1']);
  const chk = h.$('.pg-whenopen input');
  assert.ok(chk, 'the switch shows for a control in the drawer');
  chk.checked = true;
  chk.dispatchEvent(new h.window.Event('change'));
  const m = h.all('ops').pop();
  assert.ok(m && JSON.stringify(m).includes('$parent[DrawerPage].IsOpen'), JSON.stringify(m));
});

test('Create class: a folder is picked from the project folders or typed, and the class is requested with it', () => {
  const h = boot();
  h.doc('<Window><Button/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'projectFolders', items: ['', 'Models', 'Models/Navigation'], root: 'Demo' } }));
  h.d.openModelClassDialog();
  const dlg = h.$('.mc-dialog');
  assert.ok(dlg, 'the dialog opens');
  const sel = dlg.querySelector('.fp-sel');
  eq([...sel.options].map((o) => o.value), ['', 'Models', 'Models/Navigation', '__new']);
  const name = dlg.querySelector('input[aria-label="Class name"]');
  name.value = 'class';
  name.dispatchEvent(new h.window.Event('input'));
  assert.ok(dlg.querySelector('.rd-create').disabled, 'a keyword is refused');
  name.value = 'NavItem';
  name.dispatchEvent(new h.window.Event('input'));
  sel.value = 'Models/Navigation';
  sel.dispatchEvent(new h.window.Event('change'));
  assert.ok(/Demo\.Models\.Navigation/.test(dlg.querySelector('.fp-ns').textContent), dlg.querySelector('.fp-ns').textContent);
  // the properties are a list: two rows to start, Add property adds one, each has a name and a type
  assert.strictEqual(dlg.querySelectorAll('.mc-prop').length, 2);
  dlg.querySelector('.mc-add').click();
  const rowsIn = dlg.querySelectorAll('.mc-prop-name');
  assert.strictEqual(rowsIn.length, 3);
  rowsIn[2].value = 'Count';
  rowsIn[2].dispatchEvent(new h.window.Event('input'));
  const ty = dlg.querySelectorAll('.mc-prop-type')[2];
  ty.value = 'int';
  ty.dispatchEvent(new h.window.Event('change'));
  dlg.querySelectorAll('.mc-prop .qe-x')[1].click();
  dlg.querySelector('.rd-create').click();
  eq(h.last('createModelClass'), { type: 'createModelClass', name: 'NavItem', folder: 'Models/Navigation', props: [{ name: 'Title', type: 'string' }, { name: 'Count', type: 'int' }] });
  // a new nested folder is typed, and a bad one is refused
  h.d.openModelClassDialog();
  const d2 = h.$('.mc-dialog');
  const s2 = d2.querySelector('.fp-sel');
  s2.value = '__new';
  s2.dispatchEvent(new h.window.Event('change'));
  const fresh = d2.querySelector('.fp-new');
  assert.ok(!fresh.hidden);
  d2.querySelector('input[aria-label="Class name"]').value = 'Thing';
  d2.querySelector('input[aria-label="Class name"]').dispatchEvent(new h.window.Event('input'));
  fresh.value = '9bad folder';
  fresh.dispatchEvent(new h.window.Event('input'));
  assert.ok(d2.querySelector('.rd-create').disabled);
  fresh.value = 'Data/Items';
  fresh.dispatchEvent(new h.window.Event('input'));
  assert.ok(!d2.querySelector('.rd-create').disabled);
  d2.querySelector('.rd-create').click();
  assert.strictEqual(h.last('createModelClass').folder, 'Data/Items');
});


test('the Code-behind list shows the classes of the project with their folder, and a click opens the file', () => {
  const h = boot();
  h.doc('<Window><Button/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'projectClasses', items: [
    { name: 'NavItem', ns: 'Demo.Models.Navigation', folder: 'Models/Navigation', file: 'Models/Navigation/NavItem.cs', props: 2 },
  ] } }));
  h.$('[data-side="code"]').click();
  const row = [...h.$$('#code-list .side-row')].find((r) => r.textContent.includes('NavItem'));
  assert.ok(row, 'the class is listed');
  assert.ok(row.textContent.includes('Models/Navigation/') && row.textContent.includes('2 properties'));
  row.click();
  eq(h.last('openClassFile'), { type: 'openClassFile', file: 'Models/Navigation/NavItem.cs' });
});

test('ContentControl: a plain snippet, its text or child, a hint when empty, and what a binding shows', () => {
  const h = boot();
  h.doc('<Window><StackPanel><ContentControl Content="{Binding SelectedPage}"/><ContentControl><TextBlock Text="Inside"/></ContentControl><ContentControl Content="Hello"/><ContentControl/></StackPanel></Window>');
  const t = h.d.S.catalog.types.ContentControl;
  assert.ok(t && t.container === 'single' && t.contentProp === 'Content', 'the catalog knows it as a one child container');
  assert.ok(!/Binding/.test(t.snippet), 'a new one does not bind to a property that may not exist');
  const hints = h.$$('.empty-hint').map((x) => x.textContent);
  assert.ok(hints.includes('Shows {Binding SelectedPage}'));
  assert.ok(hints.includes('Drop content here'));
  const surface = h.$('#surface-inner').textContent;
  assert.ok(surface.includes('Inside') && surface.includes('Hello'));
});


test('a resource of the project can be edited in the Resources panel: one value, or its Light and Dark values', () => {
  const h = boot();
  h.doc('<Window><Button/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'PrimaryColor', kind: 'color', value: '#c6613f', source: 'App.axaml' },
    { key: 'PrimaryBackground', kind: 'color', value: '#FFF', source: 'App.axaml', themes: { Light: { value: '#FFF' }, Dark: { value: '#191919' } } },
    { key: 'Radius', kind: 'corner', value: '8', source: 'App.axaml' },
    { key: 'SystemAccentColor', kind: 'color', value: '#0078D7', source: 'Fluent theme' },
  ] } }));
  h.$('[data-side="resources"]').click();
  const row = (k) => h.$('#res-list .side-row[data-res-key="' + k + '"]');
  // a plain colour: a picker and a text box, checked before sending
  row('PrimaryColor').click();
  const ed = row('PrimaryColor').nextElementSibling;
  assert.ok(ed && ed.classList.contains('res-edit') && !ed.hidden, 'the editor opens under the row');
  ed.querySelector('.res-edit-pick').click();
  assert.strictEqual(h.$('.cp-pop .cp-hex').value, '#C6613F', 'the picker opens on the color');
  h.$('.cp-pop').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const VALUE = '.res-edit-row:not(.res-edit-key)';
  const inp = ed.querySelector(VALUE + ' input[type="text"]');
  inp.value = 'banana';
  inp.dispatchEvent(new h.window.Event('change'));
  assert.ok(!h.last('setResourceValue'), 'a bad colour is not sent');
  assert.ok(!ed.querySelector(VALUE + ' .cs-err').hidden);
  inp.value = '2F6FED';
  inp.dispatchEvent(new h.window.Event('change'));
  eq(h.last('setResourceValue'), { type: 'setResourceValue', key: 'PrimaryColor', value: '#2F6FED', source: 'App.axaml' });
  // a themed one: a Light and a Dark line
  row('PrimaryBackground').click();
  const ed2 = row('PrimaryBackground').nextElementSibling;
  const lines = ed2.querySelectorAll(VALUE);
  assert.strictEqual(lines.length, 2);
  ed2.querySelector('.res-edit-pick').click();
  assert.strictEqual(h.$('.cp-pop .cp-hex').value, '#FFFFFF', 'a #FFF shows as white in the picker');
  h.$('.cp-pop').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const dark = lines[1].querySelector('input[type="text"]');
  dark.value = '#202020';
  dark.dispatchEvent(new h.window.Event('change'));
  eq(h.last('setResourceValue'), { type: 'setResourceValue', key: 'PrimaryBackground', value: '#202020', theme: 'Dark', source: 'App.axaml' });
  // a corner radius checks its numbers
  row('Radius').click();
  const r3 = row('Radius').nextElementSibling.querySelector(VALUE + ' input[type="text"]');
  r3.value = '1,2,3';
  r3.dispatchEvent(new h.window.Event('change'));
  assert.strictEqual(h.last('setResourceValue').key, 'PrimaryBackground', 'three numbers are refused');
  // the Fluent theme's own resources cannot be edited
  row('SystemAccentColor').click();
  assert.ok(!(row('SystemAccentColor').nextElementSibling || {}).classList || !row('SystemAccentColor').nextElementSibling.classList.contains('res-edit'));
});

test('a resource key is renamed from its editor or its menu, never to a taken or bad key, and never a Fluent one', () => {
  const h = boot();
  h.doc('<Window><Button/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'PrimaryColor', kind: 'color', value: '#c6613f', source: 'App.axaml' },
    { key: 'Radius', kind: 'corner', value: '8', source: 'Theme.axaml' },
    { key: 'SystemAccentColor', kind: 'color', value: '#0078D7', source: 'Fluent theme' },
  ] } }));
  h.$('[data-side="resources"]').click();
  const row = (k) => h.$('#res-list .side-row[data-res-key="' + k + '"]');
  row('PrimaryColor').click();
  const key = row('PrimaryColor').nextElementSibling.querySelector('.res-edit-key input');
  assert.strictEqual(key.value, 'PrimaryColor', 'the editor starts with the key');
  for (const bad of ['Radius', '9lives', 'two words']) {
    key.value = bad;
    key.dispatchEvent(new h.window.Event('change'));
    assert.ok(!h.last('renameResource'), bad + ' is refused');
    assert.ok(!key.parentElement.querySelector('.cs-err').hidden);
  }
  key.value = 'Brand';
  key.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter' }));
  eq(h.last('renameResource'), { type: 'renameResource', key: 'PrimaryColor', source: 'App.axaml', to: 'Brand' });
  // the menu asks the host for the new key
  const menuOf = (k) => { row(k).dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 })); return [...h.window.document.querySelectorAll('#ctxmenu .ctx-item')]; };
  const rename = menuOf('Radius').find((b) => b.textContent.includes('Rename key'));
  assert.ok(rename, 'Rename key... is in the menu');
  rename.click();
  eq(h.last('renameResource'), { type: 'renameResource', key: 'Radius', source: 'Theme.axaml' });
  assert.ok(!menuOf('SystemAccentColor').some((b) => b.textContent.includes('Rename key')), 'a Fluent key cannot be renamed');
});

test('a ListBox class styles its items in an Items panel: every item, hover, pressed, selected and selected hover', () => {
  const h = boot();
  h.doc('<Window><ListBox Classes="nav"/></Window>');
  const res = (items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items } }));
  res([{ key: 'ListBox.nav', kind: 'style', value: '', source: 'App.axaml', setters: [] },
    { key: 'ListBox.nav ListBoxItem', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Padding', value: '0' }] },
    { key: 'ListBox.nav ListBoxItem:selected', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'CornerRadius', value: '6' }] }]);
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  const entry = dlg.querySelector('.class-dropdown');
  assert.ok(entry && entry.textContent.includes('Items') && entry.textContent.includes('2 values'), entry && entry.textContent);
  entry.click();
  assert.deepStrictEqual(h.$$('.class-dialog .class-dd-part').map((b) => b.dataset.part), ['item', 'pointerover', 'pressed', 'selected', 'selectedhover']);
  assert.ok(h.$('.class-dialog').textContent.includes('Writes ListBox.nav ListBoxItem'));
  assert.ok(!h.$('.class-dialog .cs-itempad-input'), 'the lone padding field is gone');
  h.$('.class-dialog .class-dd-part[data-part="selected"]').click();
  const dlg2 = h.$('.class-dialog');
  assert.ok(dlg2.textContent.includes('Writes ListBox.nav ListBoxItem:selected'));
  const chosen = dlg2.querySelector('.class-stage .selected-item');
  assert.ok(chosen, 'the preview shows a chosen item');
  assert.strictEqual(chosen.style.borderRadius, '6px 6px 6px 6px');
  dlg2.querySelector('.class-add-open').click();
  const offered = h.$('.add-prop-dialog').textContent;
  assert.ok(offered.includes('To ListBox.nav ListBoxItem:selected'));
  assert.ok(!offered.includes('SelectionMode'), 'the properties of an item, not of the ListBox');
});


test('a ListBox takes fixed items: Add Item in its menu, Add Item After on an item, and none when it uses ItemsSource', () => {
  const h = boot();
  h.doc('<Window><StackPanel><ListBox><ListBoxItem Content="Item 1"/></ListBox><ListBox ItemsSource="{Binding NavItems}"/></StackPanel></Window>');
  const open = (e) => {
    e.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    return h.$$('#ctxmenu .ctx-item');
  };
  const pick = (e, label) => { const b = open(e).find((x) => x.firstChild.textContent.startsWith(label)); assert.ok(b, label + ' is in the menu'); return b; };
  const [fixed, bound] = h.$$('.t-ListBox');
  pick(fixed, 'Add Item').click();
  eq(h.last('ops').ops[0], { type: 'insert', parent: '0.0', tag: 'ListBoxItem', attrs: { Content: 'Item 2' } });
  pick(h.$('.t-ListBoxItem'), 'Add Item After').click();
  eq(h.last('ops').ops[0], { type: 'insert', parent: '0.0', tag: 'ListBoxItem', attrs: { Content: 'Item 2' }, index: 1 });
  assert.ok(pick(bound, 'Add Item').classList.contains('disabled'), 'a list on ItemsSource cannot take fixed items');
  pick(bound, 'Use items written here').click();
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.1'], changes: { ItemsSource: null } });
  assert.ok(h.$$('.tb-item').some((e) => e.dataset.tag === 'ListBoxItem'), 'ListBoxItem is in the toolbox');
});


test('a list whose template shows a class takes items of that class: drawn by the template, added, and edited as data', () => {
  const h = boot();
  h.doc('<Window xmlns:nav="using:Demo.Navigation"><ListBox><ListBox.ItemTemplate><DataTemplate x:DataType="nav:NavItem"><TextBlock Text="{Binding Title}"/></DataTemplate></ListBox.ItemTemplate><nav:NavItem Title="Todos" Page="TodoList"/></ListBox></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'listItemTypes', items: [{ name: 'NavItem', ns: 'Demo.Navigation', members: [
    { name: 'Icon', type: 'string', kind: 'string' }, { name: 'Page', type: 'NavPage', kind: 'enum', values: ['TodoList', 'Profile', 'Settings'] }, { name: 'Title', type: 'string', kind: 'string' }] }] } }));
  // drawn through the template with its values
  const item = h.$('.data-item');
  assert.ok(item && item.textContent.includes('Todos'), 'the item shows its Title through the template');
  // Add NavItem in the list menu writes the class, with the namespace for its prefix
  h.$('.t-ListBox').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  const add = h.$$('#ctxmenu .ctx-item').find((x) => x.firstChild.textContent === 'Add NavItem');
  assert.ok(add, 'the menu names the class');
  add.click();
  eq(h.last('ops').ops[0], { type: 'insert', parent: '0', tag: 'NavItem', ns: 'Demo.Navigation', attrs: { Title: 'Item 2' } });
  // selected, its properties are its class's: Page is a list of the enum values
  h.d.setSelection(['0.1']);
  const page = h.$('#props-body .data-item-form select[aria-label="Page"]');
  assert.ok(page, 'Page is a dropdown');
  assert.deepStrictEqual([...page.options].map((o) => o.value), ['', 'TodoList', 'Profile', 'Settings']);
  assert.strictEqual(page.value, 'TodoList');
  page.value = 'Profile';
  page.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.1'], changes: { Page: 'Profile' } });
  // an icon property: typed path data, or the icon set
  assert.ok(h.$('#props-body .data-item-form .data-icon-pick'), 'Icon has an Icons button');
  assert.ok(!h.$('#props-body .data-item-form [data-prop="Title"] .data-icon-pick'), 'Title has none');
  const icon = h.$('#props-body .data-item-form input[aria-label="Icon"]');
  icon.value = 'M0,0 L10,10';
  icon.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.1'], changes: { Icon: 'M0,0 L10,10' } });
  h.$('#props-body .data-item-form .data-icon-pick').click();
  assert.ok(h.$('.icon-dialog, .ip-dialog, [aria-label*="icon" i][role="dialog"]') || h.doc.body.textContent.includes('7,000'), 'the icon set opens');
  const title = h.$('#props-body .data-item-form input[aria-label="Title"]');
  title.value = '';
  title.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0], { type: 'setProps', paths: ['0.1'], changes: { Title: null } });
});

test('a list on ItemsSource="{StaticResource K}" shows, adds to and edits the items of that list resource', () => {
  const h = boot();
  h.doc('<Window xmlns:nav="using:Demo.Navigation" xmlns:generic="clr-namespace:System.Collections.Generic;assembly=System.Collections"><Window.Resources><generic:List x:Key="TodoItems" x:TypeArguments="nav:NavItem"><nav:NavItem Title="Todos" Page="TodoList"/></generic:List></Window.Resources><StackPanel><ListBox ItemsSource="{StaticResource TodoItems}"><ListBox.ItemTemplate><DataTemplate x:DataType="nav:NavItem"><TextBlock Text="{Binding Title}"/></DataTemplate></ListBox.ItemTemplate></ListBox></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'listItemTypes', items: [{ name: 'NavItem', ns: 'Demo.Navigation', members: [
    { name: 'Page', type: 'NavPage', kind: 'enum', values: ['TodoList', 'Profile'] }, { name: 'Title', type: 'string', kind: 'string' }] }] } }));
  const item = h.$('.res-item');
  assert.ok(item && item.textContent.includes('Todos'), 'the resource item is drawn through the template');
  const path = item.dataset.path;
  // Add NavItem writes into the resource list, not into the ListBox
  h.$('.t-ListBox').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  const add = h.$$('#ctxmenu .ctx-item').find((x) => x.firstChild.textContent === 'Add NavItem');
  assert.ok(add && !add.classList.contains('disabled'), 'enabled for a resource list');
  add.click();
  const op = h.last('ops').ops[0];
  assert.strictEqual(op.parent, path.slice(0, path.lastIndexOf('.')), 'into the resource');
  eq(op.attrs, { Title: 'Item 2' });
  // a resource item is selected and edited like an item written in the list
  h.d.setSelection([path]);
  const page = h.$('#props-body .data-item-form select[aria-label="Page"]');
  assert.ok(page && page.value === 'TodoList');
  page.value = 'Profile';
  page.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0], { type: 'setProps', paths: [path], changes: { Page: 'Profile' } });
});


test('a list with a class template offers to share its items as a resource, and to show the items of one', () => {
  const h = boot();
  h.doc('<Window xmlns:nav="using:Demo.Navigation"><StackPanel><ListBox><ListBox.ItemTemplate><DataTemplate x:DataType="nav:NavItem"><TextBlock Text="{Binding Title}"/></DataTemplate></ListBox.ItemTemplate></ListBox><ListBox/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'listItemTypes', items: [], lists: [{ key: 'TodoItems', itemType: 'nav:NavItem' }] } }));
  const open = (e) => { e.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); return h.$$('#ctxmenu .ctx-item'); };
  const [withTpl, plain] = h.$$('.t-ListBox');
  open(withTpl).find((x) => x.firstChild.textContent === 'Share Items as a Resource...').click();
  eq(h.last('shareListItems'), { type: 'shareListItems', path: '0.0' });
  open(withTpl).find((x) => x.firstChild.textContent === 'Show Items of TodoItems').click();
  eq(h.last('useListResource'), { type: 'useListResource', path: '0.0', key: 'TodoItems' });
  const items = open(plain);
  assert.ok(items.find((x) => x.firstChild.textContent.startsWith('Share Items as a Resource (')).classList.contains('disabled'), 'needs an item template');
  assert.ok(items.some((x) => x.firstChild.textContent === 'Show Items of TodoItems'), 'a list with no template can still show them');
});


test('a ComboBox offers to fill itself with the values of each enum of the project, and shows them', () => {
  const h = boot();
  h.doc('<Window xmlns:nav="using:Demo.Navigation"><StackPanel><ComboBox SelectedIndex="1"><nav:NavPage>TodoList</nav:NavPage><nav:NavPage>Profile</nav:NavPage></ComboBox></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'listItemTypes', items: [], lists: [], enums: [{ name: 'NavPage', ns: 'Demo.Navigation', values: ['TodoList', 'Profile'] }] } }));
  assert.ok(h.$('.t-ComboBox').textContent.includes('Profile'), 'the selected enum value shows');
  h.$('.t-ComboBox').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  h.$$('#ctxmenu .ctx-item').find((x) => x.firstChild.textContent === 'Fill with NavPage Values').click();
  eq(h.last('fillWithEnum'), { type: 'fillWithEnum', path: '0.0', name: 'NavPage' });
});


test('a ComboBox in a page whose data has an enum property offers to choose that property from the enum values', () => {
  const h = boot();
  h.doc('<UserControl><StackPanel><ComboBox ItemsSource="{Binding Status, Mode=TwoWay}"/></StackPanel></UserControl>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: { className: 'TodoTask', source: 'x:DataType', props: [], members: [{ name: 'Status', type: 'TaskStatus', kind: 'other', nullable: false }], types: {} } } }));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'listItemTypes', items: [], lists: [], enums: [{ name: 'TaskStatus', ns: 'Demo.Todos', values: ['Completed', 'Waiting'] }] } }));
  h.$('.t-ComboBox').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  const labels = h.$$('#ctxmenu .ctx-item').map((x) => x.firstChild.textContent);
  assert.ok(!labels.includes('Fill with TaskStatus Values'), 'a plain fill is not offered while ItemsSource is set');
  h.$$('#ctxmenu .ctx-item').find((x) => x.firstChild.textContent === 'Choose Status from TaskStatus Values').click();
  eq(h.last('fillWithEnum'), { type: 'fillWithEnum', path: '0.0', name: 'TaskStatus', bind: 'Status' });
});


test('a ComboBox class can remove its default look and style its dropdown in the studio', () => {
  const h = boot();
  h.doc('<Window><ComboBox Classes="SelectInput"/></Window>');
  const res = (items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items } }));
  res([{ key: 'ComboBox.SelectInput', kind: 'style', value: '', source: 'App.axaml', setters: [] },
    { key: 'ComboBox.SelectInput /template/ Border#PopupBorder', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'CornerRadius', value: '8' }] }]);
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  dlg.querySelector('.class-default').click();
  assert.ok(h.$('.class-dialog .class-bare-go'), 'Remove default look is offered for a ComboBox class');
  h.$('.class-dialog .class-bare-go').click();
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'ComboBox.SelectInput', bare: true });
  // the Dropdown entry edits the popup's border with the studio's own rows
  h.$('.class-dialog .class-dropdown').click();
  const dlg2 = h.$('.class-dialog');
  assert.ok(dlg2.textContent.includes('Writes ComboBox.SelectInput /template/ Border#PopupBorder'));
  assert.ok(dlg2.textContent.includes('CornerRadius'), 'the value it has is listed');
  // the preview shows the ComboBox open, with the dropdown's values on its list
  const pop = dlg2.querySelector('.class-stage .pv-dropdown');
  assert.ok(pop, 'the preview draws the dropdown open');
  assert.strictEqual(pop.style.borderRadius, '8px 8px 8px 8px');
  dlg2.querySelector('.class-add-open').click();
  const offered = h.$('.add-prop-dialog').textContent;
  assert.ok(offered.includes('To ComboBox.SelectInput /template/ Border#PopupBorder'));
  assert.ok(offered.includes('BorderBrush') && offered.includes('BoxShadow'), 'the properties of a Border are offered');
  assert.ok(!offered.includes('PlaceholderText') && !offered.includes('MaxDropDownHeight'), 'not the ones of the ComboBox');
  // the Selected part: its own rule, the item's properties, and the chosen item in the preview takes its values
  res([{ key: 'ComboBox.SelectInput', kind: 'style', value: '', source: 'App.axaml', setters: [] },
    { key: 'ComboBox.SelectInput ComboBoxItem:selected', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'CornerRadius', value: '6' }] }]);
  h.$('.class-dialog .class-dropdown').click();
  h.$('.class-dialog .class-dd-part[data-part="selected"]').click();
  const dlg3 = h.$('.class-dialog');
  assert.ok(dlg3.textContent.includes('Writes ComboBox.SelectInput ComboBoxItem:selected'));
  const chosen = dlg3.querySelector('.class-stage .pv-dropdown .selected-item');
  assert.ok(chosen, 'the open preview has a chosen item');
  assert.strictEqual(chosen.style.borderRadius, '6px 6px 6px 6px');
  const hasDd = h.$('.class-dialog .class-dropdown').textContent;
  assert.ok(hasDd.includes('1 value'), hasDd);
});



test('every sidebar resizes from a wide handle: the left panels share one width, Properties, and the Class studio columns', () => {
  const h = boot();
  h.doc('<Window><Button Classes="pri"/></Window>');
  const drag = (handle, dx) => {
    handle.dispatchEvent(new h.window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 300 }));
    handle.dispatchEvent(new h.window.MouseEvent('pointermove', { bubbles: true, clientX: 300 + dx }));
    handle.dispatchEvent(new h.window.MouseEvent('pointerup', { bubbles: true, clientX: 300 + dx }));
  };
  const left = h.$('#split-l');
  assert.strictEqual(left.getAttribute('role'), 'separator');
  assert.ok(left.classList.contains('resizer'));
  drag(left, 40);
  const w = h.$('#toolbox').style.width;
  assert.ok(/px$/.test(w), 'the toolbox took a width: ' + w);
  for (const q of ['#side-code', '#side-res', '#side-tree']) assert.strictEqual(h.$(q).style.width, w, q + ' shares it');
  h.$('#rail [data-side="resources"]').click();
  drag(left, 30);
  assert.ok(!h.$('#side-res').hidden && /px$/.test(h.$('#side-res').style.width), 'Resources resizes too');
  assert.strictEqual(h.$('#toolbox').style.width, h.$('#side-res').style.width);
  left.dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true }));
  assert.strictEqual(h.$('#side-res').style.width, '', 'a double-click gives the default width back');
  const right = h.$('#split-r');
  right.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  assert.ok(/px$/.test(h.$('#props').style.width), 'arrow keys resize Properties');
  h.d.setSelection(['0']);
  const dlg = openClassEditor(h);
  const grips = dlg.querySelectorAll('.cs-main > .cs-resizer');
  assert.strictEqual(grips.length, 2, 'the class list and the edit panel have handles');
  grips[1].dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
  assert.ok(/px$/.test(dlg.querySelector('.cs-panel').style.width));
});

test('a class is renamed from the class studio title or the Resources menu, never to a taken or bad name', () => {
  const h = boot();
  h.doc('<Window><Button Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: 'Background: Red', source: 'App.axaml', setters: [{ property: 'Background', value: 'Red' }] },
    { key: 'Button.ghost', kind: 'style', value: 'Background: Transparent', source: 'App.axaml', setters: [{ property: 'Background', value: 'Transparent' }] },
  ] } }));
  h.$('[data-side="resources"]').click();
  const famRow = [...h.window.document.querySelectorAll('#res-list .side-row')].find((r) => r.textContent.includes('Button.primary'));
  assert.ok(famRow, 'the class is listed');
  famRow.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
  const item = [...h.window.document.querySelectorAll('#ctxmenu .ctx-item')].find((b) => b.textContent === 'Rename class...');
  assert.ok(item, 'Rename class... is in the menu');
  item.click();
  eq(h.last('renameClass'), { type: 'renameClass', control: 'Button', cls: 'primary' });
  // the class studio: Rename turns the name in the title into a text box
  famRow.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
  [...h.window.document.querySelectorAll('#ctxmenu .ctx-item')].find((b) => b.textContent.startsWith('Edit class')).click();
  h.$('.class-dialog .class-rename').click();
  const input = h.$('.class-dialog .class-rename-field input');
  assert.strictEqual(input.value, 'primary');
  const enter = () => input.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const before = h.sent ? h.sent.length : 0;
  for (const bad of ['ghost', 'two words']) {
    input.value = bad;
    enter();
    assert.ok(!h.$('.class-dialog .class-rename-field .cs-err').hidden, bad + ' is refused');
  }
  assert.strictEqual(h.last('renameClass').to, undefined, 'nothing renamed yet');
  input.value = 'accent';
  enter();
  eq(h.last('renameClass'), { type: 'renameClass', control: 'Button', cls: 'primary', to: 'accent' });
  assert.ok(h.$('.class-dialog .cs-title').textContent.includes('accent'), 'the studio follows the new name');
  assert.ok(!h.$('.class-dialog .class-rename-field'));
  void before;
});

test('the color picker takes hex, RGB or a name, moves as it is typed, and picks on Enter', () => {
  const h = boot();
  h.doc('<Window><Border Background="#2F6FED"/></Window>');
  h.d.setSelection(['0']);
  h.$('#props-body .pg-row[data-prop="Background"] .pg-swatch').click();
  const pop = h.$('.cp-pop');
  const hex = pop.querySelector('.cp-hex');
  const rgb = pop.querySelector('.cp-rgb');
  const type = (i, v, enter) => { i.value = v; i.dispatchEvent(new h.window.Event('input')); if (enter) i.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter' })); };
  type(rgb, 'rgb(255, 0, 0)');
  assert.strictEqual(hex.value, '#FF0000', 'RGB typed moves the picker');
  assert.strictEqual(pop.querySelector('.cp-hue').value, '0');
  type(rgb, '0, 128, 0', true);
  eq(h.last('ops').ops[0].changes, { Background: '#008000' });
  type(hex, '#802F6FED', true);
  eq(h.last('ops').ops[0].changes, { Background: '#802F6FED' });
  assert.strictEqual(rgb.value, '47, 111, 237, 0.5');
  type(rgb, 'rgba(47, 111, 237, 0.25)', true);
  eq(h.last('ops').ops[0].changes, { Background: '#402F6FED' });
  const before = h.last('ops');
  type(hex, 'not a color', true);
  assert.ok(hex.classList.contains('bad') && !pop.querySelector('.cp-err').hidden);
  assert.strictEqual(h.last('ops'), before, 'nothing is sent for a bad color');
  // the text box of the property also takes rgb()
  const t = h.$('#props-body .pg-row[data-prop="Background"] .pg-input');
  t.value = 'rgb(16, 32, 48)';
  t.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops[0].changes, { Background: '#102030' });
});

test('every color field has the picker, and no browser color input is left', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'ui', 'designer.js'), 'utf8');
  assert.ok(!/type\s*=\s*'color'/.test(src), 'no <input type="color">');
});

test('a light and dark color suggests dark from light and light from dark, and has no Or use list', () => {
  const h = boot();
  boot12(h);
  setRes(h, [
    { key: 'Button.primary', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#2F6FED' }] },
    { key: 'Other', kind: 'brush', value: '#FF0000', source: 'App.axaml' },
  ]);
  h.$$('.class-dialog .style-prop').find((b) => b.textContent === 'Background').click();
  h.$$('.class-dialog .class-color-mode').find((b) => b.dataset.mode === 'themes').click();
  const card = () => h.$('.class-dialog .class-color');
  assert.ok(!card().textContent.includes('Or use') && !card().querySelector('.cs-res-chip'), 'no Or use list');
  const hexes = () => [...card().querySelectorAll('.class-tone-hex')].map((i) => i.value);
  const [light] = hexes();
  const dark = hexes()[1];
  card().querySelector('.class-suggest-light-draft').click();
  assert.notStrictEqual(hexes()[0], light, 'the light tone is suggested from the dark one');
  assert.strictEqual(hexes()[1], dark, 'the dark tone stays');
  card().querySelector('.class-suggest-draft').click();
  assert.ok(/^#[0-9A-F]{6}$/.test(hexes()[1]));
  // the big swatch of a tone opens the picker
  card().querySelector('.cs-tone .cp-swatch').click();
  assert.ok(h.$('.cp-pop'));
});

test('a Grid lists its columns and rows with a size, a Min and a Max each, and sends every change', () => {
  const h = boot();
  h.doc('<Window><Grid ColumnDefinitions="*,Auto"><Button/></Grid></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', text: '<Window><Grid ColumnDefinitions="*,Auto"><Button/></Grid></Window>', tree: { path: '', tag: 'Window', local: 'Window', attrs: {}, locked: [], text: '', propElements: [], hasPropElements: false, children: [{ path: '0', tag: 'Grid', local: 'Grid', attrs: { ColumnDefinitions: '*,Auto' }, locked: [], text: '', propElements: [], hasPropElements: false, tracks: { ColumnDefinitions: [{ size: '*' }, { size: 'Auto' }], RowDefinitions: [] }, children: [{ path: '0/0', tag: 'Button', local: 'Button', attrs: {}, locked: [], text: '', propElements: [], hasPropElements: false, children: [] }] }] } } }));
  h.d.setSelection(['0']);
  const ed = h.$('#props-body .pg-row[data-prop="ColumnDefinitions"] .gt-editor');
  assert.ok(ed, 'the columns editor is shown');
  const rows = ed.querySelectorAll('.gt-row:not(.gt-head)');
  assert.strictEqual(rows.length, 2);
  const max = rows[0].querySelector('.gt-max');
  max.value = '480';
  max.dispatchEvent(new h.window.Event('change'));
  eq(h.last('setGridTracks'), { type: 'setGridTracks', path: '0', prop: 'ColumnDefinitions', tracks: [{ size: '*', max: '480' }, { size: 'Auto' }] });
  // a Min above the Max is refused
  const min = rows[0].querySelector('.gt-min');
  min.value = '900';
  min.dispatchEvent(new h.window.Event('change'));
  assert.strictEqual(h.last('setGridTracks').tracks[0].min, undefined);
  rows[1].querySelector('.gt-del').click();
  eq(h.last('setGridTracks').tracks, [{ size: '*', max: '480' }]);
  // no rows yet: Add row splits it in two
  h.$('#props-body .pg-row[data-prop="RowDefinitions"] .gt-add').click();
  eq(h.last('setGridTracks'), { type: 'setGridTracks', path: '0', prop: 'RowDefinitions', tracks: [{ size: '*' }, { size: '*' }] });
});

test('after a column is removed the list is drawn again from the new Grid, and Text writes columns the old way', () => {
  const h = boot();
  const node = (cols) => ({ path: '', tag: 'Window', local: 'Window', attrs: {}, locked: [], text: '', propElements: [], hasPropElements: false, children: [{ path: '0', tag: 'Grid', local: 'Grid', attrs: { ColumnDefinitions: cols.map((c) => c.size).join(',') }, locked: [], text: '', propElements: [], hasPropElements: false, tracks: { ColumnDefinitions: cols, RowDefinitions: [] }, children: [] }] });
  const send = (cols) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'doc', text: '<Window><Grid/></Window>', tree: node(cols) } }));
  h.doc('<Window><Grid ColumnDefinitions="*,Auto,100"/></Window>');
  send([{ size: '*', max: '480' }, { size: 'Auto' }, { size: '100' }]);
  h.d.setSelection(['0']);
  const rows = () => h.$$('#props-body .pg-row[data-prop="ColumnDefinitions"] .gt-row:not(.gt-head)');
  assert.strictEqual(rows().length, 3);
  rows()[1].querySelector('.gt-del').click();
  eq(h.last('setGridTracks').tracks, [{ size: '*', max: '480' }, { size: '100' }]);
  // the host answers with the new Grid: two rows, each with its own values (not "*,100" pasted in every box)
  send([{ size: '*', max: '480' }, { size: '100' }]);
  eq(rows().map((r) => [r.querySelector('.gt-size').value, r.querySelector('.gt-min').value, r.querySelector('.gt-max').value]), [['*', '', '480'], ['100', '', '']]);
  // Text: the old way, limits kept by position
  h.$('#props-body .pg-row[data-prop="ColumnDefinitions"] .gt-mode-b[data-mode="text"]').click();
  const inp = h.$('#props-body .pg-row[data-prop="ColumnDefinitions"] .gt-text-input');
  assert.strictEqual(inp.value, '*,100');
  assert.ok(h.$('#props-body .pg-row[data-prop="ColumnDefinitions"] .gt-note').textContent.includes('1 column has a Min or Max'));
  assert.ok(h.$('#props-body .pg-row[data-prop="RowDefinitions"] .gt-text-input'), 'rows switch too');
  inp.value = '2*, auto, 50';
  inp.dispatchEvent(new h.window.Event('change'));
  eq(h.last('setGridTracks').tracks, [{ size: '2*', max: '480' }, { size: 'Auto' }, { size: '50' }]);
  const before = h.last('setGridTracks');
  inp.value = '*,wide';
  inp.dispatchEvent(new h.window.Event('change'));
  assert.strictEqual(h.last('setGridTracks'), before, 'a bad size is not sent');
  assert.strictEqual(inp.value, '*,100', 'and the text goes back');
  // the mode is kept: a new Grid shows Text too
  send([{ size: '*' }]);
  assert.strictEqual(h.$('#props-body .pg-row[data-prop="ColumnDefinitions"] .gt-text-input').value, '*');
  h.$('#props-body .pg-row[data-prop="ColumnDefinitions"] .gt-mode-b[data-mode="list"]').click();
  assert.strictEqual(rows().length, 1);
});

test('New styled class cards show the same drawing as the toolbox tile, and the control itself when there is none', () => {
  const h = boot();
  h.doc('<Window><Grid/></Window>');
  const tool = (t) => h.$('#toolbox-list .tb-item[data-tag="' + t + '"]');
  tool('Button').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  h.$('#tool-peek .tp-style').click();
  const card = (t) => h.$('.new-class-dialog .nc-card[data-type="' + t + '"]');
  for (const t of ['Button', 'TextBox', 'CheckBox']) {
    const drawing = card(t).querySelector('.nc-thumb.nc-thumb-tool .tb-prev');
    assert.ok(drawing, t + ' uses the toolbox drawing');
    assert.strictEqual(drawing.innerHTML, tool(t).querySelector('.tb-prev').innerHTML, t + ' is drawn as on its tile');
    assert.ok(/theme-pane-(light|dark)/.test(card(t).querySelector('.nc-thumb').className), t + ' card has a theme');
  }
  // a control with no toolbox drawing is drawn live
  const live = [...h.$$('.new-class-dialog .nc-card')].find((c) => !h.window.TOOL_PREVIEWS[c.dataset.type]);
  assert.ok(live, 'some control has no toolbox drawing');
  assert.ok(!live.querySelector('.nc-thumb-tool') && live.querySelector('.nc-thumb'), live.dataset.type + ' is drawn live');
});

test('the New styled class cards follow the VS Code theme, not the canvas theme', () => {
  for (const [bodyClass, pane] of [['vscode-dark', 'theme-pane-dark'], ['vscode-light', 'theme-pane-light'], ['vscode-high-contrast', 'theme-pane-dark']]) {
    const h = boot();
    h.document.body.classList.add(bodyClass);
    h.doc('<Window><Grid/></Window>');
    const tool = (t) => h.$('#toolbox-list .tb-item[data-tag="' + t + '"]');
    tool('Button').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    h.$('#tool-peek .tp-style').click();
    const thumb = h.$('.new-class-dialog .nc-card[data-type="Button"] .nc-thumb');
    assert.ok(thumb.classList.contains(pane), bodyClass + ' gives ' + pane + ', got ' + thumb.className);
  }
});

test('New resource has one Style class tile and no Control style; every control of a type is the checkbox in the next step', () => {
  const h = boot();
  h.doc('<Window><Grid/></Window>');
  h.$('#rail .rail-btn[data-side="resources"]').click();
  Array.from(h.$$('#side-res button')).find((b) => b.textContent === '+ Resource').click();
  const kinds = h.$$('.res-dialog .rd-kind').map((b) => b.dataset.kind);
  assert.ok(kinds.length, 'the New resource dialog is open');
  assert.ok(kinds.includes('styleClass'), 'Style class is offered');
  assert.ok(!kinds.includes('styleType'), 'Control style is gone');
  h.$('.res-dialog .rd-kind[data-kind="styleClass"]').click();
  assert.ok(h.$('.new-class-dialog'), 'Style class opens the New styled class step');
});

test('in the color menu a resource with a light and a dark tone shows half and half, others one color', () => {
  const h = boot();
  h.doc('<Window><Border Background="#2F6FED"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Surface', kind: 'brush', value: '#FFFFFF', source: 'App.axaml', themes: { Light: { value: '#FFFFFF' }, Dark: { value: '#202020' } } },
    { key: 'Accent', kind: 'brush', value: '#D97757', source: 'App.axaml' },
  ] } }));
  h.d.setSelection(['0']);
  h.$('#props-body .pg-row[data-prop="Background"] .cm-trigger').click();
  const sw = (k) => h.$$('.cm-pop .cm-item').find((b) => b.dataset.value === '{DynamicResource ' + k + '}').querySelector('.cm-sw').style.background;
  const split = sw('Surface');
  assert.ok(/linear-gradient\(135deg/.test(split), 'split: ' + split);
  assert.ok(/(#fff|255, 255, 255)/i.test(split) && /(#202020|32, 32, 32)/i.test(split), 'both tones: ' + split);
  assert.ok(!/gradient/.test(sw('Accent')), 'one tone stays one color: ' + sw('Accent'));
  // the property button shows the chosen resource split too
  h.$$('.cm-pop .cm-item').find((b) => b.dataset.value === '{DynamicResource Surface}').click();
});

test('after Enter commits a property the keyboard stays in that box, even when the rows are drawn again', () => {
  const h = boot();
  h.doc('<Window><Border/></Window>');
  h.d.setSelection(['0']);
  const box = () => h.$('#props-body .pg-row[data-prop="Width"] input');
  const inp = box();
  inp.focus();
  inp.value = '120';
  inp.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  inp.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  // the host answers with the edited file: Width is now set, so the panel is built again
  h.doc('<Window><Border Width="120"/></Window>');
  const now = box();
  assert.ok(now, 'Width row is there');
  assert.equal(h.document.activeElement, now, 'focus is in the Width box');
  assert.equal(now.value, '120');
});

test('the Bindings tab follows an inner data context and sets one with x:DataType', () => {
  const h = boot();
  h.doc('<Window><StackPanel DataContext="{Binding Selected}" x:DataType="local:Person"><TextBlock/></StackPanel><Border><TextBlock/></Border></Window>');
  const person = { className: 'Person', source: 'x:DataType', context: 'Selected', dataType: 'local:Person', props: ['Name'], members: [{ name: 'Name', type: 'string', kind: 'string' }, { name: 'Age', type: 'int', kind: 'number' }], types: {} };
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: {
    className: 'MainWindow', source: 'code-behind', props: ['Title2'], types: {},
    members: [{ name: 'Title2', type: 'string', kind: 'string' }, { name: 'Selected', type: 'Person?', kind: 'other' }, { name: 'Count', type: 'int', kind: 'number' }],
    scopes: { 0: person },
  } } }));
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  const options = () => [...h.$$('.bd-row[data-prop="Text"] option')].map((o) => o.value).filter(Boolean);
  // inside the StackPanel: the Person members
  h.d.setSelection(['0.0']);
  assert.ok(h.$('.bd-source').textContent.includes('Person (DataContext Selected)'), h.$('.bd-source').textContent);
  assert.ok(options().includes('Name') && !options().includes('Title2'), options().join());
  // outside it: the window's
  h.d.setSelection(['1.0']);
  assert.ok(options().includes('Title2') && !options().includes('Name'));
  // the StackPanel itself: its data context box picks from the window's class properties only
  h.d.setSelection(['0']);
  const pick = h.$('.bd-context-pick');
  assert.ok(pick, 'data context box');
  eq([...pick.options].map((o) => o.value), ['', 'Selected']);
  assert.strictEqual(pick.value, 'Selected');
  assert.ok(!h.$('.bd-row[data-prop="DataContext"]'), 'no plain DataContext row next to the box');
  // the Border sets one
  h.d.setSelection(['1']);
  h.$('.bd-context-pick').value = 'Selected';
  h.$('.bd-context-pick').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  eq(h.last('setDataContext'), { type: 'setDataContext', path: '1', member: 'Selected' });
  // the root has no box: its data is the view's
  h.d.setSelection(['']);
  assert.ok(!h.$('.bd-context-pick'));
});

test('a DataContext binding with no x:DataType offers to add it', () => {
  const h = boot();
  h.doc('<Window><StackPanel DataContext="{Binding Selected}"><TextBlock/></StackPanel></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: {
    className: 'MainWindow', source: 'code-behind', props: [], types: {},
    members: [{ name: 'Selected', type: 'Person?', kind: 'other' }],
    scopes: { 0: { className: 'Person', source: 'DataContext', context: 'Selected', props: [], members: [{ name: 'Name', type: 'string', kind: 'string' }], types: {} } },
  } } }));
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  h.d.setSelection(['0']);
  const add = h.$$('.bd-context button').find((b) => b.textContent === 'Add x:DataType');
  assert.ok(add, 'Add x:DataType button');
  add.click();
  eq(h.last('setDataContext'), { type: 'setDataContext', path: '0', member: 'Selected' });
});

test('the data context box leaves out .NET value types such as Guid and DateTime', () => {
  const h = boot();
  h.doc('<Window><StackPanel/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'bindables', info: {
    className: 'Vm', source: 'x:DataType', props: [], types: {},
    members: [{ name: 'Id', type: 'Guid', kind: 'other' }, { name: 'At', type: 'DateTime?', kind: 'other' }, { name: 'Owner', type: 'Person', kind: 'other' }],
  } } }));
  h.$$('.ptab').find((b) => b.dataset.tab === 'bindings').click();
  h.d.setSelection(['0']);
  eq([...h.$('.bd-context-pick').options].map((o) => o.value), ['', 'Owner']);
});
