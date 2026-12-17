// Create component (work in progress): the AXAML and C# a component is made of, recording its states, the classes
// of its parts, and the component section of the designer.
const test = require('node:test');
const assert = require('node:assert');
const c = require('../out/axaml/component');
const { editStyleRule } = require('../out/axaml/resources');
const { parseAxaml, getAttr, localName } = require('../out/axaml/parser');
const { boot } = require('./designerHarness');
const eq = (x, y, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(x)), y, m);

const SOURCE = 'Components/SearchBar.axaml';
/** A component with a TextBox and a Button in a horizontal StackPanel, as the toolbox would leave it. */
function searchBar() {
  return c.componentAxaml('App.Components', 'SearchBar').replace('<StackPanel Spacing="8">\n    </StackPanel>',
    '<StackPanel Spacing="8" Orientation="Horizontal">\n        <TextBox Foreground="#333333" Background="Transparent" PlaceholderText="Search" />\n        <Button Content="X" />\n    </StackPanel>');
}
const selectors = (text) => {
  const out = [];
  const walk = (n) => { if (localName(n.name) === 'Style') out.push(getAttr(n, 'Selector').value); n.children.forEach(walk); };
  walk(parseAxaml(text).root);
  return out;
};
const setters = (text, selector) => {
  let found = null;
  const walk = (n) => { if (localName(n.name) === 'Style' && getAttr(n, 'Selector').value === selector) found = n; n.children.forEach(walk); };
  walk(parseAxaml(text).root);
  return found ? Object.fromEntries(found.children.map((s) => [getAttr(s, 'Property').value, getAttr(s, 'Value').value])) : null;
};

// ---------------------------------------------------------------- files

test('a new component is a marked UserControl with its own Styles and a code-behind ready for states', () => {
  const ax = c.componentAxaml('App.Components', 'SearchBar');
  assert.ok(c.isComponentText(ax));
  assert.ok(!c.isComponentText('<UserControl x:Class="A.B" />'));
  const root = parseAxaml(ax).root;
  assert.strictEqual(localName(root.name), 'UserControl', 'the mark above the root does not hide it');
  assert.deepStrictEqual(c.componentInfo(root), { name: 'SearchBar', ns: 'App.Components', prefix: 'local' });
  assert.ok(root.children.some((n) => n.name === 'UserControl.Styles'));
  const cs = c.componentCs('App.Components', 'SearchBar');
  assert.match(cs, /public partial class SearchBar : UserControl/);
  assert.match(cs, /protected override void OnPropertyChanged\(AvaloniaPropertyChangedEventArgs change\)/);
  assert.deepStrictEqual(c.componentStates(cs), []);
});

test('a typed state gets an Is property and a pseudo-class, and names Avalonia owns are refused', () => {
  assert.deepStrictEqual(c.stateNames('Loading'), { label: 'Loading', pc: 'loading', prop: 'IsLoading' });
  assert.deepStrictEqual(c.stateNames('has error'), { label: 'Has error', pc: 'has-error', prop: 'HasError' });
  assert.deepStrictEqual(c.stateNames('IsBusy'), { label: 'Busy', pc: 'busy', prop: 'IsBusy' });
  assert.strictEqual(c.stateNames('  '), null);
  assert.match(c.stateProblem(c.stateNames('pointerover'), []), /Avalonia sets itself/);
  assert.match(c.stateProblem(c.stateNames('loading'), [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]), /already a state/);
});

test('adding a state writes the property and the line that turns its pseudo-class on; removing takes both out', () => {
  let cs = c.componentCs('App.Components', 'SearchBar');
  const a = c.addComponentState(cs, 'SearchBar', 'Loading');
  assert.strictEqual(a.error, undefined);
  cs = a.text;
  assert.match(cs, /public static readonly StyledProperty<bool> IsLoadingProperty =/);
  assert.match(cs, /AvaloniaProperty\.Register<SearchBar, bool>\(nameof\(IsLoading\)\);/);
  assert.match(cs, /base\.OnPropertyChanged\(change\);\n\s+if \(change\.Property == IsLoadingProperty\) PseudoClasses\.Set\(":loading", IsLoading\);/);
  cs = c.addComponentState(cs, 'SearchBar', 'has error').text;
  assert.deepStrictEqual(c.componentStates(cs).map((s) => s.prop + ' ' + s.pc), ['IsLoading loading', 'HasError has-error']);
  assert.match(c.addComponentState(cs, 'SearchBar', 'Loading').error, /already a state/);
  const r = c.removeComponentState(cs, 'SearchBar', 'loading');
  assert.strictEqual(r.prop, 'IsLoading');
  assert.ok(!/IsLoading/.test(r.text), r.text);
  assert.deepStrictEqual(c.componentStates(r.text).map((s) => s.pc), ['has-error']);
  assert.ok(!/\n\s*\n\s*\n/.test(r.text), 'no double blank lines are left');
});

test('a code-behind without OnPropertyChanged gets the override with the state line', () => {
  const cs = 'using Avalonia.Controls;\n\nnamespace A;\n\npublic partial class Card : UserControl\n{\n    public Card()\n    {\n        InitializeComponent();\n    }\n}\n';
  assert.match(c.addComponentState(cs, 'Card', 'Selected').error, /Avalonia sets itself/, 'ListBoxItem owns :selected');
  const out = c.addComponentState(cs, 'Card', 'Loading').text;
  assert.match(out, /\}\n\n    protected override void OnPropertyChanged\(AvaloniaPropertyChangedEventArgs change\)\n    \{\n        base\.OnPropertyChanged\(change\);\n        if \(change\.Property == IsLoadingProperty\) PseudoClasses\.Set\(":loading", IsLoading\);\n    \}\n\}\n$/);
  assert.match(out, /^using Avalonia;$/m);
});

// ---------------------------------------------------------------- recording

test('recording the component itself writes a state rule on it', () => {
  const r = c.recordState(searchBar(), 'pointerover', [{ path: '', property: 'Background', value: '#EEF1F4' }]);
  assert.strictEqual(r.error, undefined);
  assert.deepStrictEqual(setters(r.text, 'local|SearchBar:pointerover'), { Background: '#EEF1F4' });
});

test('recording a part names it, moves its own value into the look the state starts from, and wins on its template', () => {
  let ax = searchBar();
  const r = c.recordState(ax, 'loading', [{ path: '1.0', property: 'Background', value: '#FFF8E1' }, { path: '1.1', property: 'IsVisible', value: 'False' }]);
  assert.strictEqual(r.error, undefined);
  ax = r.text;
  assert.match(ax, /<TextBox Foreground="#333333" PlaceholderText="Search" x:Name="textBox" \/>/, 'Background left the TextBox, which got a name');
  assert.deepStrictEqual(setters(ax, 'TextBox#textBox'), { Background: 'Transparent' }, 'its own value is the look before loading');
  assert.deepStrictEqual(setters(ax, 'local|SearchBar:loading TextBox#textBox'), { Background: '#FFF8E1' });
  assert.deepStrictEqual(setters(ax, 'local|SearchBar:loading TextBox#textBox /template/ Border#PART_BorderElement'), { Background: '#FFF8E1' }, 'Fluent paints TextBox backgrounds on PART_BorderElement');
  assert.deepStrictEqual(setters(ax, 'local|SearchBar:loading Button#button'), { IsVisible: 'False' });
  // a selector that ends in a bare #name does not build: the XAML compiler needs the type (AVLN2200)
  assert.ok(selectors(ax).every((x) => !/(^|\s)#\w+(\.[\w-]+)*$/.test(x)), selectors(ax).join(' | '));
  const order = selectors(ax);
  assert.ok(order.indexOf('TextBox#textBox') < order.indexOf('local|SearchBar:loading TextBox#textBox'), 'states come after the looks they start from: ' + order.join(' | '));
  // an empty value takes the property out, and an empty rule goes too
  ax = c.recordState(ax, 'loading', [{ path: '1.0', property: 'Background', value: '' }]).text;
  assert.ok(!selectors(ax).some((s) => s.startsWith('local|SearchBar:loading TextBox#textBox')), selectors(ax).join(' | '));
});

test('Normal writes to the look the states start from and takes the value off the element', () => {
  let ax = c.recordState(searchBar(), 'loading', [{ path: '1.0', property: 'Foreground', value: '#999999' }]).text;
  ax = c.recordState(ax, '', [{ path: '1.0', property: 'Foreground', value: '#111111' }]).text;
  assert.deepStrictEqual(setters(ax, 'TextBox#textBox'), { Foreground: '#111111' });
  assert.ok(!/<TextBox[^>]*Foreground=/.test(ax));
});

test('a component without its Styles or its prefix gets both when a state is recorded', () => {
  const ax = '<!-- Component made with Avalonia UI Maker -->\n<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="A.Card">\n    <Border Background="White" />\n</UserControl>\n';
  const r = c.recordState(ax, 'disabled', [{ path: '0', property: 'Opacity', value: '0.5' }]);
  assert.strictEqual(r.error, undefined);
  assert.match(r.text, /xmlns:local="using:A"/);
  assert.strictEqual(r.selectPath, '1', 'the Border moved below the new Styles');
  assert.deepStrictEqual(setters(r.text, 'local|Card:disabled Border#border'), { Opacity: '0.5' });
  assert.match(c.recordState(ax, 'loading', [{ path: '0', property: 'Classes', value: 'x' }]).error, /cannot change by state/);
});

test('a base rule follows the classes of its part, so it still beats them', () => {
  let ax = c.createComponentClass(searchBar(), '1.0').text;
  ax = c.recordState(ax, 'loading', [{ path: '1.0', property: 'PlaceholderText', value: 'Searching' }]).text;
  assert.deepStrictEqual(setters(ax, 'TextBox#textBox.input'), { PlaceholderText: 'Search' });
});

// ---------------------------------------------------------------- classes of the parts

test('Design this TextBox gives it a class of the component that starts from its look', () => {
  const r = c.createComponentClass(searchBar(), '1.0');
  assert.strictEqual(r.error, undefined);
  assert.strictEqual(r.type, 'TextBox');
  assert.strictEqual(r.cls, 'input');
  assert.deepStrictEqual(r.moved, ['Foreground', 'Background']);
  assert.match(r.text, /<TextBox PlaceholderText="Search" Classes="input" \/>/);
  assert.deepStrictEqual(setters(r.text, 'TextBox.input'), { Foreground: '#333333', Background: 'Transparent' });
  const again = c.createComponentClass(r.text, '1.0');
  assert.ok(again.existed, 'a part that has one keeps it');
  assert.strictEqual(again.cls, 'input');
  assert.match(c.createComponentClass(searchBar(), '').error, /component itself/);
  // a second class goes before the states, so the states still win over it
  let ax = c.recordState(r.text, 'loading', [{ path: '1.1', property: 'IsVisible', value: 'False' }]).text;
  ax = c.createComponentClass(ax, '1.1').text;
  const order = selectors(ax);
  assert.ok(order.indexOf('Button.action') < order.indexOf('local|SearchBar:loading Button#button'), order.join(' | '));
});

test('the class editor writes a component class into the component, never into App.axaml', () => {
  let ax = c.recordState(searchBar(), 'loading', [{ path: '1.1', property: 'IsVisible', value: 'False' }]).text;
  const r = editStyleRule(ax, 'Button.action', 'Foreground', '#2F6FED');
  assert.strictEqual(r.error, undefined);
  assert.ok(!/Application\.Styles/.test(r.text));
  const order = selectors(r.text);
  assert.ok(order.indexOf('Button.action') < order.indexOf('local|SearchBar:loading Button#button'), order.join(' | '));
  // recording while the class is open: the class's values for that state, mirrored on the template part
  ax = editStyleRule(r.text, 'local|SearchBar:loading TextBox.input', 'BorderBrush', '#E5484D').text;
  assert.deepStrictEqual(setters(ax, 'local|SearchBar:loading TextBox.input /template/ Border#PART_BorderElement'), { BorderBrush: '#E5484D' });
});

test('a state rule gets the prefix it names, and removing a state removes its rules', () => {
  const noPrefix = searchBar().replace(' xmlns:local="using:App.Components"', '').replace('\n             xmlns:local="using:App.Components"', '');
  assert.ok(!/xmlns:local/.test(noPrefix));
  assert.match(c.ensureComponentPrefix(noPrefix, 'local|SearchBar:loading TextBox.input'), /xmlns:local="using:App.Components"/);
  assert.strictEqual(c.ensureComponentPrefix(noPrefix, 'TextBox.input'), noPrefix);
  const ax = c.recordState(searchBar(), 'loading', [{ path: '1.0', property: 'Background', value: '#FFF8E1' }]).text;
  const out = c.removeStateRules(ax, 'loading').text;
  assert.ok(!/:loading/.test(out));
  assert.ok(/#textBox/.test(out), 'the look before loading stays');
});

// ---------------------------------------------------------------- the component section of the designer

/** The style rules of the component's own Styles, as the host lists them. */
function resourcesOf(text) {
  const out = [];
  const walk = (n) => {
    if (localName(n.name) === 'Style') out.push({ key: getAttr(n, 'Selector').value, kind: 'style', source: SOURCE, value: '', setters: n.children.map((s) => ({ property: getAttr(s, 'Property').value, value: getAttr(s, 'Value').value })) });
    n.children.forEach(walk);
  };
  walk(parseAxaml(text).root);
  return out;
}
function openComponent(text, states) {
  const h = boot();
  const send = (msg) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: msg }));
  h.send = send;
  h.load = (t, st) => {
    send({ type: 'resources', items: resourcesOf(t) });
    h.doc(t, { kind: 'UserControl', component: { name: 'SearchBar', ns: 'App.Components', prefix: 'local', source: SOURCE, states: st || [], hasCode: true } });
  };
  h.load(text, states);
  return h;
}
const select = (h, path) => { h.mouse(h.$('.ctl[data-path="' + path + '"]'), 'mousedown'); h.mouse(h.window, 'mouseup'); };

test('a component opens with its bar: WIP, Design and API, and its states; other files do not', () => {
  const h = openComponent(searchBar(), [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]);
  assert.ok(h.document.body.classList.contains('component-mode'), 'the section is purple');
  assert.ok(!h.$('#compbar').hidden);
  assert.strictEqual(h.$('.cb-name').textContent, 'SearchBar');
  assert.strictEqual(h.$('.cb-wip').textContent, 'WIP');
  eq(h.$$('.cb-chip').map((b) => b.firstChild.textContent), ['Normal', 'Hover', 'Focused', 'Disabled', 'Loading', '+ State']);
  assert.ok(h.$('.cb-chip[data-pc=""]').classList.contains('on'));
  assert.ok(h.$('#comp-rec').hidden);
  h.doc('<Window x:Class="A.W"><Button /></Window>');
  assert.ok(h.$('#compbar').hidden);
  assert.ok(!h.document.body.classList.contains('component-mode'));
});

test('picking a state records: purple banner and outline, and property changes go into that state only', () => {
  const h = openComponent(searchBar(), [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]);
  select(h, '1.0');
  h.$('.cb-chip[data-pc="loading"]').click();
  assert.ok(h.document.body.classList.contains('comp-recording'));
  assert.ok(!h.$('#comp-rec').hidden);
  assert.match(h.$('#comp-rec').textContent, /Recording Loading: every change applies only while loading/);
  assert.match(h.$('#rec-badge').textContent, /Recording Loading/);
  const before = h.all('ops').length;
  const fs = h.$('.pg-row[data-prop="FontSize"] .pg-input');
  fs.value = '15';
  fs.dispatchEvent(new h.window.Event('change'));
  const rec = h.last('compRecord');
  eq(rec, { type: 'compRecord', pc: 'loading', items: [{ path: '1.0', property: 'FontSize', value: '15' }] });
  assert.strictEqual(h.all('ops').length, before, 'nothing was set on the TextBox itself');
  h.$('.cr-stop').click();
  assert.ok(!h.document.body.classList.contains('comp-recording'));
  assert.ok(h.$('#comp-rec').hidden);
});

test('recorded values show on the canvas and in purple rows while their state is picked', () => {
  const ax = c.recordState(searchBar(), 'loading', [{ path: '1.0', property: 'FontSize', value: '18' }]).text;
  const h = openComponent(ax, [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]);
  select(h, '1.0');
  assert.strictEqual(h.d.findByPath(h.d.S.tree, '1.0').attrs.FontSize, undefined, 'Normal does not have it');
  assert.match(h.$('#rec-badge').textContent, /also changes while/);
  h.$('#rec-badge .rb-chip').click();
  assert.strictEqual(h.d.S.compRec, 'loading', 'the chip records that state');
  assert.strictEqual(h.d.findByPath(h.d.S.tree, '1.0').attrs.FontSize, '18');
  assert.ok(h.$('.pg-row[data-prop="FontSize"]').classList.contains('rec-own'));
  assert.strictEqual(h.$('.pg-row[data-prop="FontSize"] .pg-input').value, '18');
  assert.strictEqual(h.$('.cb-chip[data-pc="loading"] .cb-n').textContent, '1');
  // taking it out of the state
  h.$('#rec-badge .rb-chip').click();
  eq(h.last('compRecord').items, [{ path: '1.0', property: 'FontSize', value: '' }]);
});

test('in Normal a property a state also sets goes to the look the states start from', () => {
  const ax = c.recordState(searchBar(), 'loading', [{ path: '1.0', property: 'FontSize', value: '18' }]).text;
  const h = openComponent(ax, [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]);
  select(h, '1.0');
  const fs = h.$('.pg-row[data-prop="FontSize"] .pg-input');
  fs.value = '13';
  fs.dispatchEvent(new h.window.Event('change'));
  eq(h.last('compRecord'), { type: 'compRecord', pc: '', items: [{ path: '1.0', property: 'FontSize', value: '13' }] });
  const w = h.$('.pg-row[data-prop="Width"] .pg-input');
  w.value = '200';
  w.dispatchEvent(new h.window.Event('change'));
  eq(h.last('ops').ops, [{ type: 'setProps', paths: ['1.0'], changes: { Width: '200' } }], 'other properties stay on the element');
});

test('right-click a part: Design this TextBox, then Edit TextBox.input in the class editor under the bar', () => {
  const h = openComponent(searchBar());
  const items = (path) => {
    h.$('.ctl[data-path="' + path + '"]').dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    return h.$$('#ctxmenu .ctx-item').map((e) => e.firstChild.textContent);
  };
  assert.strictEqual(items('1.0')[0], 'Design this TextBox');
  h.$$('#ctxmenu .ctx-item')[0].click();
  eq(h.last('compClass'), { type: 'compClass', path: '1.0' });
  const made = c.createComponentClass(searchBar(), '1.0').text;
  h.load(made);
  h.send({ type: 'compOpenClass', ctlType: 'TextBox', cls: 'input', path: '1.0' });
  const studio = h.$('.class-studio');
  assert.ok(studio && studio.classList.contains('in-comp'), 'the class editor sits inside the component');
  assert.match(h.$('.class-crumb').textContent, /SearchBar/);
  assert.match(h.$('.cs-saved').textContent, /Only inside SearchBar, saved in Components\/SearchBar\.axaml/);
  h.$('.class-crumb').click();
  assert.ok(!h.$('.class-studio'));
  assert.strictEqual(items('1.0')[0], 'Edit TextBox.input');
});

test('recording while the class editor is open writes the class for that state only', () => {
  const made = c.createComponentClass(searchBar(), '1.0').text;
  const h = openComponent(made, [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]);
  h.send({ type: 'compOpenClass', ctlType: 'TextBox', cls: 'input', path: '1.0' });
  h.$('.cb-chip[data-pc="loading"]').click();
  assert.match(h.$('.class-rec').textContent, /only while SearchBar is loading/);
  assert.match(h.$('.cs-panel-head').textContent, /local\|SearchBar:loading TextBox\.input/);
  // picking a state of the class stops recording
  h.$('.class-state[data-state="normal"]').click();
  assert.strictEqual(h.d.S.compRec, null);
  assert.ok(!h.$('.class-rec'));
});

test('+ State names the state as code will, and the new state starts recording', () => {
  const h = openComponent(searchBar());
  h.$('.cb-chip.add').click();
  const inp = h.$('#comp-pop .cb-form-input');
  inp.value = 'Loading';
  inp.dispatchEvent(new h.window.Event('input'));
  assert.match(h.$('#comp-pop .cb-form-prev').textContent, /Adds IsLoading \(bool\) and the :loading state/);
  h.key('Enter', {}, inp);
  eq(h.last('compAddState'), { type: 'compAddState', label: 'Loading' });
  assert.ok(!h.$('#comp-pop'));
  h.send({ type: 'compStateAdded', pc: 'loading' });
  h.load(searchBar(), [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]);
  assert.strictEqual(h.d.S.compRec, 'loading');
  assert.ok(h.$('.cb-chip[data-pc="loading"]').classList.contains('on'));
});

test('the API view lists the Is properties, how a page uses them, and removes one on a second click', () => {
  const h = openComponent(searchBar(), [{ label: 'Loading', pc: 'loading', prop: 'IsLoading' }]);
  h.$('.cb-segb[data-view="api"]').click();
  assert.ok(!h.$('#comp-api').hidden);
  assert.ok(h.$('#canvas-wrap').hidden);
  assert.match(h.$('.ca-title').textContent, /API of SearchBar/);
  assert.strictEqual(h.$('.ca-card .ca-prop').textContent, 'IsLoading');
  assert.strictEqual(h.$('.ca-card .ca-pc').textContent, ':loading');
  assert.match(h.$('.ca-code').textContent, /<c:SearchBar IsLoading="\{Binding IsLoading\}" \/>/);
  const del = h.$('.ca-del');
  del.click();
  assert.strictEqual(h.all('compRemoveState').length, 0, 'the first click asks');
  del.click();
  eq(h.last('compRemoveState'), { type: 'compRemoveState', pc: 'loading' });
  h.$('.ca-rec').click();
  assert.strictEqual(h.d.S.compView, 'design');
  assert.strictEqual(h.d.S.compRec, 'loading');
});

test('the gallery offers Create component as work in progress', () => {
  const h = boot();
  h.doc('<Window x:Class="A.W"><Grid /></Window>');
  h.send = (msg) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: msg }));
  h.send({ type: 'pages', current: 'W.axaml', items: [{ name: 'W', file: 'W.axaml', kind: 'Window' }] });
  h.$('#page-add').click();
  const card = h.$$('.page-gallery .pg-card').find((e) => e.dataset.kind === 'Component');
  assert.ok(card);
  assert.match(card.textContent, /Component \(WIP\)/);
  card.click();
  eq(h.last('createComponent'), { type: 'createComponent' });
});

// ---------------------------------------------------------------- a new class scoped to the component

/** Opens New styled class, picks the control and types the class name. */
function newClass(h, type, name) {
  h.$('#rail .rail-btn[data-side="resources"]').click();
  [...h.$$('#side-res button')].find((b) => b.textContent === '+ Resource').click();
  h.$$('.rd-kind').find((b) => b.dataset.kind === 'styleClass').click();
  h.$('.new-class-dialog .nc-card[data-type="' + type + '"]').click();
  const n = h.$('.new-class-dialog .nc-name');
  n.value = name;
  n.dispatchEvent(new h.window.Event('input'));
}
const addForeground = (h) => {
  h.$('.class-dialog .class-add-open').click();
  h.$('.add-prop-wrap .add-prop-item[data-prop="Foreground"]').click();
};

test('in a component a new class is only for it by default, saved in the component', () => {
  const h = openComponent(searchBar());
  newClass(h, 'Button', 'ghost');
  const opts = h.$$('.new-class-dialog .nc-scope-opt');
  eq(opts.map((b) => b.textContent), ['Only inside SearchBar', 'In the whole app']);
  assert.strictEqual(h.$('.nc-scope-opt.on').dataset.scope, 'comp');
  assert.match(h.$('.nc-scope-why').textContent, /Saved in SearchBar\.axaml/);
  h.$('.new-class-dialog .nc-create').click();
  assert.ok(h.$('.class-studio.in-comp'), 'the editor opens inside the component');
  assert.match(h.$('.cs-saved').textContent, /Only inside SearchBar/);
  addForeground(h);
  eq(h.last('editStyle'), { type: 'editStyle', source: SOURCE, selector: 'Button.ghost', property: 'Foreground', value: '#FFFFFF' });
  assert.strictEqual(h.all('addResource').length, 0, 'nothing goes to App.axaml');
});

test('In the whole app saves the class in App.axaml, even from a component', () => {
  const h = openComponent(searchBar());
  newClass(h, 'Button', 'ghost');
  h.$('.nc-scope-opt[data-scope="app"]').click();
  assert.match(h.$('.nc-scope-why').textContent, /Saved in App\.axaml/);
  h.$('.new-class-dialog .nc-create').click();
  assert.ok(!h.$('.class-studio.in-comp'));
  addForeground(h);
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.ghost', property: 'Foreground', value: '#FFFFFF' });
});

test('an app class and a component class of the same name are edited each in its own file', () => {
  const h = openComponent(searchBar());
  h.send({ type: 'resources', items: [
    { key: 'Button.ghost', kind: 'style', value: '', source: 'App.axaml', setters: [{ property: 'Background', value: '#111111' }] },
    { key: 'Button.ghost', kind: 'style', value: '', source: SOURCE, setters: [{ property: 'Background', value: '#222222' }] },
  ] });
  newClass(h, 'Button', 'ghost');
  assert.match(h.$('.new-class-dialog').textContent, /Button\.ghost already exists/);
  h.$('.new-class-dialog .nc-create').click();
  assert.strictEqual(h.$('.class-dialog .style-set input').value, '#222222', 'the component\'s own');
  h.$('.class-dialog .class-done').click();
  newClass(h, 'Button', 'ghost');
  h.$('.nc-scope-opt[data-scope="app"]').click();
  h.$('.new-class-dialog .nc-create').click();
  const input = h.$('.class-dialog .style-set input');
  assert.strictEqual(input.value, '#111111', 'the app\'s');
  input.value = '#333333';
  input.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  eq(h.last('editStyle'), { type: 'editStyle', source: 'App.axaml', selector: 'Button.ghost', property: 'Background', value: '#333333' });
});

test('a class the component already has opens as the component\'s from its card in Properties', () => {
  const h = openComponent(c.createComponentClass(searchBar(), '1.0').text);
  h.d.setSelection(['1.0']);
  const edit = h.$('.class-card[data-cls="input"] .class-edit');
  assert.ok(edit, 'the TextBox shows its class card');
  edit.click();
  assert.ok(h.$('.class-studio.in-comp'));
  assert.match(h.$('.cs-saved').textContent, /Only inside SearchBar/);
});

test('outside a component the new class dialog does not ask where', () => {
  const h = boot();
  h.doc('<Window><Button Content="Save"/></Window>');
  newClass(h, 'Button', 'ghost');
  assert.strictEqual(h.$('.nc-scope'), null);
});

test('a component class is quick edited in the component, from Properties', () => {
  const h = openComponent(c.createComponentClass(searchBar(), '1.0').text);
  h.send({ type: 'resources', items: [{ key: 'TextBox.input', kind: 'style', value: '', source: SOURCE, setters: [{ property: 'Padding', value: '4' }] }] });
  h.d.setSelection(['1.0']);
  const card = h.$('#props-body .qe-card[data-cls="input"]');
  assert.match(card.textContent, /Only inside SearchBar/);
  const inp = card.querySelector('.qe-row[data-prop="Padding"] .qe-input');
  inp.value = '8';
  inp.dispatchEvent(new h.window.Event('change'));
  eq(h.last('editStyle'), { type: 'editStyle', source: SOURCE, selector: 'TextBox.input', property: 'Padding', value: '8' });
});

test('a Styles block added at the top of the file keeps the selection and the class editor on the same control', () => {
  const h = boot();
  const t1 = '<UserControl xmlns="https://github.com/avaloniaui"><StackPanel><TextBox Classes="input" Background="#FF0000"/></StackPanel></UserControl>';
  h.doc(t1);
  h.d.setSelection(['0.0']);
  h.$('#props-body .qe-card[data-cls="input"] .class-edit').click();
  assert.ok(h.$('.class-dialog .class-locals'), 'Background is set on the TextBox');
  h.doc('<UserControl xmlns="https://github.com/avaloniaui"><UserControl.Styles><Style Selector="TextBox.input"/></UserControl.Styles><StackPanel><TextBox Classes="input"/></StackPanel></UserControl>');
  eq(h.d.S.selection, ['1.0']);
  assert.strictEqual(h.d.S.classDialog.path, '1.0');
  assert.strictEqual(h.$('.class-dialog .class-locals'), null, 'the moved value is gone from the banner');
});
