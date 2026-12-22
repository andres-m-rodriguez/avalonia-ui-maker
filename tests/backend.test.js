// Exercises the TypeScript backend (src/Features/*/Backend) the way the shell does: protocol messages in, effects out.
// Edits land in in-memory documents, as they would in the editor; new files are written to a temporary project.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TsBackend } = require('../out/Features/Common/Backend/tsBackend');
const { Ctx, Workspace, ProjectCache } = require('../out/Features/Common/Backend/context');
const { findTemplateNode } = require('../out/Features/Common/Bindings/bindables');
const { bindStyledProperty } = require('../out/Features/CodeBehind/Backend');
const { applyEdits } = require('../out/axaml/edit');
const { parseAxaml } = require('../out/axaml/parser');

const norm = (f) => path.normalize(f).toLowerCase();

/**
 * A designer session on `file`: send(msg) runs a request and applies its effects (confirm and prompt are answered yes,
 * or with `answer`), snap(type) asks for a snapshot. `open` are other files open in the editor, with their text.
 */
function designer(file, text, open = {}) {
  const backend = new TsBackend();
  const docs = new Map();
  const set = (f, t) => docs.set(norm(f), { file: f, text: t });
  set(file, text);
  for (const [f, t] of Object.entries(open)) set(f, t);
  const toasts = [];
  const posts = [];
  const session = { file, config: { autoSave: true, renameInCodeBehind: true, gridSize: 8 } };
  const sync = () => { for (const d of docs.values()) backend.syncDocument(d.file, d.text); };
  const textOf = (f) => docs.get(norm(f))?.text;
  async function send(msg, answer) {
    sync();
    const out = await backend.handle(session, msg);
    const all = [...out];
    for (const e of out) {
      if (e.kind === 'edit') {
        if (!docs.has(norm(e.file))) set(e.file, fs.readFileSync(e.file, 'utf8'));
        const d = docs.get(norm(e.file));
        d.text = applyEdits(d.text, e.edits);
      } else if (e.kind === 'write') {
        fs.mkdirSync(path.dirname(e.file), { recursive: true });
        fs.writeFileSync(e.file, e.text);
      } else if (e.kind === 'copy') {
        fs.mkdirSync(path.dirname(e.to), { recursive: true });
        fs.copyFileSync(e.from, e.to);
      } else if (e.kind === 'toast') toasts.push(e.message);
      else if (e.kind === 'post') posts.push(e.message);
      else if (e.kind === 'confirm' && answer !== false) all.push(...(await send(e.then, answer)));
      else if (e.kind === 'prompt') {
        const v = typeof answer === 'string' ? answer : e.value;
        if (v) all.push(...(await send({ ...e.then, [e.field]: v }, answer)));
      }
    }
    return all;
  }
  /** True when the request changed a file. */
  const wrote = async (msg) => (await send(msg)).some((e) => e.kind === 'edit' || e.kind === 'write');
  const snap = async (type) => { sync(); return backend.snapshot(session, type); };
  /** A request context on the current documents, to call one backend function directly. */
  const cx = () => {
    const ws = new Workspace();
    for (const d of docs.values()) ws.sync(d.file, d.text);
    return new Ctx({ ws, cache: new ProjectCache() }, session);
  };
  return { session, send, wrote, snap, cx, text: () => textOf(file), textOf, toasts, posts };
}

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avmk-backend-'));
  fs.writeFileSync(path.join(dir, 'Demo.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><Nullable>enable</Nullable><AvaloniaUseCompiledBindingsByDefault>true</AvaloniaUseCompiledBindingsByDefault></PropertyGroup><ItemGroup><PackageReference Include="Avalonia" Version="12.0.0" /></ItemGroup></Project>');
  fs.writeFileSync(path.join(dir, 'Person.cs'), 'namespace Demo.Models;\n\npublic record Person(string Name, int Age);\n');
  const cs = `using Avalonia.Controls;
using System.Collections.ObjectModel;
using Demo.Models;

namespace Demo;

public partial class MainWindow : Window
{
    public ObservableCollection<Person> People { get; } = new();
    public Person? Selected { get; set; }
    public int Count { get; set; }
    public string Title2 { get; set; } = "";

    public MainWindow()
    {
        InitializeComponent();
    }
}
`;
  const csFile = path.join(dir, 'MainWindow.axaml.cs');
  fs.writeFileSync(csFile, cs);
  const axaml = `<Window xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        x:Class="Demo.MainWindow">
    <ListBox x:Name="list" />
</Window>
`;
  const file = path.join(dir, 'MainWindow.axaml');
  fs.writeFileSync(file, axaml);
  return { dir, file, axaml, cs, csFile };
}

/** The main window of the project, with its code-behind open in the editor. */
function mainWindow(p = project(), text = p.axaml) {
  return { ...p, d: designer(p.file, text, { [p.csFile]: fs.readFileSync(p.csFile, 'utf8') }) };
}

test('bindables reports every public member with its kind and the item types of collections', async () => {
  const { d } = mainWindow();
  const { info } = await d.snap('bindables');
  assert.strictEqual(info.className, 'MainWindow');
  assert.strictEqual(info.source, 'code-behind');
  assert.deepStrictEqual(info.members.map((m) => `${m.name}:${m.kind}`).sort(), ['Count:number', 'People:collection', 'Selected:other', 'Title2:string']);
  assert.deepStrictEqual(info.props, ['Title2']);
  assert.deepStrictEqual(info.types.Person.members.map((m) => m.name), ['Age', 'Name']);
  assert.strictEqual(info.types.Person.ns, 'Demo.Models');
});

test('createItemTemplate adds a DataTemplate typed to the item class and imports its namespace', async () => {
  const { d } = mainWindow();
  await d.send({ type: 'createItemTemplate', path: '0', itemType: 'Person', prop: 'Name' });
  assert.match(d.text(), /xmlns:local="using:Demo\.Models"/);
  assert.match(d.text(), /<ListBox\.ItemTemplate>/);
  assert.match(d.text(), /<DataTemplate x:DataType="local:Person">/);
  assert.match(d.text(), /<TextBlock Text="\{Binding Name\}" \/>/);
  assert.deepStrictEqual(parseAxaml(d.text()).errors, [], d.text());
  // second call refuses
  await d.send({ type: 'createItemTemplate', path: '0', itemType: 'Person', prop: 'Name' });
  assert.ok(d.toasts.some((t) => t.includes('already has an ItemTemplate')));
  assert.strictEqual((d.text().match(/ItemTemplate>/g) || []).length, 2);
});

test('createItemTemplate for a list of strings binds the item itself', async () => {
  const { d } = mainWindow();
  await d.send({ type: 'createItemTemplate', path: '0', itemType: 'string' });
  assert.match(d.text(), /<DataTemplate x:DataType="x:String">/);
  assert.match(d.text(), /\{Binding \.\}/);
});

test('createItemTemplate with edit opens the template tab, named after the list', async () => {
  const { d } = mainWindow();
  const out = await d.send({ type: 'createItemTemplate', path: '0', itemType: 'Person', edit: true });
  assert.deepStrictEqual(out.find((e) => e.kind === 'openTemplate'), { kind: 'openTemplate', listPath: '0', title: 'Item template: list' });
});

test('a binding to a collection only sets DataContext and x:DataType; it does not rewrite the property', async () => {
  const { d, csFile } = mainWindow();
  await d.send({ type: 'ops', ops: [], bind: 'People' });
  const cs = d.textOf(csFile);
  assert.match(cs, /DataContext = this;/);
  assert.ok(cs.includes('public ObservableCollection<Person> People { get; } = new();'), 'collection untouched');
  assert.ok(!/INotifyPropertyChanged/.test(cs), 'no notification plumbing for a collection');
  assert.match(d.text(), /x:DataType="local:MainWindow"/);
  assert.match(d.text(), /xmlns:local="using:Demo"/);
  // a plain int property is made reactive
  await d.send({ type: 'ops', ops: [], bind: 'Count' });
  assert.match(d.textOf(csFile), /NotifyPropertyChanged\(nameof\(Count\)\)/);
  assert.match(d.textOf(csFile), /private int _count/);
});

// Optional: with AVMK_EMIT_DIR set, writes the files produced by a complete binding session so a real dotnet build can check them.
test('emit a complete binding session for a real build', { skip: !process.env.AVMK_EMIT_DIR }, async () => {
  const out = process.env.AVMK_EMIT_DIR;
  const p = project();
  const { d } = mainWindow(p, p.axaml.replace('<ListBox x:Name="list" />', '<StackPanel>\n        <TextBlock x:Name="title" />\n        <ListBox x:Name="list" />\n    </StackPanel>'));
  const setBinding = (nodePath, prop, value, bind) => d.send({ type: 'ops', ops: [{ type: 'setProps', paths: [nodePath], changes: { [prop]: value } }], bind });
  await setBinding('0.0', 'Text', '{Binding Title2}', 'Title2');
  await setBinding('0.1', 'ItemsSource', '{Binding People}', 'People');
  await setBinding('0.1', 'SelectedItem', '{Binding Selected, Mode=TwoWay}', 'Selected');
  await d.send({ type: 'createItemTemplate', path: '0.1', itemType: 'Person', prop: 'Name' });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'MainWindow.axaml'), d.text());
  fs.writeFileSync(path.join(out, 'MainWindow.axaml.cs'), d.textOf(p.csFile));
  fs.writeFileSync(path.join(out, 'Person.cs'), fs.readFileSync(path.join(p.dir, 'Person.cs'), 'utf8'));
});

// ---------------------------------------------------------------- item template editor
function todoProject() {
  const p = project();
  fs.writeFileSync(path.join(p.dir, 'TodoTask.cs'), 'namespace Demo.Models;\n\npublic record TodoTask(string Title, string? Description, bool IsCompleted);\n');
  const cs = `using Avalonia.Controls;
using System.Collections.ObjectModel;
using Demo.Models;

namespace Demo;

public partial class MainWindow : Window
{
    public ObservableCollection<TodoTask> Tasks { get; } = new();
    public MainWindow() { InitializeComponent(); }
}
`;
  fs.writeFileSync(p.csFile, cs);
  const axaml = `<Window xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        x:Class="Demo.MainWindow">
    <ListBox ItemsSource="{Binding Tasks}" />
</Window>
`;
  fs.writeFileSync(p.file, axaml);
  return { ...p, axaml, cs, d: designer(p.file, axaml) };
}

test('item template editor: context is the DataTemplate x:DataType, with nullability and writability', async () => {
  const { d } = todoProject();
  await d.send({ type: 'createItemTemplate', path: '0', itemType: 'TodoTask' });
  const dt = findTemplateNode(parseAxaml(d.text()).root, '0');
  assert.ok(dt, d.text());
  assert.strictEqual(dt.name, 'DataTemplate');
  d.session.template = { listPath: '0' };
  const { info } = await d.snap('bindables');
  assert.strictEqual(info.className, 'TodoTask');
  assert.strictEqual(info.source, 'DataTemplate x:DataType');
  const by = Object.fromEntries(info.members.map((m) => [m.name, m]));
  assert.deepStrictEqual([by.Title.kind, by.Title.nullable, by.Description.nullable, by.IsCompleted.kind, by.IsCompleted.canWrite], ['string', false, true, 'bool', false]);
  // the doc message for the template panel is rooted at the DataTemplate and keeps absolute paths
  const msg = await d.snap('doc');
  assert.strictEqual(msg.kind, 'DataTemplate');
  assert.strictEqual(msg.tree.local, 'DataTemplate');
  assert.strictEqual(msg.tree.path, '0.0.0');
  assert.strictEqual(msg.tree.children[0].local, 'StackPanel');
  assert.strictEqual(msg.tree.children[0].path, '0.0.0.0');
  assert.deepStrictEqual(msg.template, { listLocal: 'ListBox', itemType: 'TodoTask', stale: null });
});

test('item template editor: edits made through the template paths land inside the DataTemplate', async () => {
  const { d } = todoProject();
  await d.send({ type: 'createItemTemplate', path: '0', itemType: 'TodoTask' });
  const before = d.text();
  // insert a CheckBox bound to IsCompleted into the template's StackPanel (path 0.0.0.0), like the designer does
  d.session.template = { listPath: '0' };
  await d.send({ type: 'ops', ops: [{ type: 'insert', parent: '0.0.0.0', tag: 'CheckBox', attrs: { IsChecked: '{Binding IsCompleted, Mode=OneWay}', Content: null } }] });
  assert.notStrictEqual(d.text(), before);
  assert.match(d.text(), /<TextBlock Text="\{Binding Title\}" \/>/, 'the default template prefers a name like field');
  assert.match(d.text(), /<CheckBox IsChecked="\{Binding IsCompleted, Mode=OneWay\}" \/>/);
  const { nodeAtPath, pathFromString } = require('../out/axaml/parser');
  const parsed = parseAxaml(d.text());
  assert.deepStrictEqual(parsed.errors, [], d.text());
  assert.ok(nodeAtPath(parsed.root, pathFromString('0.0.0.0')).children.some((c) => c.name === 'CheckBox'));
  // x:DataType is untouched and the view class is not turned into the binding source
  assert.match(d.text(), /<DataTemplate x:DataType="local:TodoTask">/);
});

test('a binding inside a template never edits the view or the item record', async () => {
  const { d, dir, csFile } = todoProject();
  await d.send({ type: 'createItemTemplate', path: '0', itemType: 'TodoTask' });
  const recBefore = fs.readFileSync(path.join(dir, 'TodoTask.cs'), 'utf8');
  const csBefore = fs.readFileSync(csFile, 'utf8');
  const textBefore = d.text();
  d.session.template = { listPath: '0' };
  const out = await d.send({ type: 'ops', ops: [], bind: 'Title' });
  assert.deepStrictEqual(out.filter((e) => e.kind === 'edit' || e.kind === 'write'), []);
  assert.strictEqual(fs.readFileSync(csFile, 'utf8'), csBefore);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'TodoTask.cs'), 'utf8'), recBefore);
  assert.strictEqual(d.text(), textBefore, 'the window keeps its own DataContext and x:DataType');
});

test('a template typed for the old item type is reported stale and retype moves it to the new type', async () => {
  const p = todoProject();
  // the view used to hold strings: the template was created for them
  const old = `<Window xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        x:Class="Demo.MainWindow">
    <ListBox ItemsSource="{Binding Tasks}">
        <ListBox.ItemTemplate>
            <DataTemplate x:DataType="x:String">
                <StackPanel>
                    <TextBlock Text="{Binding ., StringFormat=Task: {0}}" />
                    <TextBlock Text="Static" />
                </StackPanel>
            </DataTemplate>
        </ListBox.ItemTemplate>
    </ListBox>
</Window>
`;
  fs.writeFileSync(p.file, old);
  const d = designer(p.file, old);
  d.session.template = { listPath: '0' };
  assert.deepStrictEqual((await d.snap('doc')).template.stale, { expected: 'TodoTask', current: 'String' });
  await d.send({ type: 'retypeTemplate' });
  assert.match(d.text(), /xmlns:local="using:Demo\.Models"/);
  assert.match(d.text(), /<DataTemplate x:DataType="local:TodoTask">/);
  assert.match(d.text(), /<TextBlock Text="\{Binding Title, StringFormat=Task: \{0\}\}" \/>/, d.text());
  assert.match(d.text(), /Text="Static"/);
  assert.deepStrictEqual(parseAxaml(d.text()).errors, [], d.text());
  assert.strictEqual((await d.snap('doc')).template.stale, null);
  assert.ok(d.toasts.some((t) => t.includes('TodoTask')));
});

// ---------------------------------------------------------------- page bar
function pagesProject() {
  const { dir } = project();
  fs.mkdirSync(path.join(dir, 'Views'));
  const win = (cls) => `<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="${cls}"><Grid/></Window>`;
  const uc = (cls) => `<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="${cls}"><Grid/></UserControl>`;
  fs.writeFileSync(path.join(dir, 'MainWindow.axaml'), win('Demo.MainWindow'));
  fs.writeFileSync(path.join(dir, 'Views', 'SettingsPage.axaml'), uc('Demo.Views.SettingsPage'));
  fs.writeFileSync(path.join(dir, 'App.axaml'), '<Application xmlns="https://github.com/avaloniaui" x:Class="Demo.App" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"></Application>');
  fs.writeFileSync(path.join(dir, 'Styles.axaml'), '<Styles xmlns="https://github.com/avaloniaui"></Styles>');
  return dir;
}

test('pages lists the Windows and UserControls of the project, not App or style files', async () => {
  const dir = pagesProject();
  const file = path.join(dir, 'MainWindow.axaml');
  const pages = await designer(file, fs.readFileSync(file, 'utf8')).snap('pages');
  assert.strictEqual(pages.current, file);
  assert.strictEqual(pages.project, 'Demo');
  assert.deepStrictEqual(pages.items.map((p) => [p.name, p.kind, p.rel]), [['MainWindow', 'Window', 'MainWindow.axaml'], ['SettingsPage', 'UserControl', path.join('Views', 'SettingsPage.axaml')]]);
  // the toolbox gets the other UserControls with their drawing
  const controls = await designer(file, fs.readFileSync(file, 'utf8')).snap('projectControls');
  assert.deepStrictEqual(controls.items.map((c) => c.tag), ['SettingsPage']);
  assert.strictEqual(controls.trees.SettingsPage.local, 'UserControl');
});

test('resources lists the x:Key resources of the project dictionaries, then the Fluent keys', async () => {
  const { dir, file, axaml } = project();
  fs.writeFileSync(path.join(dir, 'App.axaml'), `<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.App">
  <Application.Resources>
    <SolidColorBrush x:Key="BrandBrush">#FF3366</SolidColorBrush>
    <Color x:Key="BrandColor">#FF3366</Color>
    <CornerRadius x:Key="CardRadius">8</CornerRadius>
  </Application.Resources>
</Application>`);
  fs.writeFileSync(path.join(dir, 'Theme.axaml'), `<ResourceDictionary xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"><Thickness x:Key="PageGap">12</Thickness></ResourceDictionary>`);
  const { items } = await designer(file, axaml).snap('resources');
  const byKey = Object.fromEntries(items.map((r) => [r.key, r]));
  assert.strictEqual(byKey.BrandBrush.kind, 'brush');
  assert.strictEqual(byKey.BrandBrush.value, '#FF3366');
  assert.strictEqual(byKey.BrandBrush.source, 'App.axaml');
  assert.strictEqual(byKey.BrandColor.kind, 'color');
  assert.strictEqual(byKey.CardRadius.kind, 'corner');
  assert.strictEqual(byKey.PageGap.kind, 'thickness');
  assert.strictEqual(byKey.PageGap.source, path.join('Theme.axaml'));
  // Fluent keys follow the project ones, and a project key with the same name wins
  assert.strictEqual(byKey.ControlCornerRadius.source, 'Fluent theme');
  assert.strictEqual(items.findIndex((r) => r.source === 'Fluent theme'), items.length - 7);
});

// ---------------------------------------------------------------- add a property to the code-behind
const addProperty = (d, name, valueType) => d.wrote({ type: 'addProperty', name, valueType });

test('addProperty writes a bindable INotifyPropertyChanged property into the view code-behind', async () => {
  const { d, csFile, cs } = mainWindow();
  assert.strictEqual(await addProperty(d, 'Heading', 'string'), true, d.toasts.join(' | '));
  const src = d.textOf(csFile);
  assert.notStrictEqual(src, cs);
  // the same generator as binding: a backing field, a notifying setter and the event plumbing
  assert.match(src, /private string _heading = "";/);
  assert.match(src, /public string Heading\s*\{\s*get => _heading;/);
  assert.match(src, /NotifyPropertyChanged\(nameof\(Heading\)\)/);
  assert.match(src, /INotifyPropertyChanged/);
  // the property is listed as bindable
  const { info } = await d.snap('bindables');
  assert.ok(info.members.some((m) => m.name === 'Heading' && m.kind === 'string' && m.canWrite === true), JSON.stringify(info.members));
});

test('addProperty rejects a bad name, a duplicate member and a view without code-behind', async () => {
  const { d, csFile, cs, file } = mainWindow();
  assert.strictEqual(await addProperty(d, '2Bad', 'string'), false);
  assert.strictEqual(await addProperty(d, 'Title2', 'string'), false, 'Title2 already exists');
  assert.strictEqual(await addProperty(d, 'Count', 'int'), false, 'Count already exists');
  assert.strictEqual(await addProperty(d, 'Thing', 'Dictionary<string, int>'), false, 'only generic collections are written');
  assert.strictEqual(d.textOf(csFile), cs, 'nothing is written when it fails');
  assert.ok(d.toasts.some((t) => t.includes('already has a member called Title2')));
  // a view with no x:Class cannot take a property
  const noClass = designer(file, '<Window xmlns="https://github.com/avaloniaui"><Grid/></Window>');
  assert.strictEqual(await addProperty(noClass, 'Foo', 'string'), false);
});

test('addProperty for a nullable and a value type leaves no string initializer', async () => {
  const { d, csFile } = mainWindow();
  assert.strictEqual(await addProperty(d, 'Note', 'string?'), true, d.toasts.join(' | '));
  assert.strictEqual(await addProperty(d, 'Done', 'bool'), true, d.toasts.join(' | '));
  assert.match(d.textOf(csFile), /public string\? Note\s*\{\s*get => _note;/);
  assert.match(d.textOf(csFile), /private bool _done;/);
});

test('addProperty never leaves a stray semicolon after a generated property', async () => {
  const { d, csFile } = mainWindow();
  for (const [n, t] of [['Heading', 'string'], ['Note', 'string?'], ['Done', 'bool'], ['Count2', 'int']]) assert.strictEqual(await addProperty(d, n, t), true, d.toasts.join(' | '));
  const src = d.textOf(csFile);
  assert.doesNotMatch(src, /^\s*;\s*$/m);
  assert.doesNotMatch(src, /\}\s*;\s*\n\s*\n\s*public/);
  assert.ok(src.includes('public bool Done'));
});

test('bindables marks the data class as the view\'s own class when x:DataType names it', async () => {
  const { file, axaml } = project();
  const info = async (text) => (await designer(file, text).snap('bindables')).info;
  const own = await info(axaml.replace('x:Class="Demo.MainWindow">', 'x:Class="Demo.MainWindow" x:DataType="local:MainWindow" xmlns:local="using:Demo">'));
  assert.strictEqual(own.source, 'x:DataType');
  assert.strictEqual(own.ownClass, true);
  const other = await info(axaml.replace('x:Class="Demo.MainWindow">', 'x:Class="Demo.MainWindow" x:DataType="local:Person" xmlns:local="using:Demo.Models">'));
  assert.strictEqual(other.className, 'Person');
  assert.strictEqual(other.ownClass, false);
  assert.strictEqual((await info(axaml)).ownClass, true);
});

test('wireEvent writes a short args type with its using and no fully qualified name, then shows the handler', async () => {
  const p = project();
  const { d, csFile } = mainWindow(p, '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow"><Grid><Border x:Name="pad" /></Grid></Window>');
  const out = await d.send({ type: 'wireEvent', path: '0.0', event: 'PointerPressed', handler: 'OnDown' });
  const src = d.textOf(csFile);
  assert.match(src, /using Avalonia\.Input;/);
  assert.match(src, /private void OnDown\(object\? sender, PointerPressedEventArgs e\)/);
  assert.ok(!src.includes('Avalonia.Input.PointerPressedEventArgs'), 'no fully qualified args type');
  assert.match(d.text(), /PointerPressed="OnDown"/);
  const shown = out.find((e) => e.kind === 'openText');
  assert.ok(shown && shown.file === csFile && shown.column === 8 && Number.isInteger(shown.line), JSON.stringify(shown));
  // wiring the same handler again adds nothing
  await d.send({ type: 'wireEvent', path: '0.0', event: 'PointerPressed', handler: 'OnDown' });
  assert.strictEqual(d.textOf(csFile), src);
});

test('addProperty initializes a non-nullable reference type so the compiler does not warn', async () => {
  const { d, csFile } = mainWindow();
  assert.strictEqual(await addProperty(d, 'Chosen', 'TodoTask'), true, d.toasts.join(' | '));
  assert.match(d.textOf(csFile), /private TodoTask _chosen = default!;/);
  assert.strictEqual(await addProperty(d, 'Due', 'DateTime'), true, d.toasts.join(' | '));
  assert.match(d.textOf(csFile), /private DateTime _due;/);
  assert.strictEqual(await addProperty(d, 'Picked', 'TodoTask?'), true, d.toasts.join(' | '));
  assert.match(d.textOf(csFile), /public TodoTask\? Picked/);
});

test('addProperty adds using System for DateTime and leaves other usings alone', async () => {
  const { d, csFile } = mainWindow();
  assert.strictEqual(await addProperty(d, 'Due', 'DateTime'), true, d.toasts.join(' | '));
  assert.match(d.textOf(csFile), /^using System;$/m);
  assert.strictEqual(d.textOf(csFile).match(/^using System;$/gm).length, 1);
  assert.match(d.textOf(csFile), /public DateTime Due/);
  assert.strictEqual(await addProperty(d, 'Count3', 'int'), true, d.toasts.join(' | '));
  assert.strictEqual(d.textOf(csFile).match(/^using System;$/gm).length, 1, 'not added twice');
});

test('binding a control to a property the view registers writes #Root.Name and leaves the code-behind alone', async () => {
  const { dir } = project();
  const file = path.join(dir, 'Searchbar.axaml');
  const csFile = file + '.cs';
  const axaml = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.Searchbar">\n  <TextBox Text="{Binding SearchValue}" />\n</UserControl>\n';
  const cs = 'using Avalonia;\nusing Avalonia.Controls;\n\nnamespace Demo;\n\npublic partial class Searchbar : UserControl\n{\n    public static readonly StyledProperty<string> SearchValueProperty =\n        AvaloniaProperty.Register<Searchbar, string>(nameof(SearchValue), defaultValue: "");\n\n    public string SearchValue\n    {\n        get => GetValue(SearchValueProperty);\n        set => SetValue(SearchValueProperty, value);\n    }\n}\n';
  fs.writeFileSync(file, axaml);
  fs.writeFileSync(csFile, cs);
  const d = designer(file, axaml, { [csFile]: cs });
  await d.send({ type: 'ops', ops: [], bind: 'SearchValue' });
  assert.ok(d.text().includes('x:Name="Root"') && d.text().includes('Text="{Binding #Root.SearchValue}"'), d.text());
  assert.strictEqual(d.textOf(csFile), cs, 'a styled property needs no change notification code');
  // a name the view does not register is not handled this way
  assert.strictEqual(bindStyledProperty(d.cx(), 'Other'), false);
});

test('exposeProperty adds the styled property with the current value and binds the control to it', async () => {
  const { dir } = project();
  const file = path.join(dir, 'Searchbar.axaml');
  const csFile = file + '.cs';
  const axaml = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.Searchbar">\n  <TextBox Text="" PlaceholderText="Search..." />\n</UserControl>\n';
  const cs = 'using Avalonia.Controls;\n\nnamespace Demo;\n\npublic partial class Searchbar : UserControl\n{\n    public Searchbar()\n    {\n        InitializeComponent();\n    }\n}\n';
  fs.writeFileSync(file, axaml);
  fs.writeFileSync(csFile, cs);
  const d = designer(file, axaml, { [csFile]: cs });
  const expose = (name) => d.wrote({ type: 'exposeProperty', path: '0', prop: 'PlaceholderText', name, valueType: 'string', twoWay: true });
  assert.strictEqual(await expose('Placeholder'), true);
  assert.ok(d.text().includes('PlaceholderText="{Binding #Root.Placeholder}"') && d.text().includes('x:Name="Root"'), d.text());
  assert.ok(d.textOf(csFile).includes('AvaloniaProperty.Register<Searchbar, string>(nameof(Placeholder), defaultValue: "Search...", defaultBindingMode: BindingMode.TwoWay)'), d.textOf(csFile));
  assert.ok(d.textOf(csFile).includes('public string Placeholder'));
  // already bound: refused, nothing added
  const before = d.textOf(csFile);
  assert.strictEqual(await expose('Other'), false);
  assert.strictEqual(d.textOf(csFile), before);
});

function appFile(dir) {
  const app = path.join(dir, 'App.axaml');
  fs.writeFileSync(app, '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.App">\n  <Application.Styles>\n    <FluentTheme />\n  </Application.Styles>\n</Application>\n');
  return app;
}

test('Move into class: the values leave the control and go into the class in App.axaml', async () => {
  const { dir, file } = project();
  const app = appFile(dir);
  const d = designer(file, '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.MainWindow">\n  <Button Content="Add" Classes="primary" Background="#6C8CFF" CornerRadius="10"/>\n</Window>\n', { [app]: fs.readFileSync(app, 'utf8') });
  await d.send({ type: 'moveToClass', path: '0', cls: 'primary', props: ['Background', 'CornerRadius'], source: 'App.axaml' });
  assert.match(d.text(), /<Button Content="Add" Classes="primary"\/>/);
  assert.match(d.textOf(app), /Selector="Button.primary"[\s\S]*Background" Value="#6C8CFF"[\s\S]*CornerRadius" Value="10"/);
  assert.ok(d.toasts.some((t) => t.startsWith('Moved Background, CornerRadius into Button.primary')));
});

test('Move into class in a component keeps the class in the component, even with no Styles block yet', async () => {
  const { dir } = project();
  const app = appFile(dir);
  const file = path.join(dir, 'SearchBar.axaml');
  const text = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.SearchBar">\n  <StackPanel>\n    <TextBox Classes="input" Background="#FF0000" BorderBrush="#00FF00"/>\n    <Button Content="Go" Background="#123456"/>\n  </StackPanel>\n</UserControl>\n';
  fs.writeFileSync(file, text);
  const d = designer(file, text, { [app]: fs.readFileSync(app, 'utf8') });
  await d.send({ type: 'moveToClass', path: '0.0', cls: 'input', props: ['Background', 'BorderBrush'], source: 'SearchBar.axaml' });
  assert.ok(!/Selector="TextBox.input"/.test(d.textOf(app)), 'nothing in App.axaml');
  assert.match(d.text(), /<UserControl.Styles>[\s\S]*Selector="TextBox.input"[\s\S]*Background" Value="#FF0000"[\s\S]*BorderBrush" Value="#00FF00"/);
  assert.match(d.text(), /<TextBox Classes="input"\/>/, 'the values left the TextBox');
  assert.match(d.text(), /<Button Content="Go" Background="#123456"\/>/, 'and nothing else changed');
});

test('createItemTemplate with no item type adds a blank DataTemplate without x:DataType or bindings', async () => {
  const { d } = mainWindow();
  await d.send({ type: 'createItemTemplate', path: '0', itemType: '' });
  const t = d.text();
  assert.match(t, /<ListBox\.ItemTemplate>/);
  assert.match(t, /<DataTemplate>/);
  assert.ok(!/x:DataType|Binding \./.test(t), t);
  assert.match(t, /<TextBlock Text="Item" \/>/);
  assert.deepStrictEqual(parseAxaml(t).errors, [], t);
});

test('addProperty accepts a generic collection: a read-only property that starts empty, with its using', async () => {
  const { d, csFile } = mainWindow();
  assert.strictEqual(await addProperty(d, 'NavItems', 'ObservableCollection<NavItem>'), true, d.toasts.join(' | '));
  const src = d.textOf(csFile);
  assert.match(src, /public ObservableCollection<NavItem> NavItems \{ get; \} = new\(\);/);
  assert.match(src, /using System\.Collections\.ObjectModel;/);
  assert.ok(!/_navItems|NotifyPropertyChanged\(nameof\(NavItems\)\)/.test(src), 'no backing field or notification for a collection');
  // other generics and junk are still refused
  assert.strictEqual(await addProperty(d, 'Bad', 'Dictionary<string, int>'), false);
  assert.strictEqual(await addProperty(d, 'Bad2', 'List<>'), false);
});

test('a data class is created in a nested folder, with that folder namespace, and then found and imported', async () => {
  const { d, dir, csFile } = mainWindow();
  const make = (msg) => d.wrote({ type: 'createModelClass', ...msg });
  assert.strictEqual(await make({ name: 'NavItem', folder: 'Models/Navigation', props: [{ name: 'Title', type: 'string' }, { name: 'Icon', type: 'string' }, { name: 'Count', type: 'int' }] }), true, d.toasts.join(' | '));
  const written = fs.readFileSync(path.join(dir, 'Models', 'Navigation', 'NavItem.cs'), 'utf8');
  assert.match(written, /namespace Demo\.Models\.Navigation;/);
  assert.match(written, /public class NavItem/);
  assert.match(written, /public string Title/);
  assert.match(written, /public int Count/);
  assert.strictEqual(await make({ name: 'NavItem', folder: 'Other', props: [] }), false, 'a class with that name exists');
  const listed = (await d.snap('projectClasses')).items.find((c) => c.name === 'NavItem');
  assert.ok(listed && listed.folder === 'Models/Navigation' && listed.ns === 'Demo.Models.Navigation' && listed.props === 3, JSON.stringify(listed));
  assert.strictEqual(await make({ name: 'Dup', folder: '', props: [{ name: 'A', type: 'string' }, { name: 'A', type: 'int' }] }), false, 'a property twice');
  assert.strictEqual(await make({ name: 'class', folder: '', props: [] }), false);
  assert.strictEqual(await make({ name: 'Thing', folder: '../out', props: [] }), false);
  // a property typed with it: the code-behind gets the using of the folder namespace
  assert.strictEqual(await addProperty(d, 'NavItems', 'ObservableCollection<NavItem>'), true, d.toasts.join(' | '));
  assert.match(d.textOf(csFile), /using Demo\.Models\.Navigation;/);
  assert.match(d.textOf(csFile), /ObservableCollection<NavItem> NavItems/);
  // an item template for it: found in the folder, x:DataType with the right xmlns
  await d.send({ type: 'createItemTemplate', path: '0', itemType: 'NavItem', prop: 'Title' });
  assert.ok(/Demo\.Models\.Navigation/.test(d.text()), d.toasts.join(' | ') + d.text());
});

test('listItemTypes: the class of a list template, its properties, and the values of an enum property', async () => {
  const { dir, file } = project();
  fs.mkdirSync(path.join(dir, 'Navigation'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Navigation', 'NavItem.cs'), 'namespace Demo.Navigation;\npublic enum NavPage\n{\n    // todos\n    TodoList,\n    [Obsolete] Profile = 3,\n    Settings,\n}\npublic class NavItem\n{\n    public string Title { get; set; } = "";\n    public string Icon { get; set; } = "";\n    public NavPage Page { get; init; }\n    public bool IsNew { get; set; }\n}\n');
  const axaml = '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" xmlns:nav="using:Demo.Navigation" x:Class="Demo.MainWindow"><ListBox><ListBox.ItemTemplate><DataTemplate x:DataType="nav:NavItem"><TextBlock Text="{Binding Title}"/></DataTemplate></ListBox.ItemTemplate><nav:NavItem Title="Todos" Page="TodoList"/></ListBox></Window>';
  fs.writeFileSync(file, axaml);
  const msg = await designer(file, axaml).snap('listItemTypes');
  const types = msg.items;
  assert.strictEqual(types.length, 1);
  assert.strictEqual(types[0].name, 'NavItem');
  assert.strictEqual(types[0].ns, 'Demo.Navigation');
  const page = types[0].members.find((m) => m.name === 'Page');
  assert.deepStrictEqual(page && page.values, ['TodoList', 'Profile', 'Settings'], JSON.stringify(types[0].members));
  assert.strictEqual(page.kind, 'enum');
  assert.strictEqual(types[0].members.find((m) => m.name === 'IsNew').kind, 'bool');
  assert.strictEqual(types[0].members.find((m) => m.name === 'Title').kind, 'string');
  assert.deepStrictEqual(msg.enums.map((e) => e.name), ['NavPage']);
});

// ---------------------------------------------------------------- round trips through the shell's dialogs
test('deleting a resource asks first, with where it is used, and only deletes once confirmed', async () => {
  const { dir, file } = project();
  const app = path.join(dir, 'App.axaml');
  const appText = '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.App">\n  <Application.Resources>\n    <SolidColorBrush x:Key="BrandBrush">#FF3366</SolidColorBrush>\n  </Application.Resources>\n</Application>\n';
  fs.writeFileSync(app, appText);
  const view = '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow"><Border Background="{DynamicResource BrandBrush}"/></Window>';
  const d = designer(file, view, { [app]: appText });
  const asked = await d.send({ type: 'deleteResource', what: 'resource', key: 'BrandBrush', source: 'App.axaml' }, false);
  const q = asked.find((e) => e.kind === 'confirm');
  assert.strictEqual(q.message, 'Delete BrandBrush from App.axaml?');
  assert.match(q.detail, /used 1 time/);
  assert.strictEqual(d.textOf(app), appText, 'nothing deleted before the answer');
  await d.send({ type: 'deleteResource', what: 'resource', key: 'BrandBrush', source: 'App.axaml' });
  assert.ok(!d.textOf(app).includes('BrandBrush'), d.textOf(app));
  assert.ok(d.toasts.includes('Deleted BrandBrush from App.axaml.'));
});

test('sharing the items of a list asks for a key, then moves the items into a list resource', async () => {
  const { dir, file } = project();
  fs.writeFileSync(path.join(dir, 'Tag.cs'), 'namespace Demo.Models;\npublic class Tag { public string Name { get; set; } = ""; }\n');
  const view = '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" xmlns:m="using:Demo.Models" x:Class="Demo.MainWindow"><ListBox><ListBox.ItemTemplate><DataTemplate x:DataType="m:Tag"><TextBlock Text="{Binding Name}"/></DataTemplate></ListBox.ItemTemplate><m:Tag Name="One"/><m:Tag Name="Two"/></ListBox></Window>';
  const d = designer(file, view);
  const out = await d.send({ type: 'shareListItems', path: '0' }, 'Tags');
  const q = out.find((e) => e.kind === 'prompt');
  assert.strictEqual(q.value, 'Tags', 'the key is suggested from the item class');
  assert.strictEqual(q.field, 'key');
  assert.match(d.text(), /x:Key="Tags"/);
  assert.match(d.text(), /ItemsSource="\{StaticResource Tags\}"/);
});

test('copy puts the controls on the clipboard; paste inserts them with fresh names and selects them', async () => {
  const { file } = project();
  const d = designer(file, '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.MainWindow"><StackPanel><Button x:Name="go" Content="Go"/></StackPanel></Window>');
  const copied = await d.send({ type: 'copy', paths: ['0.0'] });
  const clip = copied.find((e) => e.kind === 'clipboard').text;
  assert.strictEqual(clip, '<Button x:Name="go" Content="Go"/>');
  const pasted = await d.send({ type: 'pasteText', parent: '0', text: clip });
  const names = [...d.text().matchAll(/<Button x:Name="(\w+)"/g)].map((m) => m[1]);
  assert.ok(names.length === 2 && names[0] === 'go' && names[1] !== 'go', d.text());
  assert.deepStrictEqual(pasted.find((e) => e.kind === 'select'), { kind: 'select', path: '0.1' });
  await d.send({ type: 'pasteText', parent: '0', text: 'not xaml' });
  assert.ok(d.toasts.includes('The clipboard does not contain AXAML controls.'));
});

test('a form view is written beside the page and opened in the designer', async () => {
  const { dir, file } = project();
  fs.writeFileSync(path.join(dir, 'Contact.cs'), 'namespace Demo.Models;\npublic class Contact\n{\n    public string Name { get; set; } = "";\n    public int Age { get; set; }\n}\n');
  const d = designer(file, fs.readFileSync(file, 'utf8'));
  await d.send({ type: 'loadFormModels' });
  const model = d.posts.find((m) => m.type === 'formModels').items.find((m) => m.name === 'Contact');
  assert.ok(model && model.fields.every((f) => Array.isArray(f.kinds)), JSON.stringify(model));
  const out = await d.send({ type: 'createForm', model: { name: 'Contact', ns: 'Demo.Models' }, name: 'ContactForm', fields: model.fields.map((f) => ({ member: f.member })) });
  const target = path.join(dir, 'ContactForm.axaml');
  assert.ok(fs.existsSync(target) && fs.existsSync(target + '.cs'));
  assert.deepStrictEqual(out.find((e) => e.kind === 'openDesigner'), { kind: 'openDesigner', file: target });
  // a second time the files exist: refused
  await d.send({ type: 'createForm', model: { name: 'Contact', ns: 'Demo.Models' }, name: 'ContactForm', fields: [{ member: 'Name' }] });
  assert.ok(d.toasts.includes('ContactForm.axaml already exists.'));
});

// ---------------------------------------------------------------- renaming a resource key
test('renaming an App.axaml resource renames its definition and every use it reaches, but not a view\'s own', async () => {
  const { dir, file, csFile } = project();
  const app = path.join(dir, 'App.axaml');
  const appText = '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.App">\n  <Application.Resources>\n    <ResourceDictionary>\n      <ResourceDictionary.ThemeDictionaries>\n        <ResourceDictionary x:Key="Light"><SolidColorBrush x:Key="Brand">#FF3366</SolidColorBrush></ResourceDictionary>\n        <ResourceDictionary x:Key="Dark"><SolidColorBrush x:Key="Brand">#AA2244</SolidColorBrush></ResourceDictionary>\n      </ResourceDictionary.ThemeDictionaries>\n      <SolidColorBrush x:Key="BrandSoft" Color="{StaticResource Brand}" />\n    </ResourceDictionary>\n  </Application.Resources>\n  <Application.Styles>\n    <Style Selector="Button.primary"><Setter Property="Background" Value="{DynamicResource Brand}" /></Style>\n  </Application.Styles>\n</Application>\n';
  fs.writeFileSync(app, appText);
  const view = '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow"><StackPanel><Border Background="{DynamicResource ResourceKey=Brand}"/><Border Background="{DynamicResource BrandSoft}"/></StackPanel></Window>';
  // a view with its own Brand keeps it, and its uses still point at its own
  const other = path.join(dir, 'Other.axaml');
  const otherText = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"><UserControl.Resources><SolidColorBrush x:Key="Brand">Red</SolidColorBrush></UserControl.Resources><Border Background="{DynamicResource Brand}"/></UserControl>';
  fs.writeFileSync(other, otherText);
  const cs = fs.readFileSync(csFile, 'utf8').replace('InitializeComponent();', 'InitializeComponent();\n        var b = this.FindResource("Brand");');
  const d = designer(file, view, { [app]: appText, [csFile]: cs });
  await d.send({ type: 'renameResource', key: 'Brand', source: 'App.axaml', to: 'Accent' });
  const a = d.textOf(app);
  assert.strictEqual((a.match(/x:Key="Accent"/g) || []).length, 2, 'both theme variants');
  assert.ok(!/\bBrand\b(?!Soft)/.test(a), a);
  assert.match(a, /Color="\{StaticResource Accent\}"/);
  assert.match(a, /Value="\{DynamicResource Accent\}"/);
  assert.match(d.text(), /\{DynamicResource ResourceKey=Accent\}/);
  assert.match(d.text(), /\{DynamicResource BrandSoft\}/, 'a key that only starts the same is left alone');
  assert.match(d.textOf(csFile), /FindResource\("Accent"\)/);
  assert.strictEqual(d.textOf(other), undefined, 'the view with its own Brand is not touched');
  assert.ok(d.toasts.some((t) => t.startsWith('Renamed Brand to Accent and 4 uses in 3 files.') && t.includes('Other.axaml keep their own Brand')), d.toasts.join(' | '));
});

test('renaming a view\'s own resource stays in that view', async () => {
  const { dir, file } = project();
  const view = '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.MainWindow"><Window.Resources><Thickness x:Key="Gap">8</Thickness></Window.Resources><Border Margin="{StaticResource Gap}"/></Window>';
  fs.writeFileSync(file, view);
  const other = path.join(dir, 'Other.axaml');
  fs.writeFileSync(other, '<UserControl xmlns="https://github.com/avaloniaui"><Border Margin="{StaticResource Gap}"/></UserControl>');
  const d = designer(file, view);
  await d.send({ type: 'renameResource', key: 'Gap', source: 'MainWindow.axaml', to: 'PageGap' });
  assert.match(d.text(), /x:Key="PageGap"/);
  assert.match(d.text(), /\{StaticResource PageGap\}/);
  assert.strictEqual(d.textOf(other), undefined, 'another view is not touched');
});

test('renaming asks for the key when none is given, and refuses a taken, bad or Fluent one', async () => {
  const { dir, file } = project();
  const app = path.join(dir, 'App.axaml');
  const appText = '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"><Application.Resources><Color x:Key="One">Red</Color><Color x:Key="Two">Blue</Color></Application.Resources></Application>';
  fs.writeFileSync(app, appText);
  const d = designer(file, fs.readFileSync(file, 'utf8'), { [app]: appText });
  const out = await d.send({ type: 'renameResource', key: 'One', source: 'App.axaml' }, false);
  const q = out.find((e) => e.kind === 'prompt');
  assert.ok(q && q.value === 'One' && q.field === 'to' && q.taken.includes('Two') && !q.taken.includes('One'), JSON.stringify(q));
  assert.strictEqual(d.textOf(app), appText, 'nothing renamed before the answer');
  await d.send({ type: 'renameResource', key: 'One', source: 'App.axaml', to: 'Two' });
  await d.send({ type: 'renameResource', key: 'One', source: 'App.axaml', to: '2bad' });
  await d.send({ type: 'renameResource', key: 'SystemAccentColor', source: 'Fluent theme', to: 'Mine' });
  assert.strictEqual(d.textOf(app), appText);
  assert.deepStrictEqual(d.toasts.slice(-3).map((t) => t.split(' ').slice(0, 3).join(' ')), ['Two is already', '"2bad" is not', 'Only your own']);
  // the prompt's answer goes through
  await d.send({ type: 'renameResource', key: 'One', source: 'App.axaml' }, 'First');
  assert.match(d.textOf(app), /x:Key="First"/);
});

// ---------------------------------------------------------------- renaming a style class
const { renameClassInSelector } = require('../out/Features/ClassStudio/Backend/renameClass');

test('a class is renamed in the selectors that put it on its type, states and template parts included', () => {
  const r = (sel) => renameClassInSelector(sel, 'Button', 'primary', 'accent').text;
  assert.strictEqual(r('Button.primary'), 'Button.accent');
  assert.strictEqual(r('Button.primary:pointerover /template/ ContentPresenter#PART_ContentPresenter'), 'Button.accent:pointerover /template/ ContentPresenter#PART_ContentPresenter');
  assert.strictEqual(r('Button.big.primary:pressed'), 'Button.big.accent:pressed');
  assert.strictEqual(r('StackPanel > Button.primary, TextBlock.primary'), 'StackPanel > Button.accent, TextBlock.primary', 'another type keeps its own');
  assert.strictEqual(r('Button.primary-alt'), 'Button.primary-alt', 'a longer class is another class');
  assert.strictEqual(r('local|SearchBar Button.primary'), 'local|SearchBar Button.accent');
  assert.strictEqual(renameClassInSelector('.primary:pointerover', '', 'primary', 'accent').text, '.accent:pointerover', 'a bare class');
  assert.strictEqual(renameClassInSelector('Button.primary', '', 'primary', 'accent').text, 'Button.primary', 'a bare rename leaves typed rules');
});

function classProject() {
  const { dir, file, csFile } = project();
  const app = path.join(dir, 'App.axaml');
  const appText = '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.App">\n  <Application.Styles>\n    <Style Selector="Button.primary"><Setter Property="Background" Value="#6C8CFF" /></Style>\n    <Style Selector="Button.primary:pointerover /template/ ContentPresenter"><Setter Property="Background" Value="#5A7BEE" /></Style>\n    <Style Selector="Button.ghost"><Setter Property="Background" Value="Transparent" /></Style>\n  </Application.Styles>\n</Application>\n';
  fs.writeFileSync(app, appText);
  return { dir, file, csFile, app, appText };
}

test('renaming a class renames its rules, the controls of its type that have it, and C# that names it', async () => {
  const { dir, file, csFile, app, appText } = classProject();
  const view = '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow"><StackPanel><Button Classes="primary big"/><Button Classes.primary="{Binding IsMain}"/><Button Classes="primary-alt"/></StackPanel></Window>';
  const other = path.join(dir, 'Other.axaml');
  const otherText = '<UserControl xmlns="https://github.com/avaloniaui"><Button Classes="ghost primary"/></UserControl>';
  fs.writeFileSync(other, otherText);
  const cs = fs.readFileSync(csFile, 'utf8').replace('InitializeComponent();', 'InitializeComponent();\n        save.Classes.Set("primary", true);');
  const d = designer(file, view, { [app]: appText, [csFile]: cs, [other]: otherText });
  await d.send({ type: 'renameClass', control: 'Button', cls: 'primary', to: 'accent' });
  assert.match(d.textOf(app), /Selector="Button\.accent"/);
  assert.match(d.textOf(app), /Selector="Button\.accent:pointerover \/template\/ ContentPresenter"/);
  assert.match(d.textOf(app), /Selector="Button\.ghost"/);
  assert.match(d.text(), /<Button Classes="accent big"\/>/);
  assert.match(d.text(), /<Button Classes\.accent="\{Binding IsMain\}"\/>/);
  assert.match(d.text(), /<Button Classes="primary-alt"\/>/);
  assert.match(d.textOf(other), /Classes="ghost accent"/);
  assert.match(d.textOf(csFile), /Classes\.Set\("accent", true\)/);
  assert.ok(d.toasts.includes('Renamed Button.primary to Button.accent: 2 rules, 3 controls, 1 in code in 4 files.'), d.toasts.join(' | '));
});

test('a class other types also use keeps it on them and in C#', async () => {
  const { file, csFile, app, appText } = classProject();
  const view = '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow"><StackPanel><Button Classes="primary"/><TextBlock Classes="primary"/></StackPanel></Window>';
  const cs = fs.readFileSync(csFile, 'utf8').replace('InitializeComponent();', 'InitializeComponent();\n        Classes.Add("primary");');
  const d = designer(file, view, { [app]: appText, [csFile]: cs });
  await d.send({ type: 'renameClass', control: 'Button', cls: 'primary', to: 'accent' });
  assert.match(d.text(), /<Button Classes="accent"\/><TextBlock Classes="primary"\/>/);
  assert.match(d.textOf(csFile), /Classes\.Add\("primary"\)/);
  assert.ok(d.toasts.at(-1).endsWith('Other controls also use primary, so they and C# keep it.'), d.toasts.at(-1));
});

test('a component\'s own class is renamed inside the component only', async () => {
  const { dir, app, appText } = classProject();
  const file = path.join(dir, 'SearchBar.axaml');
  const text = '<UserControl xmlns="https://github.com/avaloniaui" x:Class="Demo.SearchBar"><UserControl.Styles><Style Selector="TextBox.input"><Setter Property="Background" Value="Red"/></Style></UserControl.Styles><TextBox Classes="input"/></UserControl>';
  fs.writeFileSync(file, text);
  const other = path.join(dir, 'Other.axaml');
  fs.writeFileSync(other, '<UserControl xmlns="https://github.com/avaloniaui"><TextBox Classes="input"/></UserControl>');
  const d = designer(file, text, { [app]: appText });
  await d.send({ type: 'renameClass', control: 'TextBox', cls: 'input', to: 'field' });
  assert.match(d.text(), /Selector="TextBox\.field"[\s\S]*<TextBox Classes="field"\/>/);
  assert.strictEqual(d.textOf(other), undefined, 'another view is not touched');
});

test('renaming a class asks for the name when none is given, and refuses a taken or bad one', async () => {
  const { file, app, appText } = classProject();
  const d = designer(file, fs.readFileSync(file, 'utf8'), { [app]: appText });
  const out = await d.send({ type: 'renameClass', control: 'Button', cls: 'primary' }, false);
  const q = out.find((e) => e.kind === 'prompt');
  assert.ok(q && q.value === 'primary' && q.field === 'to' && q.taken.includes('ghost') && !q.taken.includes('primary'), JSON.stringify(q));
  await d.send({ type: 'renameClass', control: 'Button', cls: 'primary', to: 'ghost' });
  await d.send({ type: 'renameClass', control: 'Button', cls: 'primary', to: 'two words' });
  await d.send({ type: 'renameClass', control: 'Button', cls: 'missing', to: 'x' });
  assert.strictEqual(d.textOf(app), appText);
  assert.deepStrictEqual(d.toasts.slice(-3), ['Button.ghost already exists. Pick another name.', '"two words" is not a class name. Use letters, digits, hyphens and underscores, such as primary.', 'No rules of Button.missing were found.']);
  await d.send({ type: 'renameClass', control: 'Button', cls: 'primary' }, 'main');
  assert.match(d.textOf(app), /Selector="Button\.main"/);
});

// ---------------------------------------------------------------- Grid columns and rows with limits
test('a column with a MaxWidth turns ColumnDefinitions into definition elements, and back to short without limits', async () => {
  const { file } = project();
  const view = '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow">\n    <Grid ColumnDefinitions="*,Auto" RowDefinitions="Auto,*">\n        <TextBlock Text="a" />\n    </Grid>\n</Window>';
  const d = designer(file, view);
  await d.send({ type: 'setGridTracks', path: '0', prop: 'ColumnDefinitions', tracks: [{ size: '*', max: '480' }, { size: 'auto', min: '120' }] });
  const t = d.text();
  assert.ok(!/ColumnDefinitions="/.test(t), t);
  assert.match(t, /<Grid RowDefinitions="Auto,\*">\s*<Grid\.ColumnDefinitions>\s*<ColumnDefinition Width="\*" MaxWidth="480" \/>\s*<ColumnDefinition Width="Auto" MinWidth="120" \/>\s*<\/Grid\.ColumnDefinitions>\s*<TextBlock/);
  const docMsg = await d.snap('doc');
  const grid = (docMsg.tree || docMsg).children[0];
  assert.deepStrictEqual(grid.tracks.ColumnDefinitions, [{ size: '*', max: '480' }, { size: 'Auto', min: '120' }]);
  assert.deepStrictEqual(grid.tracks.RowDefinitions, [{ size: 'Auto' }, { size: '*' }]);
  // no limits left: the short form again
  await d.send({ type: 'setGridTracks', path: '0', prop: 'ColumnDefinitions', tracks: [{ size: '*' }, { size: '2*' }, { size: '100' }] });
  assert.match(d.text(), /<Grid RowDefinitions="Auto,\*" ColumnDefinitions="\*,2\*,100">/);
  assert.ok(!/Grid\.ColumnDefinitions/.test(d.text()));
});

test('rows take MinHeight and MaxHeight, other attributes of a definition are kept, and bad tracks are refused', async () => {
  const { file } = project();
  const view = '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow"><Grid><Grid.RowDefinitions><RowDefinition Height="Auto" SharedSizeGroup="Head" /><RowDefinition /></Grid.RowDefinitions></Grid></Window>';
  const d = designer(file, view);
  await d.send({ type: 'setGridTracks', path: '0', prop: 'RowDefinitions', tracks: [{ size: 'Auto' }, { size: '*', min: '40', max: '300' }] });
  assert.match(d.text(), /<RowDefinition Height="Auto" SharedSizeGroup="Head" \/>/);
  assert.match(d.text(), /<RowDefinition Height="\*" MinHeight="40" MaxHeight="300" \/>/);
  const before = d.text();
  for (const tracks of [[{ size: 'wide' }], [{ size: '*', min: '500', max: '100' }], [{ size: '*', max: '-4' }]]) await d.send({ type: 'setGridTracks', path: '0', prop: 'RowDefinitions', tracks });
  assert.strictEqual(d.text(), before);
  assert.deepStrictEqual(d.toasts.slice(-3), ['The size of row 1 must be Auto, *, 2* or a number such as 120.', 'MinHeight of row 1 is larger than its MaxHeight.', 'MaxHeight of row 1 must be a number of 0 or more.']);
});

// ---------------------------------------------------------------- go to code
test('Go to code opens the AXAML with the cursor on the element tag', async () => {
  const { file } = project();
  const view = '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow">\r\n    <StackPanel>\r\n        <TextBlock Text="a" />\r\n        <Button Content="Save" />\r\n    </StackPanel>\r\n</Window>';
  const d = designer(file, view);
  const out = await d.send({ type: 'goToCode', path: '0.1' });
  const open = out.find((e) => e.kind === 'openText');
  assert.deepStrictEqual({ file: open.file, line: open.line, column: open.column }, { file, line: 3, column: 9 });
  const top = (await d.send({ type: 'goToCode', path: '' })).find((e) => e.kind === 'openText');
  assert.deepStrictEqual([top.line, top.column], [0, 1]);
  const gone = await d.send({ type: 'goToCode', path: '0.9' });
  assert.ok(!gone.some((e) => e.kind === 'openText'));
  assert.strictEqual(d.toasts.at(-1), 'That control is no longer in the file.');
});

/** The main window with a StackPanel holding a TextBlock, whose data is the window (code-behind). */
function contextWindow(inner = '<StackPanel>\n        <TextBlock />\n    </StackPanel>') {
  const p = project();
  const text = p.axaml.replace('<ListBox x:Name="list" />', '<ListBox x:Name="list" />\n    ' + inner);
  return mainWindow(p, text);
}

test('setDataContext binds an inner element to a class property and writes its x:DataType and xmlns', async () => {
  const { d } = contextWindow();
  assert.ok(await d.wrote({ type: 'setDataContext', path: '1', member: 'Selected' }));
  assert.match(d.text(), /xmlns:local="using:Demo\.Models"/);
  assert.match(d.text(), /<StackPanel x:DataType="local:Person" DataContext="\{Binding Selected\}">/);
  assert.deepStrictEqual(parseAxaml(d.text()).errors, [], d.text());
  const { info } = await d.snap('bindables');
  assert.strictEqual(info.className, 'MainWindow');
  const sc = info.scopes['1'];
  assert.strictEqual(sc.className, 'Person');
  assert.strictEqual(sc.source, 'x:DataType');
  assert.strictEqual(sc.context, 'Selected');
  assert.deepStrictEqual(sc.members.map((m) => m.name), ['Age', 'Name']);
  // cleared: both attributes go
  assert.ok(await d.wrote({ type: 'setDataContext', path: '1' }));
  assert.doesNotMatch(d.text(), /DataContext=|x:DataType="local:Person"/);
  assert.strictEqual((await d.snap('bindables')).info.scopes, undefined);
});

test('a DataContext binding alone gives the inner element the class of the member, as compiled bindings do', async () => {
  const { d } = contextWindow('<StackPanel DataContext="{Binding Selected}">\n        <Border><TextBlock /></Border>\n    </StackPanel>');
  const { info } = await d.snap('bindables');
  assert.deepStrictEqual(Object.keys(info.scopes), ['1']);
  assert.strictEqual(info.scopes['1'].className, 'Person');
  assert.strictEqual(info.scopes['1'].source, 'DataContext');
  assert.strictEqual(info.scopes['1'].dataType, undefined);
  // Add x:DataType writes the type next to the binding it already has
  assert.ok(await d.wrote({ type: 'setDataContext', path: '1', member: 'Selected' }));
  assert.match(d.text(), /<StackPanel DataContext="\{Binding Selected\}" x:DataType="local:Person">/);
});

test('setDataContext refuses a member that is not a class, or one the data around the element lacks', async () => {
  const { d } = contextWindow();
  assert.strictEqual(await d.wrote({ type: 'setDataContext', path: '1', member: 'Count' }), false);
  assert.ok(d.toasts.some((t) => t.includes('Count is int, not a class')), d.toasts.join('|'));
  assert.strictEqual(await d.wrote({ type: 'setDataContext', path: '1', member: 'Nope' }), false);
  assert.ok(d.toasts.some((t) => t.includes('Nope is not a property')));
  // inside a Person scope the window's members are not around any more
  await d.send({ type: 'setDataContext', path: '1', member: 'Selected' });
  assert.strictEqual(await d.wrote({ type: 'setDataContext', path: '1.0', member: 'Selected' }), false);
});

test('the bindables refresh key changes when an inner element gets a DataContext', async () => {
  const { d } = contextWindow();
  const backend = new TsBackend();
  backend.syncDocument(d.session.file, d.text());
  const before = await backend.dataTypeKey(d.session);
  await d.send({ type: 'setDataContext', path: '1', member: 'Selected' });
  backend.syncDocument(d.session.file, d.text());
  assert.notStrictEqual(await backend.dataTypeKey(d.session), before);
});
