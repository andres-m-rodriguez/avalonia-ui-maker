const test = require('node:test');
const assert = require('node:assert');
const C = require('../out/axaml/codeBehind');

const SRC = [
  'namespace Demo;',
  '',
  'public partial class MainWindow : Window',
  '{',
  '    private string _title = "";',
  '    public string Title',
  '    {',
  '        get => _title;',
  '        set => SetProperty(ref _title, value);',
  '    }',
  '',
  '    public int Count { get; set; }',
  '',
  '    public MainWindow()',
  '    {',
  '        InitializeComponent();',
  '        this.Title = "Todo";',
  '        Count = Count + 1;',
  '    }',
  '',
  '    private void Refresh() => Count = 0;',
  '}',
  '',
].join('\n');

const AXAML = '<Window><TextBlock Text="{Binding Title}"/><Button Content="{Binding Count, Mode=TwoWay}"/></Window>';

test('memberSpan finds an INPC property with its backing field', () => {
  const s = C.memberSpan(SRC, 'MainWindow', 'Title');
  assert.ok(s);
  assert.ok(SRC.slice(s.start, s.end).includes('public string Title'));
  assert.ok(SRC.slice(s.start, s.end).includes('}'));
  assert.strictEqual(s.field.name, '_title');
  assert.ok(SRC.slice(s.field.start, s.field.end).includes('private string _title'));
});

test('removeMemberFromCode removes the property and its backing field only', () => {
  const out = C.removeMemberFromCode(SRC, 'MainWindow', 'Title');
  assert.ok(!out.includes('public string Title'));
  assert.ok(!out.includes('_title'));
  assert.ok(out.includes('public int Count { get; set; }'));
  assert.ok(out.includes('InitializeComponent();'));
});

test('unusedMembers counts code and binding uses, and ignores its own declaration', () => {
  // Count is read in the constructor and bound in the AXAML; Title is used by the constructor's this.Title and the AXAML
  assert.deepStrictEqual(C.unusedMembers(SRC, 'MainWindow', AXAML, ['Title', 'Count']), []);
  // with no AXAML use and only its declaration in the code, a member is unused
  const lonely = SRC.replace('        Count = Count + 1;\n', '').replace('    private void Refresh() => Count = 0;\n', '');
  const axNoCount = '<Window><TextBlock Text="{Binding Title}"/></Window>';
  assert.deepStrictEqual(C.unusedMembers(lonely, 'MainWindow', axNoCount, ['Title', 'Count']), ['Count']);
});

test('renameMemberInCode renames the member, the backing field and unqualified or this. uses, not x.Member', () => {
  const src = SRC.replace('        this.Title = "Todo";', '        this.Title = "Todo";\n        var w = new Window();\n        w.Title = "other";');
  const out = C.renameMemberInCode(src, 'MainWindow', 'Title', 'Heading');
  assert.ok(out.includes('public string Heading'));
  assert.ok(out.includes('private string _heading = "";'));
  assert.ok(out.includes('get => _heading;'));
  assert.ok(out.includes('this.Heading = "Todo";'));
  assert.ok(out.includes('w.Title = "other";'), 'Window.Title on another object is untouched');
});

test('renameMemberInCode refuses a name that already exists', () => {
  assert.strictEqual(C.renameMemberInCode(SRC, 'MainWindow', 'Title', 'Count'), null);
});

test('renameInBindings rewrites only binding paths of the renamed member', () => {
  const out = C.renameInBindings(AXAML + '<Label Content="Title" />', 'Title', 'Heading');
  assert.ok(out.includes('{Binding Heading}'));
  assert.ok(out.includes('Content="Title"'), 'plain text is untouched');
  const dotted = C.renameInBindings('<X Text="{Binding Item.Title}" />', 'Title', 'Heading');
  assert.ok(dotted.includes('{Binding Item.Title}'), 'a property of another object is untouched');
});

test('renameInBindings leaves bindings inside a DataTemplate alone, including nested templates', () => {
  const ax = [
    '<Window>',
    '  <TextBlock Text="{Binding Title}"/>',
    '  <ListBox ItemsSource="{Binding Todos}">',
    '    <ListBox.ItemTemplate>',
    '      <DataTemplate x:DataType="local:TodoTask">',
    '        <StackPanel>',
    '          <TextBlock Text="{Binding Title}"/>',
    '          <DataTemplate x:DataType="local:Inner"><TextBlock Text="{Binding Title}"/></DataTemplate>',
    '        </StackPanel>',
    '      </DataTemplate>',
    '    </ListBox.ItemTemplate>',
    '  </ListBox>',
    '  <Button Content="{Binding Title}"/>',
    '</Window>',
  ].join('\n');
  const out = C.renameInBindings(ax, 'Title', 'Heading');
  const lines = out.split('\n');
  assert.strictEqual(lines[1].includes('{Binding Heading}'), true, 'view level binding is renamed');
  assert.strictEqual(lines[6].includes('{Binding Title}'), true, 'item template binding is kept');
  assert.strictEqual(lines[7].includes('{Binding Title}'), true, 'nested template binding is kept');
  assert.strictEqual(lines[12].includes('{Binding Heading}'), true, 'view level binding after the template is renamed');
});
