const test = require('node:test');
const assert = require('node:assert');
const P = require('../out/axaml/projectControls');
const M = require('../out/axaml/model');
const { parseAxaml } = require('../out/axaml/parser');
const { applyEdits } = require('../out/axaml/edit');

test('findCustomControls finds classes that derive from a control', () => {
  const src = `namespace My.App.Controls;
public class Badge : TemplatedControl { }
public partial class Card : ContentControl { }
public sealed class Chip(string t) : Border { }
public abstract class Base : Control { }
public class Thing : object { }
public class BoolConverter : Control { }
public class MyWindow : Window { }
public class Gen<T> : Control { }
public class Button : Control { }
public class Rating : Avalonia.Controls.Control { }
`;
  const found = P.findCustomControls([{ file: 'Controls.cs', text: src }, { file: 'Main.axaml.cs', text: 'namespace X; public class Main : UserControl {}' }, { file: 'NoNs.cs', text: 'public class G : Control {}' }]);
  assert.deepStrictEqual(found.map((c) => c.tag).sort(), ['Badge', 'Card', 'Chip', 'Rating']);
  assert.strictEqual(found[0].ns, 'My.App.Controls');
});

test('controlFromXClass and mergeProjectControls', () => {
  const c = P.controlFromXClass('My.App.Views.TodoTaskForm', 'Views/TodoTaskForm.axaml', 'UserControl');
  assert.deepStrictEqual(c, { tag: 'TodoTaskForm', ns: 'My.App.Views', desc: 'UserControl in Views/TodoTaskForm.axaml', file: 'Views/TodoTaskForm.axaml' });
  assert.strictEqual(P.controlFromXClass('Global', 'a.axaml', 'UserControl'), null, 'a global namespace cannot get an xmlns');
  const merged = P.mergeProjectControls([c, { tag: 'Button', ns: 'X', desc: '', file: '' }], [c, { tag: 'Alpha', ns: 'X', desc: '', file: '' }]);
  assert.deepStrictEqual(merged.map((x) => x.tag), ['Alpha', 'TodoTaskForm'], 'duplicates and names of built in controls are left out');
});

const run = (text, op) => {
  const r = M.applyOp(text, parseAxaml(text), op);
  const out = applyEdits(text, r.edits);
  assert.deepStrictEqual(parseAxaml(out).errors, [], out);
  return out;
};

test('inserting a project control adds its xmlns prefix once and uses it', () => {
  const page = '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">\n    <StackPanel>\n    </StackPanel>\n</Window>\n';
  const out = run(page, { type: 'insert', parent: '0', tag: 'TodoTaskForm', ns: 'My.App.Views' });
  assert.ok(out.includes('xmlns:local="using:My.App.Views"'), out);
  assert.ok(out.includes('<local:TodoTaskForm />'), out);
  // the prefix is reused, a second namespace gets its own
  const again = run(out, { type: 'insert', parent: '0', tag: 'Other', ns: 'My.App.Views', attrs: { Margin: '4' } });
  assert.strictEqual(again.match(/xmlns:local=/g).length, 1);
  assert.ok(again.includes('<local:Other Margin="4" />'));
  const second = run(again, { type: 'insert', parent: '0', tag: 'Badge', ns: 'My.App.Controls' });
  assert.ok(second.includes('xmlns:local1="using:My.App.Controls"') && second.includes('<local1:Badge />'), second);
  // a self closing root still works
  const bare = run('<UserControl xmlns="https://github.com/avaloniaui" />\n', { type: 'insert', parent: '', tag: 'Badge', ns: 'My.App.Controls' });
  assert.ok(bare.includes('<local:Badge />') && bare.includes('xmlns:local="using:My.App.Controls"'), bare);
});

test('a UserControl typed to a model says so, so a list of that model can offer it', () => {
  const c = P.controlFromXClass('My.App.Views.TodoTaskCard', 'TodoTaskCard.axaml', 'UserControl', 'TodoTask');
  assert.strictEqual(c.dataType, 'TodoTask');
  assert.strictEqual(P.controlFromXClass('My.App.Views.Plain', 'Plain.axaml', 'UserControl').dataType, undefined);
});

test('the webview tree tells which class the ItemTemplate of a list is typed to', () => {
  const t = (xml) => M.toWebviewTree(parseAxaml(xml).root);
  const typed = t('<Window xmlns:m="using:A"><ListBox><ListBox.ItemTemplate><DataTemplate x:DataType="m:TodoTask"><TextBlock/></DataTemplate></ListBox.ItemTemplate></ListBox></Window>');
  assert.strictEqual(typed.children[0].itemTemplateType, 'TodoTask');
  assert.strictEqual(t('<Window><ListBox><ListBox.ItemTemplate><DataTemplate><TextBlock/></DataTemplate></ListBox.ItemTemplate></ListBox></Window>').children[0].itemTemplateType, undefined);
  assert.strictEqual(t('<Window><ListBox/></Window>').children[0].itemTemplateType, undefined);
});
test('Design.DataContext becomes sample data, with lists from property elements', () => {
  const xml = '<Window xmlns:m="using:A"><Design.DataContext><m:Store Name="Home"><m:Store.Tasks><m:TodoTask Title="One" Done="True"/><m:TodoTask Title="Two"/></m:Store.Tasks></m:Store></Design.DataContext><TextBlock/></Window>';
  const t = M.toWebviewTree(parseAxaml(xml).root);
  assert.strictEqual(t.designData.type, 'Store');
  assert.strictEqual(t.designData.values.Name, 'Home');
  assert.deepStrictEqual(t.designData.lists.Tasks.map((o) => o.values.Title), ['One', 'Two']);
  assert.strictEqual(t.children.length, 1, 'the sample is not a child control');
  assert.strictEqual(M.toWebviewTree(parseAxaml('<Window><TextBlock/></Window>').root).designData, undefined);
});

test('the first element of an ItemTemplate is sent so sample items can be drawn', () => {
  const xml = '<Window xmlns:m="using:A"><ListBox><ListBox.ItemTemplate><DataTemplate x:DataType="m:T"><m:Card/></DataTemplate></ListBox.ItemTemplate></ListBox></Window>';
  const list = M.toWebviewTree(parseAxaml(xml).root).children[0];
  assert.strictEqual(list.itemTemplate.local, 'Card');
});

test('several objects in a Design.DataContext are all kept', () => {
  const t = M.toWebviewTree(parseAxaml('<Window xmlns:m="using:A"><ListBox><Design.DataContext><m:T Title="a"/><m:T Title="b"/></Design.DataContext></ListBox></Window>').root).children[0];
  assert.deepStrictEqual(t.designData.items.map((o) => o.values.Title), ['a', 'b']);
  assert.strictEqual(t.designData.values.Title, 'a');
});
test('the Avalonia properties a control registers are read from its class, not those it reuses', () => {
  const src = `namespace AvaloniaSample;
public partial class SearchInput : UserControl
{
    public static readonly StyledProperty<string?> TextProperty =
        AvaloniaProperty.Register<SearchInput, string?>(nameof(Text), defaultBindingMode: BindingMode.TwoWay);
    public static readonly StyledProperty<bool> IsBusyProperty = AvaloniaProperty.Register<SearchInput, bool>(nameof(IsBusy));
    public static readonly DirectProperty<SearchInput, int> CountProperty =
        AvaloniaProperty.RegisterDirect<SearchInput, int>(nameof(Count), o => o.Count);
    public static readonly StyledProperty<IBrush?> BackgroundProperty = Border.BackgroundProperty.AddOwner<Other>();
    public static readonly StyledProperty<double> OtherProperty = AvaloniaProperty.Register<Other, double>(nameof(Other));
    public static readonly AttachedProperty<int> RowProperty = AvaloniaProperty.RegisterAttached<SearchInput, Control, int>("Row");
}`;
  assert.deepStrictEqual(P.readControlProperties(src, 'SearchInput').map((p) => p.name + ':' + p.type), ['Text:string?', 'IsBusy:bool', 'Count:int', 'Background:IBrush?']);
});
