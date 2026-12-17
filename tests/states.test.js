const test = require('node:test');
const assert = require('node:assert');
const { setStateStyle, stateSelector } = require('../out/axaml/states');
const { parseAxaml } = require('../out/axaml/parser');

const TEXT = [
  '<Window xmlns="https://github.com/avaloniaui">',
  '    <ListBox ItemsSource="{Binding Items}">',
  '        <ListBox.ItemTemplate>',
  '            <DataTemplate><TextBlock Text="x"/></DataTemplate>',
  '        </ListBox.ItemTemplate>',
  '    </ListBox>',
  '    <Button Content="Save" />',
  '</Window>',
].join('\n');

test('the selector targets the item type for item controls and the element itself otherwise', () => {
  assert.strictEqual(stateSelector('ListBox', 'hover'), 'ListBoxItem:pointerover');
  assert.strictEqual(stateSelector('Button', 'pressed'), 'Button:pressed');
  assert.strictEqual(stateSelector('Button', 'nonsense'), null);
});

test('a hover background adds a Styles element with a Style and a Setter on the list', () => {
  const out = setStateStyle(TEXT, '0', 'hover', 'Background', 'Transparent');
  assert.ok(out.includes('<ListBox.Styles>'));
  assert.ok(out.includes('<Style Selector="ListBoxItem:pointerover">'));
  assert.ok(out.includes('<Setter Property="Background" Value="Transparent" />'));
  // the result still parses
  assert.strictEqual(parseAxaml(out).errors.length, 0);
});

test('a second property goes into the same Style, and changing a value updates the Setter', () => {
  let out = setStateStyle(TEXT, '0', 'hover', 'Background', 'Transparent');
  out = setStateStyle(out, '0', 'hover', 'Foreground', '{DynamicResource AccentBrush}');
  assert.strictEqual((out.match(/<Style Selector="ListBoxItem:pointerover">/g) || []).length, 1);
  assert.ok(out.includes('<Setter Property="Foreground" Value="{DynamicResource AccentBrush}" />'));
  out = setStateStyle(out, '0', 'hover', 'Background', '#ff0000');
  assert.ok(out.includes('<Setter Property="Background" Value="#ff0000" />'));
  assert.strictEqual(parseAxaml(out).errors.length, 0);
});

test('an empty value removes the override, and the Style goes when it is empty', () => {
  let out = setStateStyle(TEXT, '0', 'hover', 'Background', 'Transparent');
  out = setStateStyle(out, '0', 'hover', 'Background', '');
  assert.ok(!out.includes('Background" Value="Transparent'));
  assert.ok(!out.includes('ListBoxItem:pointerover'));
  assert.strictEqual(parseAxaml(out).errors.length, 0);
});

test('a state on a plain control writes into that control', () => {
  const out = setStateStyle(TEXT, '1', 'pressed', 'Opacity', '0.6');
  assert.ok(out.includes('<Button.Styles>'));
  assert.ok(out.includes('<Style Selector="Button:pressed">'));
  assert.strictEqual(parseAxaml(out).errors.length, 0);
});

test('an unknown state or property is refused', () => {
  assert.strictEqual(setStateStyle(TEXT, '1', 'sparkle', 'Opacity', '1'), null);
  assert.strictEqual(setStateStyle(TEXT, '1', 'hover', 'Margin', '1'), null);
});

test('a local Background on the element moves into a base Style, so the hover style can win', () => {
  const ax = '<Window>\n    <Button Content="Save" Background="#101010" />\n</Window>';
  const out = setStateStyle(ax, '0', 'hover', 'Background', '#2D6CDF');
  assert.ok(!/<Button[^>]*Background=/.test(out), 'the local value is removed from the tag');
  assert.ok(out.includes('<Style Selector="Button"><Setter Property="Background" Value="#101010" /></Style>'));
  assert.ok(out.includes('<Style Selector="Button:pointerover"><Setter Property="Background" Value="#2D6CDF" /></Style>'));
  assert.strictEqual(parseAxaml(out).errors.length, 0);
  // a second hover change reuses the same base style and does not move anything again
  const again = setStateStyle(out, '0', 'hover', 'Background', '#ffffff');
  assert.strictEqual((again.match(/Selector="Button"/g) || []).length, 1);
});

test('a Button state Background on the canvas also sets the template part rule', () => {
  const { setStateStyle } = require('../out/axaml/states');
  const xaml = '<Window xmlns="https://github.com/avaloniaui">\n  <Button Content="Save" />\n</Window>\n';
  const out = setStateStyle(xaml, '0', 'hover', 'Background', '#4a8cff');
  assert.ok(out.includes('Selector="Button:pointerover"'));
  assert.ok(out.includes('Selector="Button:pointerover /template/ ContentPresenter#PART_ContentPresenter"'));
  assert.ok(out.includes('Value="#4a8cff"'));
});
