const test = require('node:test');
const assert = require('node:assert');
const { parseAxaml } = require('../out/axaml/parser');
const { applyEdits } = require('../out/axaml/edit');
const M = require('../out/axaml/model');

const DOC = `<Window xmlns="https://github.com/avaloniaui" x:Class="A.W" Title="T">
    <Grid RowDefinitions="Auto,*">
        <Button x:Name="b1" Content="One" />
        <Canvas Grid.Row="1">
            <TextBlock Text="hi" Canvas.Left="4" />
        </Canvas>
    </Grid>
</Window>
`;

function run(op, text = DOC) {
  const parsed = parseAxaml(text);
  const r = M.applyOp(text, parsed, op);
  const out = applyEdits(text, r.edits);
  const re = parseAxaml(out);
  assert.deepStrictEqual(re.errors, [], 'result must stay well formed:\n' + out);
  return { out, r, re };
}

test('toWebviewTree exposes attrs, x:Name as Name, and skips property elements', () => {
  const t = `<Window><Grid><Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition/></Grid.RowDefinitions><Button x:Name="b" Content="c"/></Grid></Window>`;
  const w = M.toWebviewTree(parseAxaml(t).root);
  const grid = w.children[0];
  assert.strictEqual(grid.local, 'Grid');
  assert.strictEqual(grid.attrs.RowDefinitions, 'Auto,*');
  assert.deepStrictEqual(grid.locked, ['RowDefinitions']);
  assert.deepStrictEqual(grid.children.map((c) => c.local), ['Button']);
  assert.strictEqual(grid.children[0].attrs.Name, 'b');
  assert.strictEqual(grid.children[0].path, '0.1');
});

test('setProps writes through x:Name and removes with null', () => {
  const { out } = run({ type: 'setProps', paths: ['0.0'], changes: { Name: 'save', Content: null, Width: '80' } });
  assert.ok(out.includes('x:Name="save"'));
  assert.ok(!out.includes('Content="One"'));
  assert.ok(out.includes('Width="80"'));
});

test('insert adds a control with attributes and a selection hint', () => {
  const { out, r, re } = run({ type: 'insert', parent: '0.1', tag: 'Button', attrs: { 'Canvas.Left': '10', 'Canvas.Top': '20' } });
  assert.ok(out.includes('<Button Content="Button" Canvas.Left="10" Canvas.Top="20" />'));
  assert.strictEqual(M.resolveHint(re.root, r.selectHint), '0.1.1');
});

test('insert at an index', () => {
  const { re, r } = run({ type: 'insert', parent: '0', tag: 'TextBox', index: 0 });
  assert.strictEqual(re.root.children[0].children[0].name, 'TextBox');
  assert.strictEqual(M.resolveHint(re.root, r.selectHint), '0.0');
});

test('insert into a self-closing parent', () => {
  const t = `<Window>\n    <StackPanel />\n</Window>`;
  const { out } = run({ type: 'insert', parent: '0', tag: 'Button' }, t);
  assert.strictEqual(out, `<Window>\n    <StackPanel>\n        <Button Content="Button" />\n    </StackPanel>\n</Window>`);
});

test('move re-parents and applies attribute changes in one edit', () => {
  const { out, re } = run({ type: 'move', path: '0.1.0', parent: '0', attrs: { 'Canvas.Left': null, 'Grid.Row': '0', Margin: '5,6,0,0' } });
  const g = re.root.children[0];
  const tb = g.children.find((c) => c.name === 'TextBlock');
  assert.ok(tb, out);
  assert.deepStrictEqual(tb.attrs.map((a) => a.name), ['Text', 'Grid.Row', 'Margin']);
  assert.strictEqual(g.children.find((c) => c.name === 'Canvas').children.length, 0);
});

test('move in place with attrs is a plain attribute edit', () => {
  const { out } = run({ type: 'move', path: '0.1.0', parent: '0.1', index: 0, attrs: { 'Canvas.Left': '99' } });
  assert.ok(out.includes('Canvas.Left="99"'));
});

test('move into own descendant is rejected', () => {
  const parsed = parseAxaml(DOC);
  const r = M.applyOp(DOC, parsed, { type: 'move', path: '0.1', parent: '0.1.0' });
  assert.ok(r.error);
  assert.deepStrictEqual(r.edits, []);
});

test('remove deletes nodes and ignores nested duplicates', () => {
  const { out } = run({ type: 'remove', paths: ['0.1', '0.1.0'] });
  assert.ok(!out.includes('Canvas'));
  assert.ok(out.includes('Button'));
});

test('duplicate creates a uniquely named copy right after', () => {
  const { out, re, r } = run({ type: 'duplicate', paths: ['0.0'] });
  assert.ok(out.includes('x:Name="b2"'));
  assert.strictEqual(re.root.children[0].children.length, 3);
  assert.strictEqual(M.resolveHint(re.root, r.selectHint), '0.1');
});

test('zorder front and back', () => {
  const t = `<Grid>\n    <A />\n    <B />\n    <C />\n</Grid>`;
  let res = run({ type: 'zorder', path: '0', where: 'front' }, t);
  assert.deepStrictEqual(res.re.root.children.map((c) => c.name), ['B', 'C', 'A']);
  assert.strictEqual(M.resolveHint(res.re.root, res.r.selectHint), '2');
  res = run({ type: 'zorder', path: '2', where: 'back' }, t);
  assert.deepStrictEqual(res.re.root.children.map((c) => c.name), ['C', 'A', 'B']);
  assert.strictEqual(M.resolveHint(res.re.root, res.r.selectHint), '0');
  res = run({ type: 'zorder', path: '2', where: 'front' }, t);
  assert.deepStrictEqual(res.r.edits, []);
});

test('setText edits element text', () => {
  const t = `<Grid><TextBlock>old</TextBlock></Grid>`;
  assert.ok(run({ type: 'setText', path: '0', value: 'a & b' }, t).out.includes('>a &amp; b<'));
});

test('an empty document does not throw', () => {
  const parsed = parseAxaml('');
  const r = M.applyOp('', parsed, { type: 'remove', paths: ['0'] });
  assert.ok(r.error);
});

test('setProps writes a new name as x:Name and keeps an existing Name attribute', () => {
  const fresh = `<Window xmlns="https://github.com/avaloniaui"><Grid><Button Content="go" /></Grid></Window>`;
  const a = run({ type: 'setProps', paths: ['0.0'], changes: { Name: 'go' } }, fresh);
  assert.ok(a.out.includes('x:Name="go"'), a.out);
  assert.ok(!/ Name="go"/.test(a.out), 'no plain Name attribute is written');
  const plain = `<Window xmlns="https://github.com/avaloniaui"><Grid><Button Name="old" Content="go" /></Grid></Window>`;
  const b = run({ type: 'setProps', paths: ['0.0'], changes: { Name: 'new' } }, plain);
  assert.ok(b.out.includes('Name="new"') && !b.out.includes('x:Name'), b.out);
});

// ---------------------------------------------------------------- wrap and unwrap
const PAGE = `<UserControl xmlns="https://github.com/avaloniaui">
    <Grid RowDefinitions="Auto,Auto,*" ColumnDefinitions="*,*">
        <TextBlock Text="Title" Grid.ColumnSpan="2" />
        <TextBox Grid.Row="1" Watermark="Name" />
        <Button Grid.Row="1" Grid.Column="1" Content="Save" />
        <ListBox Grid.Row="2" Grid.ColumnSpan="2" />
    </Grid>
</UserControl>
`;

test('wrap puts sibling controls in a container where the first was, and gives it their cells', () => {
  const { out, r, re } = run({ type: 'wrap', paths: ['0.1', '0.2'], tag: 'Border', attrs: { Padding: '16' } }, PAGE);
  // a Border holds one control, so the two go in a StackPanel inside it
  assert.ok(out.includes(`        <Border Grid.Row="1" Grid.ColumnSpan="2" Padding="16">
            <StackPanel Spacing="8">
                <TextBox Watermark="Name" />
                <Button Content="Save" />
            </StackPanel>
        </Border>`), out);
  assert.ok(out.includes('<TextBlock Text="Title" Grid.ColumnSpan="2" />') && out.includes('<ListBox Grid.Row="2"'), 'the others stay');
  assert.strictEqual(r.selectHint.path, '0.1', 'the wrapper is selected');
  assert.strictEqual(re.root.children[0].children.length, 3);
});

test('wrap in a panel keeps each control, with per control attributes for a Grid', () => {
  const { out } = run({ type: 'wrap', paths: ['0.3', '0.0'], tag: 'Grid', attrs: { RowDefinitions: 'Auto,Auto' }, childAttrs: [{}, { 'Grid.Row': '1' }] }, PAGE);
  assert.ok(out.includes(`        <Grid Grid.RowSpan="3" Grid.ColumnSpan="2" RowDefinitions="Auto,Auto">
            <TextBlock Text="Title" />
            <ListBox Grid.Row="1" />
        </Grid>`), out);
  const one = run({ type: 'wrap', paths: ['0.2'], tag: 'StackPanel', attrs: { Orientation: 'Horizontal' } }, PAGE).out;
  assert.ok(one.includes(`<StackPanel Grid.Row="1" Grid.Column="1" Orientation="Horizontal">
            <Button Content="Save" />
        </StackPanel>`), one);
});

test('wrap refuses what it cannot do', () => {
  const parsed = parseAxaml(PAGE);
  assert.ok(M.applyOp(PAGE, parsed, { type: 'wrap', paths: ['0'], tag: 'Border' }).error === undefined, 'the Grid itself can be wrapped');
  assert.ok(M.applyOp(PAGE, parsed, { type: 'wrap', paths: [''], tag: 'Border' }).error, 'not the page');
  assert.ok(M.applyOp(PAGE, parsed, { type: 'wrap', paths: ['0.1'], tag: 'TextBlock' }).error, 'not in a control that holds nothing');
  assert.ok(M.applyOp(PAGE, parsed, { type: 'wrap', paths: ['0', '0.1'], tag: 'Border' }).error === undefined, 'a control inside another selected one goes along');
});

test('unwrap takes the container away, keeps its controls and gives them its place', () => {
  const wrapped = run({ type: 'wrap', paths: ['0.1', '0.2'], tag: 'StackPanel' }, PAGE).out;
  const { out, r } = run({ type: 'unwrap', path: '0.1' }, wrapped);
  assert.ok(out.includes(`        <TextBox Watermark="Name" Grid.Row="1" Grid.ColumnSpan="2" />
        <Button Content="Save" Grid.Row="1" Grid.ColumnSpan="2" />`), out);
  assert.strictEqual(r.selectHint.path, '0.1');
  // a Border holds one control: taking a StackPanel with two out of it is refused
  const border = '<Window xmlns="https://github.com/avaloniaui">\n    <Border>\n        <StackPanel>\n            <Button />\n            <Button />\n        </StackPanel>\n    </Border>\n</Window>\n';
  assert.ok(M.applyOp(border, parseAxaml(border), { type: 'unwrap', path: '0.0' }).error);
  assert.ok(M.applyOp(border, parseAxaml(border), { type: 'unwrap', path: '0.0.0' }).error, 'nothing inside a Button to keep');
});

// ---------------------------------------------------------------- Avalonia 12 pages
const PAGES_DOC = `<DrawerPage xmlns="https://github.com/avaloniaui" x:Class="A.Shell" DrawerHeader="Menu">
    <DrawerPage.Drawer>
        <StackPanel>
            <Button Content="Home" />
        </StackPanel>
    </DrawerPage.Drawer>
    <TabbedPage>
        <ContentPage Header="Tab 1">
            <TextBlock Text="one" />
        </ContentPage>
    </TabbedPage>
</DrawerPage>
`;

test('a DrawerPage gives its Drawer as the side slot and its main page as content', () => {
  const w = M.toWebviewTree(parseAxaml(PAGES_DOC).root);
  assert.strictEqual(w.children.length, 1);
  assert.strictEqual(w.children[0].local, 'TabbedPage');
  assert.strictEqual(w.paneChildren.length, 1);
  assert.strictEqual(w.paneChildren[0].local, 'StackPanel');
  assert.strictEqual(w.paneChildren[0].children[0].attrs.Content, 'Home');
});

test('dropping on the drawer of a DrawerPage writes DrawerPage.Drawer, made when missing', () => {
  const plain = `<DrawerPage xmlns="https://github.com/avaloniaui">\n    <ContentPage Header="Home">\n    </ContentPage>\n</DrawerPage>\n`;
  const { out } = run({ type: 'insert', parent: '', tag: 'StackPanel', slot: 'pane' }, plain);
  assert.match(out, /<DrawerPage\.Drawer>\s*<StackPanel/);
  // the main page stays the content
  const w = M.toWebviewTree(parseAxaml(out).root);
  assert.strictEqual(w.children.length, 1);
  assert.strictEqual(w.children[0].local, 'ContentPage');
  assert.strictEqual(w.paneChildren[0].local, 'StackPanel');
  // an existing drawer gets the control added to it
  const again = run({ type: 'insert', parent: '', tag: 'Button', slot: 'pane' }, out).out;
  assert.strictEqual((again.match(/<DrawerPage\.Drawer>/g) || []).length, 1);
  assert.strictEqual(M.toWebviewTree(parseAxaml(again).root).paneChildren.length, 2);
});

test('Add Page inserts a ContentPage and shows it in one edit', () => {
  const text = `<TabbedPage xmlns="https://github.com/avaloniaui">\n    <ContentPage Header="Tab 1">\n    </ContentPage>\n</TabbedPage>\n`;
  const parsed = parseAxaml(text);
  const ops = [
    { type: 'insert', parent: '', tag: 'ContentPage', snippet: '<ContentPage Header="Tab 2">\n</ContentPage>' },
    { type: 'setProps', paths: [''], changes: { SelectedIndex: '1' } },
  ];
  const edits = ops.flatMap((op) => M.applyOp(text, parsed, op).edits);
  const out = applyEdits(text, edits);
  assert.deepStrictEqual(parseAxaml(out).errors, []);
  const w = M.toWebviewTree(parseAxaml(out).root);
  assert.strictEqual(w.attrs.SelectedIndex, '1');
  assert.deepStrictEqual(w.children.map((c) => c.attrs.Header), ['Tab 1', 'Tab 2']);
});

test('TopBarBackground writes the DrawerPage top bar resource, not a control attribute', () => {
  const { out, re } = run({ type: 'setProps', paths: [''], changes: { TopBarBackground: '#FF112233' } }, PAGES_DOC);
  assert.ok(out.includes('<DrawerPage.Resources>'));
  assert.ok(out.includes('<SolidColorBrush xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Key="NavigationControlNavBarBackground" Color="#FF112233" />'));
  assert.ok(!out.includes('TopBarBackground='), out);
  assert.strictEqual(M.toWebviewTree(re.root).attrs.TopBarBackground, '#FF112233');
});

test('TopBarBackground updates and removes an existing local resource', () => {
  const first = run({ type: 'setProps', paths: [''], changes: { TopBarBackground: '#FF112233' } }, PAGES_DOC).out;
  const second = run({ type: 'setProps', paths: [''], changes: { TopBarBackground: 'White' } }, first).out;
  assert.ok(!second.includes('#FF112233'));
  assert.ok(second.includes('Color="White"'));
  assert.strictEqual((second.match(/x:Key="NavigationControlNavBarBackground"/g) || []).length, 1);
  const cleared = run({ type: 'setProps', paths: [''], changes: { TopBarBackground: null } }, second).out;
  assert.ok(!cleared.includes('NavigationControlNavBarBackground'), cleared);
  assert.strictEqual(M.toWebviewTree(parseAxaml(cleared).root).attrs.TopBarBackground, undefined);
});
