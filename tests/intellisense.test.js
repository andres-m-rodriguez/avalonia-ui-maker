const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const I = require('../out/axaml/intellisense');

const at = (text) => {
  const i = text.indexOf('|');
  return I.contextAt(text.replace('|', ''), i);
};

test('context: element name after <', () => {
  const c = at('<Window>\n  <Gr|\n</Window>');
  assert.strictEqual(c.kind, 'element');
  assert.strictEqual(c.prefix, 'Gr');
  assert.strictEqual(c.parentTag, 'Window');
});

test('context: attribute name and value', () => {
  let c = at('<Grid>\n  <Button Content="a" Wid| />\n</Grid>');
  assert.strictEqual(c.kind, 'attrName');
  assert.strictEqual(c.tag, 'Button');
  assert.strictEqual(c.prefix, 'Wid');
  assert.ok(c.present.has('Content'));
  assert.strictEqual(c.parentTag, 'Grid');
  c = at('<Button HorizontalAlignment="Ce|" />');
  assert.strictEqual(c.kind, 'attrValue');
  assert.strictEqual(c.attr, 'HorizontalAlignment');
  assert.strictEqual(c.prefix, 'Ce');
});

test('context: text content, comments and closed tags are not completion sites', () => {
  assert.strictEqual(at('<Grid>\n  hello |\n</Grid>').kind, 'text');
  assert.strictEqual(at('<Grid><!-- <Bu| --></Grid>').kind, 'text');
  assert.strictEqual(at('<Button Content="a" />|').kind, 'text');
  assert.strictEqual(at('<Button Content=">" Wi| />').kind, 'attrName');
});

test('context: closing tag knows the open element', () => {
  const c = at('<Window><Grid><Button /></Grid></|');
  assert.strictEqual(c.kind, 'closing');
  assert.strictEqual(c.openStack[c.openStack.length - 1], 'Window');
  assert.deepStrictEqual(I.openElements('<A><B/><C></C><D>', 17), ['A', 'D']);
});

test('element completions include controls and Grid property elements', () => {
  const labels = I.elementCompletions('Grid', '').map((c) => c.label);
  assert.ok(labels.includes('Button'));
  assert.ok(labels.includes('Grid.RowDefinitions'));
  assert.ok(labels.includes('RowDefinition'));
  assert.ok(I.elementCompletions(undefined, 'but').some((c) => c.label === 'Button'));
  assert.ok(!I.elementCompletions(undefined, 'zzz').length);
});

test('attribute completions: no duplicates, attached props from parent', () => {
  const list = I.attributeCompletions('Button', new Set(['Content']), 'Grid');
  const labels = list.map((c) => c.label);
  assert.ok(!labels.includes('Content'));
  assert.ok(labels.includes('Click'));
  assert.ok(labels.includes('Grid.Row'));
  assert.strictEqual(new Set(labels).size, labels.length);
  const first = list.find((c) => c.label === 'Grid.Row');
  assert.strictEqual(first.sortText.startsWith('0'), true);
});

test('value completions: enums, bools, colors, handlers', () => {
  assert.deepStrictEqual(I.valueCompletions('Button', 'HorizontalAlignment', [], '').map((c) => c.label), ['Left', 'Center', 'Right', 'Stretch']);
  assert.deepStrictEqual(I.valueCompletions('Button', 'IsDefault', [], '').map((c) => c.label), ['True', 'False']);
  assert.ok(I.valueCompletions('Border', 'Background', [], '').some((c) => c.label === 'CornflowerBlue'));
  assert.deepStrictEqual(I.valueCompletions('Button', 'Click', ['Go', 'Stop'], '').map((c) => c.label), ['Go', 'Stop']);
  assert.deepStrictEqual(I.valueCompletions('Button', 'Nope', [], ''), []);
});

test('hover text', () => {
  assert.ok(I.hoverForElement('Button').includes('push button'));
  assert.ok(I.hoverForAttribute('Grid', 'RowDefinitions').includes('row heights'));
  assert.ok(I.hoverForAttribute('Button', 'Click').includes('RoutedEventArgs'));
  assert.strictEqual(I.hoverForElement('local:Whatever'), undefined);
});

test('hex colors use Avalonia ARGB order and round trip', () => {
  assert.deepStrictEqual(I.parseHexColor('#FF0000'), { a: 1, r: 1, g: 0, b: 0 });
  const c = I.parseHexColor('#80FF0000');
  assert.ok(Math.abs(c.a - 128 / 255) < 1e-9 && c.r === 1);
  assert.strictEqual(I.formatHexColor(c), '#80FF0000');
  assert.strictEqual(I.formatHexColor({ a: 1, r: 0, g: 0.5, b: 1 }), '#0080FF');
  assert.strictEqual(I.parseHexColor('red'), null);
  assert.strictEqual(I.parseHexColor('#12'), null);
  assert.strictEqual(I.isColorAttribute('Border', 'Background'), true);
  assert.strictEqual(I.isColorAttribute('Border', 'Padding'), false);
});

test('the catalog uses the Avalonia 12 PlaceholderText, never the obsolete Watermark', () => {
  const cat = require('../out/axaml/catalog');
  const I = require('../out/axaml/intellisense');
  const M = require('../out/axaml/model');
  const names = (tag) => cat.propsFor(tag).map((p) => p.name);
  for (const tag of ['TextBox', 'AutoCompleteBox', 'MaskedTextBox', 'NumericUpDown', 'CalendarDatePicker']) {
    assert.ok(names(tag).includes('PlaceholderText'), tag);
    assert.ok(!names(tag).includes('Watermark'), tag);
  }
  assert.ok(names('TextBox').includes('UseFloatingPlaceholder') && !names('TextBox').includes('UseFloatingWatermark'));
  assert.ok(cat.snippetFor('TextBox').includes('PlaceholderText="Enter text"'));
  for (const c of cat.CONTROLS) assert.ok(!/Watermark/.test(c.snippet || ''), c.tag + ' snippet');
  assert.ok(M.defaultSnippet('TextBox').includes('PlaceholderText='));
  assert.ok(cat.buildWebviewCatalog().snippets.TextBox.includes('PlaceholderText='));
  assert.ok(cat.buildWebviewCatalog().types.TextBox.props.some((p) => p.name === 'PlaceholderText'));
  // completions and hover follow
  const labels = I.attributeCompletions('TextBox', new Set(), 'Grid', []).map((x) => x.label);
  assert.ok(labels.includes('PlaceholderText') && !labels.includes('Watermark'));
  assert.ok(I.hoverForAttribute('TextBox', 'PlaceholderText'));
  // the VS Code snippets file too
  assert.ok(!/Watermark/.test(fs.readFileSync(path.join(__dirname, '..', 'snippets', 'axaml.json'), 'utf8')));
});

test('event argument types match Avalonia 12 (GotFocus is FocusChangedEventArgs)', () => {
  const { eventsFor } = require('../out/axaml/catalog');
  const gf = eventsFor('Button').find((e) => e.name === 'GotFocus');
  assert.ok(gf, 'GotFocus is listed for Button');
  assert.strictEqual(gf.args, 'Avalonia.Input.FocusChangedEventArgs');
});
