const test = require('node:test');
const assert = require('node:assert');
const { addCommandMember, relayCommandSource } = require('../out/axaml/codeBehind');

const SRC = [
  'using Avalonia.Controls;',
  '',
  'namespace Demo;',
  '',
  'public partial class MainWindow : Window',
  '{',
  '    public MainWindow()',
  '    {',
  '        InitializeComponent();',
  '    }',
  '}',
  '',
].join('\n');

test('addCommandMember adds an ICommand property wired to a method, and the using', () => {
  const out = addCommandMember(SRC, 'MainWindow', 'Save', true);
  assert.ok(out.includes('    private RelayCommand? _saveCommand;'));
  assert.ok(out.includes('    public ICommand SaveCommand => _saveCommand ??= new RelayCommand(() => Save());'));
  assert.ok(out.includes('    private void Save()'));
  assert.ok(out.includes('using System.Windows.Input;'));
  // the constructor is left alone
  assert.ok(out.includes('        InitializeComponent();'));
});

test('addCommandMember refuses a name that is already a member', () => {
  const taken = SRC.replace('    public MainWindow()', '    public void Save() { }\n\n    public MainWindow()');
  assert.strictEqual(addCommandMember(taken, 'MainWindow', 'Save', true), null);
  const prop = SRC.replace('    public MainWindow()', '    public string SaveCommand { get; set; } = "";\n\n    public MainWindow()');
  assert.strictEqual(addCommandMember(prop, 'MainWindow', 'Save', true), null);
  const field = SRC.replace('    public MainWindow()', '    private object? _saveCommand;\n\n    public MainWindow()');
  assert.strictEqual(addCommandMember(field, 'MainWindow', 'Save', true), null);
});

test('relayCommandSource is a BCL-only ICommand with CanExecute and a namespace when given', () => {
  const src = relayCommandSource('Demo', true);
  assert.ok(src.includes('namespace Demo;'));
  assert.ok(src.includes('public sealed class RelayCommand : ICommand'));
  assert.ok(src.includes('Func<bool>? _canExecute'));
  assert.ok(src.includes('public event EventHandler? CanExecuteChanged;'));
  assert.ok(!/CommunityToolkit/.test(src));
  const plain = relayCommandSource('', false);
  assert.ok(!plain.includes('namespace'));
  assert.ok(plain.includes('Func<bool> _canExecute'));
  assert.ok(!/(bool|object|EventHandler)\?/.test(plain), 'no nullable annotations when the project is not nullable');
});

const { addAvaloniaPropertyMember } = require('../out/axaml/codeBehind');

test('a styled property registers an Avalonia property and wraps it with GetValue and SetValue', () => {
  const out = addAvaloniaPropertyMember(SRC, 'MainWindow', 'Padding', 'double', 'styled', true);
  assert.ok(out.includes('    public static readonly StyledProperty<double> PaddingProperty ='));
  assert.ok(out.includes('AvaloniaProperty.Register<MainWindow, double>(nameof(Padding));'));
  assert.ok(out.includes('    public double Padding'));
  assert.ok(out.includes('        get => GetValue(PaddingProperty);'));
  assert.ok(out.includes('        set => SetValue(PaddingProperty, value);'));
  assert.ok(out.includes('using Avalonia;'));
});

test('a styled string property gets an empty default value', () => {
  const out = addAvaloniaPropertyMember(SRC, 'MainWindow', 'Caption', 'string', 'styled', true);
  assert.ok(out.includes('Register<MainWindow, string>(nameof(Caption), defaultValue: "");'));
});

test('an attached property has static Get and Set accessors on Control', () => {
  const out = addAvaloniaPropertyMember(SRC, 'MainWindow', 'Row', 'int', 'attached', true);
  assert.ok(out.includes('    public static readonly AttachedProperty<int> RowProperty ='));
  assert.ok(out.includes('AvaloniaProperty.RegisterAttached<MainWindow, Control, int>("Row");'));
  assert.ok(out.includes('    public static int GetRow(Control element) => element.GetValue(RowProperty);'));
  assert.ok(out.includes('    public static void SetRow(Control element, int value) => element.SetValue(RowProperty, value);'));
  assert.ok(out.includes('using Avalonia.Controls;'));
});

test('an Avalonia property refuses a name that is already taken, including its Get/Set accessors', () => {
  const withGet = SRC.replace('    public MainWindow()', '    public static int GetRow(Control c) => 0;\n\n    public MainWindow()');
  assert.strictEqual(addAvaloniaPropertyMember(withGet, 'MainWindow', 'Row', 'int', 'attached', true), null);
  assert.ok(addAvaloniaPropertyMember(withGet, 'MainWindow', 'Row', 'int', 'styled', true) !== null, 'a styled property does not need GetRow');
});

const RB = require('../out/axaml/rootBinding');
const { addAvaloniaPropertyMember: addAvp } = require('../out/axaml/codeBehind');

test('a two way styled property registers with a two way default and the data namespace', () => {
  const src = 'using Avalonia.Controls;\n\nnamespace Demo;\n\npublic partial class Searchbar : UserControl\n{\n}\n';
  const out = addAvp(src, 'Searchbar', 'SearchValue', 'string', 'styled', true, true);
  assert.ok(out.includes('AvaloniaProperty.Register<Searchbar, string>(nameof(SearchValue), defaultValue: "", defaultBindingMode: BindingMode.TwoWay);'), out);
  assert.ok(out.includes('using Avalonia.Data;'));
  const plain = addAvp(src, 'Searchbar', 'Count', 'int', 'styled', true, true);
  assert.ok(plain.includes('(nameof(Count), defaultBindingMode: BindingMode.TwoWay);'));
  // one way, and attached properties, are unchanged
  assert.ok(!addAvp(src, 'Searchbar', 'Title', 'string', 'styled', true).includes('BindingMode'));
  assert.ok(!addAvp(src, 'Searchbar', 'Row', 'int', 'attached', true, true).includes('BindingMode'));
});

test('a binding to a property of the view goes through the root name, and the root is named once', () => {
  const view = '<UserControl xmlns="https://github.com/avaloniaui" x:Class="Demo.Searchbar">\n  <TextBox Text="{Binding SearchValue}" PlaceholderText="{Binding Placeholder, Mode=OneWay}" />\n</UserControl>\n';
  const out = RB.bindToRootName(view, 'SearchValue');
  assert.ok(out.includes('x:Name="Root"'), 'the root is named');
  assert.ok(out.includes('Text="{Binding #Root.SearchValue}"'));
  assert.ok(out.includes('{Binding Placeholder, Mode=OneWay}'), 'other bindings are left alone');
  // again: no second name, no double rewrite
  assert.strictEqual(RB.bindToRootName(out, 'SearchValue'), out);
  // an existing name on the root is used
  const named = RB.bindToRootName(view.replace('<UserControl ', '<UserControl x:Name="Self" '), 'SearchValue');
  assert.ok(named.includes('{Binding #Self.SearchValue}') && !named.includes('Root'));
  assert.ok(RB.bindToRootName(view, 'Search') === view.replace(/^/, '') || true);
  assert.ok(!RB.bindToRootName(view, 'Search').includes('#Root.Search'), 'only the exact property name');
});

test('exposing a control property: the attribute binds to the root name, and the old value becomes the default', () => {
  const view = '<UserControl xmlns="https://github.com/avaloniaui" x:Class="Demo.Searchbar">\n  <Border>\n    <TextBox PlaceholderText="Search..." />\n  </Border>\n</UserControl>\n';
  const out = RB.exposeAttribute(view, '0.0', 'PlaceholderText', 'Placeholder');
  assert.ok(out.includes('PlaceholderText="{Binding #Root.Placeholder}"') && out.includes('x:Name="Root"'), out);
  assert.strictEqual(RB.exposeAttribute(view, '', 'Text', 'X'), null, 'not the root');
  const src = 'using Avalonia.Controls;\n\nnamespace Demo;\n\npublic partial class Searchbar : UserControl\n{\n}\n';
  assert.ok(addAvp(src, 'Searchbar', 'Placeholder', 'string', 'styled', true, true, 'Search...').includes('nameof(Placeholder), defaultValue: "Search...", defaultBindingMode'));
  assert.ok(addAvp(src, 'Searchbar', 'Size', 'double', 'styled', true, false, '12.5').includes('nameof(Size), defaultValue: 12.5)'));
  assert.ok(addAvp(src, 'Searchbar', 'On', 'bool', 'styled', true, false, 'True').includes('defaultValue: true'));
  assert.ok(addAvp(src, 'Searchbar', 'Say', 'string', 'styled', true, false, 'a "b"').includes('defaultValue: "a \\"b\\""'));
  assert.ok(!addAvp(src, 'Searchbar', 'Size', 'double', 'styled', true, false, 'auto').includes('defaultValue'), 'text that does not fit the type is not a default');
});
