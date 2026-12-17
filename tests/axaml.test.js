const test = require('node:test');
const assert = require('node:assert');
const { parseAxaml, nodePath, nodeAtPath, isPropertyElement, contentChildren } = require('../out/axaml/parser');
const E = require('../out/axaml/edit');

const DOC = `<Window xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        x:Class="App.MainWindow"
        Title="Hello &amp; Bye">
    <!-- a comment <Button /> -->
    <Grid RowDefinitions="Auto,*">
        <Button x:Name="btn1" Content="One" />
        <StackPanel Grid.Row="1">
            <TextBlock>Some &lt;text&gt;</TextBlock>
        </StackPanel>
    </Grid>
</Window>
`;

test('parses structure, attrs, entities and ignores comments', () => {
  const { root, errors } = parseAxaml(DOC);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(root.name, 'Window');
  assert.strictEqual(root.attrs.find((a) => a.name === 'Title').value, 'Hello & Bye');
  assert.strictEqual(root.children.length, 1);
  const grid = root.children[0];
  assert.strictEqual(grid.name, 'Grid');
  assert.deepStrictEqual(grid.children.map((c) => c.name), ['Button', 'StackPanel']);
  const tb = grid.children[1].children[0];
  assert.strictEqual(tb.texts[0].value, 'Some <text>');
  assert.strictEqual(DOC.slice(tb.start, tb.end), '<TextBlock>Some &lt;text&gt;</TextBlock>');
  assert.strictEqual(grid.children[0].selfClosing, true);
});

test('paths round trip', () => {
  const { root } = parseAxaml(DOC);
  const tb = root.children[0].children[1].children[0];
  const p = nodePath(tb);
  assert.deepStrictEqual(p, [0, 1, 0]);
  assert.strictEqual(nodeAtPath(root, p), tb);
});

test('property elements are detected', () => {
  const { root } = parseAxaml('<Grid><Grid.RowDefinitions><RowDefinition/></Grid.RowDefinitions><Button/></Grid>');
  assert.strictEqual(isPropertyElement(root.children[0]), true);
  assert.deepStrictEqual(contentChildren(root).map((c) => c.name), ['Button']);
});

test('tolerates broken input without throwing', () => {
  for (const bad of ['<A><B></A>', '<A', '<A x="1', '<A><B/>', '</A>', '', '<A x=1/>', '<A><!-- x']) {
    const r = parseAxaml(bad);
    assert.ok(Array.isArray(r.errors));
  }
  assert.ok(parseAxaml('<A><B></A>').errors.length > 0);
});

test('setAttr replaces existing value, preserving quote style', () => {
  const t = `<Button Content='a' Width="10" />`;
  const { root } = parseAxaml(t);
  assert.strictEqual(E.applyEdits(t, E.setAttr(t, root, 'Content', `it's "x"`)), `<Button Content='it&apos;s "x"' Width="10" />`);
  assert.strictEqual(E.applyEdits(t, E.setAttr(t, root, 'Width', '5<6')), `<Button Content='a' Width="5&lt;6" />`);
});

test('setAttr inserts inline and multi-line styles', () => {
  const a = `<Button Content="a" />`;
  assert.strictEqual(E.applyEdits(a, E.setAttr(a, parseAxaml(a).root, 'Width', '10')), `<Button Content="a" Width="10" />`);
  const b = `<Button />`;
  assert.strictEqual(E.applyEdits(b, E.setAttr(b, parseAxaml(b).root, 'Width', '10')), `<Button Width="10" />`);
  const m = `<Window\n    Title="a"\n    Width="1">\n</Window>`;
  assert.strictEqual(
    E.applyEdits(m, E.setAttr(m, parseAxaml(m).root, 'Height', '2')),
    `<Window\n    Title="a"\n    Width="1"\n    Height="2">\n</Window>`
  );
});

test('removeAttr removes the attribute and its leading space', () => {
  const t = `<Button Content="a" Width="10" Height="5" />`;
  const { root } = parseAxaml(t);
  assert.strictEqual(E.applyEdits(t, E.removeAttr(t, root, 'Width')), `<Button Content="a" Height="5" />`);
  assert.strictEqual(E.applyEdits(t, E.removeAttr(t, root, 'Nope')), t);
});

test('setAttrs handles mixed set/remove/insert atomically', () => {
  const t = `<Button Content="a" Width="10" />`;
  const { root } = parseAxaml(t);
  const out = E.applyEdits(t, E.setAttrs(t, root, { Width: null, Height: '4', Margin: '1,2,3,4', Content: 'b' }));
  assert.strictEqual(out, `<Button Content="b" Height="4" Margin="1,2,3,4" />`);
  assert.deepStrictEqual(parseAxaml(out).errors, []);
});

test('removeNode removes whole lines when alone', () => {
  const { root } = parseAxaml(DOC);
  const btn = root.children[0].children[0];
  const out = E.applyEdits(DOC, E.removeNode(DOC, btn));
  assert.ok(!out.includes('btn1'));
  assert.ok(out.includes('<Grid RowDefinitions="Auto,*">\n        <StackPanel'));
  assert.deepStrictEqual(parseAxaml(out).errors, []);
});

test('insertChild into self-closing parent expands the tag', () => {
  const t = `<Window>\n    <StackPanel Spacing="4" />\n</Window>`;
  const { root } = parseAxaml(t);
  const sp = root.children[0];
  const out = E.applyEdits(t, E.insertChild(t, sp, '<Button Content="x" />'));
  assert.strictEqual(out, `<Window>\n    <StackPanel Spacing="4">\n        <Button Content="x" />\n    </StackPanel>\n</Window>`);
  assert.deepStrictEqual(parseAxaml(out).errors, []);
});

test('insertChild appends, prepends and respects indentation', () => {
  const t = `<Grid>\n    <A />\n    <B />\n</Grid>`;
  const { root } = parseAxaml(t);
  assert.strictEqual(E.applyEdits(t, E.insertChild(t, root, '<C />')), `<Grid>\n    <A />\n    <B />\n    <C />\n</Grid>`);
  assert.strictEqual(E.applyEdits(t, E.insertChild(t, root, '<C />', 0)), `<Grid>\n    <C />\n    <A />\n    <B />\n</Grid>`);
  assert.strictEqual(E.applyEdits(t, E.insertChild(t, root, '<C />', 1)), `<Grid>\n    <A />\n    <C />\n    <B />\n</Grid>`);
});

test('insertChild into empty open/close parent and multi-line snippets', () => {
  const t = `<Window>\n    <Grid>\n    </Grid>\n</Window>`;
  const { root } = parseAxaml(t);
  const out = E.applyEdits(t, E.insertChild(t, root.children[0], '<StackPanel>\n    <Button />\n</StackPanel>'));
  assert.strictEqual(out, `<Window>\n    <Grid>\n        <StackPanel>\n            <Button />\n        </StackPanel>\n    </Grid>\n</Window>`);
  assert.deepStrictEqual(parseAxaml(out).errors, []);
});

test('works with CRLF line endings', () => {
  const t = `<Grid>\r\n    <A />\r\n</Grid>`;
  const { root } = parseAxaml(t);
  const out = E.applyEdits(t, E.insertChild(t, root, '<B />'));
  assert.strictEqual(out, `<Grid>\r\n    <A />\r\n    <B />\r\n</Grid>`);
});

test('moveNode between parents and within a parent', () => {
  const t = `<Grid>\n    <A />\n    <B />\n    <StackPanel>\n        <C />\n    </StackPanel>\n</Grid>`;
  let r = parseAxaml(t).root;
  // move A into StackPanel at end
  let out = E.applyEdits(t, E.moveNode(t, r.children[0], r.children[2]));
  assert.strictEqual(out, `<Grid>\n    <B />\n    <StackPanel>\n        <C />\n        <A />\n    </StackPanel>\n</Grid>`);
  assert.deepStrictEqual(parseAxaml(out).errors, []);
  // move A to the end of the Grid (after the StackPanel)
  out = E.applyEdits(t, E.moveNode(t, r.children[0], r, 3));
  assert.deepStrictEqual(parseAxaml(out).root.children.map((c) => c.name), ['B', 'StackPanel', 'A']);
  // no-op moves
  assert.deepStrictEqual(E.moveNode(t, r.children[0], r, 0), []);
  assert.deepStrictEqual(E.moveNode(t, r.children[0], r, 1), []);
  // cannot move into own descendant
  assert.deepStrictEqual(E.moveNode(t, r.children[2], r.children[2].children[0]), []);
});

test('moveNode into a self-closing parent', () => {
  const t = `<Grid>\n    <A />\n    <Border />\n</Grid>`;
  const r = parseAxaml(t).root;
  const out = E.applyEdits(t, E.moveNode(t, r.children[0], r.children[1]));
  assert.strictEqual(out, `<Grid>\n    <Border>\n        <A />\n    </Border>\n</Grid>`);
});

test('duplicateNode makes unique names', () => {
  const t = `<Grid>\n    <Button x:Name="btn1" />\n    <Button Name="btn2" />\n</Grid>`;
  const r = parseAxaml(t).root;
  const used = E.collectNames(r);
  const { edits } = E.duplicateNode(t, r.children[0], used);
  const out = E.applyEdits(t, edits);
  assert.strictEqual(out, `<Grid>\n    <Button x:Name="btn1" />\n    <Button x:Name="btn3" />\n    <Button Name="btn2" />\n</Grid>`);
});

test('setText converts self-closing and replaces text', () => {
  const a = `<Grid><TextBlock /></Grid>`;
  assert.strictEqual(E.applyEdits(a, E.setText(a, parseAxaml(a).root.children[0], 'a<b')), `<Grid><TextBlock>a&lt;b</TextBlock></Grid>`);
  const b = `<Grid><TextBlock>old</TextBlock></Grid>`;
  assert.strictEqual(E.applyEdits(b, E.setText(b, parseAxaml(b).root.children[0], 'new')), `<Grid><TextBlock>new</TextBlock></Grid>`);
});

test('uniqueName increments trailing digits', () => {
  const used = new Set(['button1', 'button2']);
  assert.strictEqual(E.uniqueName('button1', used), 'button3');
  assert.strictEqual(E.uniqueName('foo', used), 'foo');
  assert.strictEqual(E.uniqueName('foo', used), 'foo1');
});

test('applyEdits rejects overlaps', () => {
  assert.throws(() => E.applyEdits('abcdef', [{ start: 0, end: 4, text: '' }, { start: 2, end: 5, text: '' }]));
});
