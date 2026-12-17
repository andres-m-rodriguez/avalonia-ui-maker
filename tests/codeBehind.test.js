const test = require('node:test');
const assert = require('node:assert');
const C = require('../out/axaml/codeBehind');

const TEMPLATE = `using Avalonia.Controls;

namespace App;

public partial class MainWindow : Window
{
    public MainWindow()
    {
        InitializeComponent();
    }
}
`;

test('maskCSharp blanks strings and comments but keeps length and newlines', () => {
  const src = 'var a = "x{y}"; // c { \n/* } */ var b = @"q""}" + $"{count}z}}";\n';
  const m = C.maskCSharp(src);
  assert.strictEqual(m.length, src.length);
  assert.strictEqual(m.split('\n').length, src.split('\n').length);
  assert.ok(!m.includes('x{y}'));
  assert.ok(!m.slice(m.indexOf('\n')).includes('c {'));
  assert.ok(m.includes('count'), 'interpolation hole stays visible');
  // braces from strings/comments must not remain
  assert.strictEqual((m.match(/[{}]/g) || []).length, 0); // all braces were in strings, comments or holes
});

test('findClassBody matches the right braces despite strings', () => {
  const src = 'class A { string s = "}"; void F() { } }\nclass B { }';
  const b = C.findClassBody(src, 'A');
  assert.strictEqual(src[b.close], '}');
  assert.strictEqual(src.slice(b.close + 1), '\nclass B { }');
  assert.ok(b.close < src.indexOf('class B'));
});

test('addHandlerStub inserts a method before the class closing brace', () => {
  const r = C.addHandlerStub(TEMPLATE, 'MainWindow', 'Button_Click', 'Avalonia.Interactivity.RoutedEventArgs', true);
  assert.ok(r.added);
  assert.strictEqual(
    r.text,
    TEMPLATE.replace(
      '    }\n}\n',
      '    }\n\n    private void Button_Click(object? sender, Avalonia.Interactivity.RoutedEventArgs e)\n    {\n        \n    }\n}\n'
    )
  );
  assert.strictEqual(r.text.split('\n')[r.line].trim(), 'private void Button_Click(object? sender, Avalonia.Interactivity.RoutedEventArgs e)');
});

test('addHandlerStub is idempotent and reports the existing line', () => {
  const first = C.addHandlerStub(TEMPLATE, 'MainWindow', 'Go', 'Avalonia.Interactivity.RoutedEventArgs', false);
  const second = C.addHandlerStub(first.text, 'MainWindow', 'Go', 'Avalonia.Interactivity.RoutedEventArgs', false);
  assert.strictEqual(second.added, false);
  assert.strictEqual(second.text, first.text);
  assert.strictEqual(second.line, first.line);
  assert.ok(first.text.includes('(object sender,'));
});

test('addHandlerStub works for empty class, CRLF and missing class', () => {
  const empty = 'public partial class W : Window\n{\n}\n';
  const r = C.addHandlerStub(empty, 'W', 'H', 'System.EventArgs', true);
  assert.strictEqual(r.text, 'public partial class W : Window\n{\n    private void H(object? sender, System.EventArgs e)\n    {\n        \n    }\n}\n');
  const crlf = TEMPLATE.replace(/\n/g, '\r\n');
  assert.ok(C.addHandlerStub(crlf, 'MainWindow', 'H', 'System.EventArgs', true).text.includes('\r\n    private void H'));
  assert.strictEqual(C.addHandlerStub(TEMPLATE, 'Nope', 'H', 'System.EventArgs', true), null);
});

test('findMethod distinguishes declarations from calls', () => {
  const src = 'class A {\n void Go() { }\n void X() { Go(); this.Go(); Other(Go); }\n}';
  const m = C.findMethod(src, 'Go');
  assert.strictEqual(m.line, 1);
  assert.strictEqual(C.findMethod('class A { void X() { Go(); } }', 'Go'), null);
});

test('renameIdentifier skips strings, comments and member access', () => {
  const src = 'btn1.Content = "btn1"; // btn1\nvar x = btn1; foo.btn1 = 1; btn10 = 2;';
  assert.strictEqual(
    C.renameIdentifier(src, 'btn1', 'save'),
    'save.Content = "btn1"; // btn1\nvar x = save; foo.btn1 = 1; btn10 = 2;'
  );
});

test('uniqueMethodName and isNullableEnabled', () => {
  const src = 'class A { void Go() {} void Go2() {} }';
  assert.strictEqual(C.uniqueMethodName(src, 'Go'), 'Go3');
  assert.strictEqual(C.uniqueMethodName(src, 'Fresh'), 'Fresh');
  assert.strictEqual(C.isNullableEnabled('<Nullable>enable</Nullable>'), true);
  assert.strictEqual(C.isNullableEnabled('<Project></Project>'), false);
  assert.strictEqual(C.shortClassName('A.B.MainWindow'), 'MainWindow');
});

test('stringProperties finds public string properties only', () => {
  const { stringProperties } = require('../out/axaml/codeBehind');
  const src = `
namespace A;
public partial class Vm : ObservableObject
{
    public string Title { get; set; } = "x";
    public string? Subtitle { get; private set; }
    public string Computed => Title + "!";
    public virtual string Over { get; set; }
    public int Count { get; set; }
    private string Hidden { get; set; }
    public static string Shared { get; set; }
    public string WriteOnly { private get; set; }
    public string Field = "no";
    [ObservableProperty] private string _userName;
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(Title))]
    private string? email = "";
    public void M() { string Local { get; } var s = "public string Nope { get; set; }"; }
    // public string Commented { get; set; }
    class Inner { public string InnerProp { get; set; } }
}`;
  assert.deepStrictEqual(stringProperties(src, 'Vm').sort(), ['Computed', 'Email', 'Over', 'Subtitle', 'Title', 'UserName']);
  assert.deepStrictEqual(stringProperties(src, 'Missing'), []);
});

test('publicMethods lists what a Command can be bound to', () => {
  const { publicMethods } = require('../out/axaml/codeBehind');
  const src = `namespace Demo;
public partial class TodoList : UserControl
{
    public TodoList() { InitializeComponent(); }
    public void RemoveTask(TodoTask task) { Todos.Remove(task); if (x) { void Inner() {} } }
    public async Task Refresh() { await Load(); }
    public void Clear(object? sender, RoutedEventArgs e) { }
    public void OnClick(object sender, RoutedEventArgs e) { }
    public static void Helper() { }
    private void Secret() { }
    public void Move(int from, int to) { }
    public void Rename(string name = "x") { }
    public string Title { get; set; } = "";
}`;
  const m = publicMethods(src, 'TodoList');
  assert.deepStrictEqual(m.map((x) => x.name), ['RemoveTask', 'Refresh', 'Rename']);
  assert.deepStrictEqual(m[0], { name: 'RemoveTask', paramType: 'TodoTask', paramName: 'task' });
  assert.deepStrictEqual(m[1], { name: 'Refresh' });
  assert.deepStrictEqual(publicMethods(src, 'Missing'), []);
});

test('publicProperties reports types, collections and positional records', () => {
  const { publicProperties, classifyType, namespaceOf, shortTypeName } = require('../out/axaml/codeBehind');
  const src = `
namespace Demo.Models;
public record Person(string Name, int Age, bool IsVip = false);
public class Vm
{
    public string Title { get; set; } = "";
    public int Count { get; set; }
    public double? Price { get; set; }
    public bool IsBusy { get; private set; }
    public ObservableCollection<Person> People { get; } = new();
    public List<string> Tags { get; set; }
    public Dictionary<string, int> Map { get; set; }
    public Person[] Array { get; set; }
    public DateTime When => DateTime.Now;
    public Person? Selected { get; set; }
    private int Hidden { get; set; }
    [ObservableProperty] private ObservableCollection<Person> _filtered;
    public void M() { int Local { get; } }
}`;
  const vm = Object.fromEntries(publicProperties(src, 'Vm').map((m) => [m.name, m]));
  assert.deepStrictEqual(Object.keys(vm).sort(), ['Array', 'Count', 'Filtered', 'IsBusy', 'Map', 'People', 'Price', 'Selected', 'Tags', 'Title', 'When']);
  assert.strictEqual(vm.Title.kind, 'string');
  assert.strictEqual(vm.Count.kind, 'number');
  assert.strictEqual(vm.Price.kind, 'number');
  assert.strictEqual(vm.IsBusy.kind, 'bool');
  assert.deepStrictEqual([vm.People.kind, vm.People.itemType], ['collection', 'Person']);
  assert.deepStrictEqual([vm.Tags.kind, vm.Tags.itemType], ['collection', 'string']);
  assert.strictEqual(vm.Map.kind, 'other');
  assert.deepStrictEqual([vm.Array.kind, vm.Array.itemType], ['collection', 'Person']);
  assert.deepStrictEqual([vm.Filtered.kind, vm.Filtered.itemType], ['collection', 'Person']);
  assert.strictEqual(vm.When.kind, 'other');
  const person = publicProperties(src, 'Person').map((m) => `${m.name}:${m.kind}`);
  assert.deepStrictEqual(person, ['Name:string', 'Age:number', 'IsVip:bool']);
  assert.strictEqual(namespaceOf(src), 'Demo.Models');
  assert.strictEqual(shortTypeName('Demo.Models.Person?'), 'Person');
  assert.strictEqual(classifyType('IEnumerable<int>').kind, 'collection');
});

test('publicProperties reports nullability and whether a member can be written', () => {
  const { publicProperties } = require('../out/axaml/codeBehind');
  const src = `
public record TodoTask(string Title, string? Description, bool IsCompleted);
public class Vm
{
    public string A { get; set; } = "";
    public string? B { get; set; }
    public string C { get; } = "";
    public string D { get; init; } = "";
    public string E { get; private set; } = "";
    public string F => "x";
    [ObservableProperty] private bool _done;
}`;
  const m = (cls) => Object.fromEntries(publicProperties(src, cls).map((x) => [x.name, x]));
  const t = m('TodoTask');
  assert.deepStrictEqual([t.Title.canWrite, t.Description.nullable, t.Description.kind, t.IsCompleted.canWrite], [false, true, 'string', false]);
  const v = m('Vm');
  assert.deepStrictEqual(['A', 'B', 'C', 'D', 'E', 'F', 'Done'].map((k) => v[k].canWrite), [true, true, false, false, false, false, true]);
  assert.strictEqual(v.B.nullable, true);
  assert.strictEqual(v.A.nullable, false);
});

test('ensureUsing adds a using once, after the existing usings', () => {
  const once = C.ensureUsing(TEMPLATE, 'Avalonia.Interactivity');
  assert.match(once, /using Avalonia\.Controls;\nusing Avalonia\.Interactivity;\n/);
  assert.strictEqual(C.ensureUsing(once, 'Avalonia.Interactivity'), once, 'already present');
  assert.strictEqual(C.ensureUsing('public class A {}\n', 'System'), 'using System;\n\npublic class A {}\n');
});

test('splitTypeName separates namespace and short name', () => {
  assert.deepStrictEqual(C.splitTypeName('Avalonia.Input.PointerEventArgs'), { ns: 'Avalonia.Input', name: 'PointerEventArgs' });
  assert.deepStrictEqual(C.splitTypeName('EventArgs'), { ns: '', name: 'EventArgs' });
});
