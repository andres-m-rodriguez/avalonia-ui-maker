const test = require('node:test');
const assert = require('node:assert');
const { parseAxaml } = require('../out/axaml/parser');
const { applyEdits } = require('../out/axaml/edit');
const M = require('../out/axaml/model');
const R = require('../out/axaml/responsive');

const DOC = `<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="A.Plans">
    <Grid>
        <TextBlock Text="Choose a plan" />
        <StackPanel x:Name="cards" Orientation="Horizontal" Spacing="12">
            <Border />
        </StackPanel>
    </Grid>
</UserControl>
`;

test('parseQuery reads width ranges and refuses the rest', () => {
  assert.deepStrictEqual(R.parseQuery('max-width:599'), { max: 599 });
  assert.deepStrictEqual(R.parseQuery('min-width:1000'), { min: 1000 });
  // Avalonia 12.2.1 acts on the last condition of a joined query only, so the designer leaves those alone
  assert.strictEqual(R.parseQuery('min-width:600 and max-width:999'), null);
  assert.strictEqual(R.parseQuery('max-height:500'), null);
});

test('a Phone value moves the control value into a base Style and adds the rule', () => {
  const res = R.setSizeProps(DOC, ['0.1'], 'phone', { Orientation: 'Vertical' });
  assert.ifError(res.error);
  const t = res.text;
  assert.match(t, /<UserControl [^>]*Container\.Name="page" Container\.Sizing="Width">/);
  assert.doesNotMatch(t, /x:Name="cards" Orientation/);
  const rules = R.readSizeRules(parseAxaml(t).root);
  assert.strictEqual(rules.container, 'page');
  assert.deepStrictEqual(rules.base['StackPanel#cards'], { Orientation: 'Horizontal' });
  assert.strictEqual(rules.queries.length, 1);
  assert.strictEqual(rules.queries[0].range, 'phone');
  assert.deepStrictEqual(rules.queries[0].props['StackPanel#cards'], { Orientation: 'Vertical' });
  // the Styles went in first, so the StackPanel is now the second child of the Grid at index 1
  assert.deepStrictEqual(res.paths, ['1.1']);
  // base Style comes before the container query
  assert.ok(t.indexOf('<Style Selector="StackPanel#cards">') < t.indexOf('<ContainerQuery'));
});

test('resetting the last size rule puts the value back on the control and tidies up', () => {
  const t1 = R.setSizeProps(DOC, ['0.1'], 'phone', { Orientation: 'Vertical' }).text;
  const res = R.setSizeProps(t1, ['1.1'], 'phone', { Orientation: null });
  assert.ifError(res.error);
  assert.match(res.text, /<StackPanel x:Name="cards"[^>]*Orientation="Horizontal"/);
  assert.doesNotMatch(res.text, /UserControl\.Styles|ContainerQuery|<Style /);
});

test('a control with no name is named so the rule can find it', () => {
  const res = R.setSizeProps(DOC, ['0.0'], 'tablet', { FontSize: '18' });
  assert.ifError(res.error);
  assert.match(res.text, /<TextBlock Text="Choose a plan" x:Name="textBlock" \/>/);
  assert.match(res.text, /Query="max-width:999"/);
  assert.match(res.text, /<Style Selector="TextBlock#textBlock">\n\s+<Setter Property="FontSize" Value="18" \/>\n\s+<\/Style>/);
});

test('the root cannot have size rules', () => {
  const res = R.setSizeProps(DOC, [''], 'phone', { Background: 'Red' });
  assert.match(res.error, /same at every size/);
});

test('an every size edit of a ruled property goes to the base Style', () => {
  const t1 = R.setSizeProps(DOC, ['0.1'], 'phone', { Orientation: 'Vertical' }).text;
  const parsed = parseAxaml(t1);
  const res = M.applyOp(t1, parsed, { type: 'setProps', paths: ['1.1'], changes: { Orientation: 'Vertical', Spacing: '20' } });
  const t2 = applyEdits(t1, res.edits);
  const rules = R.readSizeRules(parseAxaml(t2).root);
  assert.deepStrictEqual(rules.base['StackPanel#cards'], { Orientation: 'Vertical' });
  assert.match(t2, /Spacing="20"/);
  assert.doesNotMatch(t2, /x:Name="cards" Orientation/);
});

test('an every size edit of a property ruled with no base value adds a base Style', () => {
  const t1 = R.setSizeProps(DOC, ['0.0'], 'phone', { FontSize: '14' }).text;
  const res = M.applyOp(t1, parseAxaml(t1), { type: 'setProps', paths: ['1.0'], changes: { FontSize: '24' } });
  const t2 = applyEdits(t1, res.edits);
  const rules = R.readSizeRules(parseAxaml(t2).root);
  assert.deepStrictEqual(rules.base['TextBlock#textBlock'], { FontSize: '24' });
  assert.ok(t2.indexOf('<Style Selector="TextBlock#textBlock">') < t2.indexOf('<ContainerQuery'));
});

test('the Tablet query goes before the Phone query, so Phone wins where both apply', () => {
  let t = R.setSizeProps(DOC, ['0.1'], 'phone', { Spacing: '2' }).text;
  t = R.setSizeProps(t, ['1.1'], 'tablet', { Spacing: '4' }).text;
  assert.ok(t.indexOf('Query="max-width:999"') < t.indexOf('Query="max-width:599"'));
  const rules = R.readSizeRules(parseAxaml(t).root);
  assert.deepStrictEqual(rules.queries.map((q) => q.range), ['tablet', 'phone']);
});

const BROKEN = `<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="A.W" Container.Name="page" Container.Sizing="Width">
    <Window.Styles>
        <Style Selector="Grid#grid">
            <Setter Property="RowDefinitions" Value="*" />
        </Style>
        <ContainerQuery Name="page" Query="max-width:599">
            <Style Selector="Grid#grid">
                <Setter Property="RowDefinitions" Value="40,*" />
            </Style>
        </ContainerQuery>
    </Window.Styles>
    <Grid x:Name="grid">
        <Button x:Name="button1" />
    </Grid>
</Window>
`;

test('Grid rows and columns cannot differ by size, since no style can set them', () => {
  const res = R.setSizeProps(DOC, ['0'], 'phone', { RowDefinitions: '40,*' });
  assert.match(res.error, /RowDefinitions cannot differ by size.*Auto rows/);
  assert.match(R.setSizeProps(DOC, ['0'], 'phone', { ColumnDefinitions: '*,*' }).error, /Auto columns/);
  assert.ok(R.isStylable('RowDefinitions') && !R.isStylable('RowDefinitions', 'Grid'));
  assert.ok(R.isStylable('Height', 'Grid'));
});

test('Reset removes a rows rule that cannot work and puts the base value back on the Grid', () => {
  const res = R.setSizeProps(BROKEN, ['1'], 'phone', { RowDefinitions: null });
  assert.ifError(res.error);
  assert.match(res.text, /<Grid x:Name="grid" RowDefinitions="\*">/);
  assert.doesNotMatch(res.text, /Setter Property="RowDefinitions"/);
  assert.doesNotMatch(res.text, /ContainerQuery|Window\.Styles/);
});

test('an every size edit of Grid rows drops a base Setter for them and writes the attribute', () => {
  const res = M.applyOp(BROKEN, parseAxaml(BROKEN), { type: 'setProps', paths: ['1'], changes: { RowDefinitions: 'Auto,*' } });
  const t = applyEdits(BROKEN, res.edits);
  assert.match(t, /<Grid x:Name="grid" RowDefinitions="Auto,\*">/);
  assert.doesNotMatch(t, /<Setter Property="RowDefinitions" Value="\*" \/>/);
});
