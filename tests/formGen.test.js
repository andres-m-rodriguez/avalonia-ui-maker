const test = require('node:test');
const assert = require('node:assert');
const G = require('../out/axaml/formGen');
const { parseAxaml } = require('../out/axaml/parser');

const MODEL = `using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace My.App.Models;

public enum Priority { Low, Normal = 5, High }

public class TodoTask
{
    [Required(ErrorMessage = "needed")]
    public string Title { get; set; } = "";
    public string? Notes { get; set; }
    public DateTimeOffset? DueDate { get; set; }
    public DateTime Created { get; set; }
    public TimeSpan Reminder { get; set; }
    public Priority Priority { get; set; }
    public int Estimate { get; set; }
    public bool IsDone { get; set; }
    public string Password { get; set; } = "";
    public List<string> Tags { get; set; } = new();
    public Person Owner { get; set; }
    public string Id { get; init; } = "";
    public required string Code { get; set; }
}

public class MainWindowViewModel : Window { public string Title { get; set; } }
public class Empty { public List<string> Only { get; set; } }
`;

test('humanize turns member names into labels', () => {
  assert.strictEqual(G.humanize('DueDate'), 'Due date');
  assert.strictEqual(G.humanize('HTTPServer'), 'HTTP server');
  assert.strictEqual(G.humanize('IsDone'), 'Done');
  assert.strictEqual(G.humanize('first_name'), 'First name');
  assert.strictEqual(G.humanize('X'), 'X');
});

test('findModels reads a class and suggests a control for each property', () => {
  const models = G.findModels([{ file: 'Models/TodoTask.cs', text: MODEL }]);
  assert.deepStrictEqual(models.map((m) => m.name), ['TodoTask'], 'windows and classes with nothing to edit are left out');
  const m = models[0];
  assert.strictEqual(m.ns, 'My.App.Models');
  const kind = (n) => m.fields.find((f) => f.member === n);
  assert.strictEqual(kind('Title').kind, 'text');
  assert.strictEqual(kind('Title').required, true, 'a [Required] attribute');
  assert.strictEqual(kind('Code').required, true, 'the required keyword');
  assert.strictEqual(kind('Notes').kind, 'multi');
  assert.strictEqual(kind('Notes').span, 2);
  assert.strictEqual(kind('Password').kind, 'password');
  assert.strictEqual(kind('DueDate').kind, 'date');
  assert.strictEqual(kind('Created').kind, 'date');
  assert.strictEqual(kind('Reminder').kind, 'time');
  assert.strictEqual(kind('Estimate').kind, 'number');
  assert.strictEqual(kind('IsDone').kind, 'toggle');
  assert.strictEqual(kind('IsDone').label, 'Done');
  assert.strictEqual(kind('Id').kind, 'readonly', 'no public setter');
  assert.strictEqual(kind('Priority').kind, 'combo');
  assert.deepStrictEqual(kind('Priority').enumMembers, ['Low', 'Normal', 'High']);
  assert.strictEqual(kind('Priority').enumNs, 'My.App.Models');
  assert.deepStrictEqual(m.skipped.sort(), ['Owner', 'Tags'], 'collections and other classes cannot be edited in a form');
});

test('formAxaml writes a well formed UserControl bound to the class', () => {
  const m = G.findModels([{ file: 'a.cs', text: MODEL }])[0];
  const pick = (names) => names.map((n) => m.fields.find((f) => f.member === n));
  const spec = { name: 'TodoTaskForm', ns: 'My.App.Views', model: { name: m.name, ns: m.ns }, title: 'New task', columns: 2, buttons: true, fields: pick(['Title', 'Notes', 'DueDate', 'Created', 'Priority', 'Estimate', 'IsDone']) };
  const xml = G.formAxaml(spec);
  assert.deepStrictEqual(parseAxaml(xml).errors, [], xml);
  assert.ok(xml.includes('x:Class="My.App.Views.TodoTaskForm"'));
  assert.ok(xml.includes('x:DataType="models:TodoTask"') && xml.includes('xmlns:models="using:My.App.Models"'));
  assert.ok(xml.includes('Text="Title *"'), 'required fields are marked');
  assert.ok(xml.includes('<TextBox Text="{Binding Title}" PlaceholderText="Enter title" />'));
  assert.ok(xml.includes('AcceptsReturn="True"'));
  assert.ok(xml.includes('<DatePicker SelectedDate="{Binding DueDate}" />'), 'DatePicker edits a DateTimeOffset');
  assert.ok(xml.includes('<CalendarDatePicker SelectedDate="{Binding Created}"'), 'a DateTime needs CalendarDatePicker');
  assert.ok(xml.includes('<models:Priority>High</models:Priority>'), 'the enum members become the items');
  assert.ok(xml.includes('FormatString="0"'));
  assert.ok(xml.includes('<ToggleSwitch IsChecked="{Binding IsDone}" />'));
  assert.ok(xml.includes('<Button Content="Save" Classes="accent" Click="OnSave" />'));
  // Title is half width, Notes a full row; the date and the DateTime share a row; Priority and Estimate share one; IsDone is alone again
  assert.ok(xml.includes('RowDefinitions="Auto,Auto,Auto,Auto,Auto"') && xml.includes('ColumnDefinitions="*,*"'));
  assert.ok(xml.includes('<StackPanel Grid.Row="0" Grid.Column="0" Spacing="4">'));
  assert.ok(xml.includes('<StackPanel Grid.Row="1" Grid.Column="0" Grid.ColumnSpan="2" Spacing="4">'));
  assert.ok(xml.includes('<StackPanel Grid.Row="2" Grid.Column="0" Spacing="4">') && xml.includes('<StackPanel Grid.Row="2" Grid.Column="1" Spacing="4">'));
  assert.ok(xml.includes('<StackPanel Grid.Row="4" Grid.Column="0" Spacing="4">'));
  // one column puts every field on its own row and drops the column definitions
  const one = G.formAxaml(Object.assign({}, spec, { columns: 1, buttons: false }));
  assert.deepStrictEqual(parseAxaml(one).errors, [], one);
  assert.ok(one.includes('RowDefinitions="Auto,Auto,Auto,Auto,Auto,Auto,Auto"') && !one.includes('ColumnDefinitions') && !one.includes('Button'));
  assert.ok(one.includes('<StackPanel Grid.Row="6" Spacing="4">'));
});

test('formAxaml escapes labels and handles a model without a namespace, check boxes and read-only fields', () => {
  const f = (member, kind, extra) => Object.assign({ member, type: 'string', label: member, kind, required: false, span: 1, placeholder: '' }, extra || {});
  const spec = { name: 'F', ns: 'A', model: { name: 'M', ns: '' }, title: 'A & "B"', columns: 1, buttons: false, fields: [f('Name', 'text', { label: 'Tom & <Jerry>' }), f('Agree', 'check'), f('Id', 'readonly')] };
  const xml = G.formAxaml(spec);
  assert.deepStrictEqual(parseAxaml(xml).errors, [], xml);
  assert.ok(xml.includes('x:DataType="M"') && !xml.includes('xmlns:models'));
  assert.ok(xml.includes('Text="Tom &amp; &lt;Jerry>"') && xml.includes('Text="A &amp; &quot;B&quot;"'));
  assert.ok(xml.includes('<CheckBox IsChecked="{Binding Agree}" Content="Agree" />'));
  assert.ok(xml.includes('<TextBlock Text="{Binding Id}" />'));
});

test('a class with a primary constructor only has the properties it declares, a record has its parameters too', () => {
  const cls = `public class TodoTask(string title, string description, bool isCompleted)
{
   public string Title { get; set; } = title;
   public string Description { get; set; } = description;
   public bool IsCompleted { get; set; } = isCompleted;
}`;
  const G = require('../out/axaml/formGen');
  const models = G.findModels([{ file: 'TodoTask.cs', text: cls }]);
  assert.deepStrictEqual(models[0].fields.map((f) => f.member), ['Title', 'Description', 'IsCompleted'], 'the constructor parameters are not fields');
  assert.deepStrictEqual(models[0].fields.map((f) => f.kind), ['text', 'multi', 'toggle']);
  const props = (src, n) => require('../out/axaml/codeBehind').publicProperties(src, n).map((p) => p.name + (p.canWrite ? '' : ' (init)'));
  assert.deepStrictEqual(props('public struct P(int x) { public int X { get; set; } = x; }', 'P'), ['X']);
  assert.deepStrictEqual(props('public record R(string Name, int Age);', 'R'), ['Name (init)', 'Age (init)'], 'a record keeps its positional properties');
  assert.deepStrictEqual(props('public record class R2(string Name) { public int Extra { get; set; } }', 'R2'), ['Name (init)', 'Extra']);
});

test('the code-behind of a form exposes Saved and Cancelled when it has the buttons', () => {
  const G = require('../out/axaml/formGen');
  const spec = { name: 'TodoTaskForm', ns: 'App.Views', model: { name: 'TodoTask', ns: 'App.Models' }, title: 'T', columns: 1, buttons: true, fields: [] };
  const cs = G.formCodeBehind(spec);
  assert.ok(cs.includes('public event EventHandler<TodoTask>? Saved;'), cs);
  assert.ok(cs.includes('public event EventHandler? Cancelled;'));
  assert.ok(cs.includes('private void OnSave(object? sender, RoutedEventArgs e)') && cs.includes('private void OnCancel('));
  assert.ok(cs.includes('using App.Models;') && cs.includes('using Avalonia.Interactivity;') && cs.startsWith('using System;'));
  assert.ok(G.formAxaml(spec).includes('Click="OnCancel"'));
  const plain = G.formCodeBehind(Object.assign({}, spec, { buttons: false }));
  assert.ok(!plain.includes('Saved') && !plain.includes('OnSave') && plain.includes('InitializeComponent();'), plain);
  assert.ok(!G.formAxaml(Object.assign({}, spec, { buttons: false })).includes('OnSave'));
});