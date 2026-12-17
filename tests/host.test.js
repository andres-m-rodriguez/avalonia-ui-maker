// Exercises the host side of the designer (DesignerProvider) against a fake `vscode` module and real files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

class Range { constructor(a, b) { this.a = a; this.b = b; } }
const fake = {
  Range,
  Position: class { constructor(l, c) { this.line = l; this.character = c; } },
  Uri: { file: (p) => ({ fsPath: p, toString: () => 'file:///' + p, get __doc() { return fake.workspace.textDocuments.find((d) => d.fileName.toLowerCase() === p.toLowerCase()); } }), joinPath: (u, ...s) => ({ fsPath: path.join(u.fsPath, ...s) }) },
  WorkspaceEdit: class { constructor() { this.edits = []; } replace(uri, range, text) { this.edits.push({ uri, range, text }); } entries() { return this.edits.map((e) => [e.uri, [e]]); } },
  workspace: { textDocuments: [], getConfiguration: () => ({ get: (_k, d) => d }), applyEdit: async (we) => { for (const e of we.edits) e.uri.__doc.apply(e.range.a, e.range.b, e.text); return true; }, onDidChangeTextDocument() { return { dispose() {} }; }, onDidSaveTextDocument() { return { dispose() {} }; }, openTextDocument: async (u) => u.__doc },
  window: { showInformationMessage() {}, showTextDocument: async () => ({}), createWebviewPanel() {} },
  ViewColumn: { Beside: 2 },
  TabInputCustom: class { constructor(uri, viewType) { this.uri = uri; this.viewType = viewType; } },
  TextEditorRevealType: { InCenter: 2 },
  Selection: class {},
  commands: { registerCommand() { return { dispose() {} }; } },
  env: { clipboard: { readText: async () => '', writeText: async () => {} } },
  EventEmitter: class { constructor() { this.event = () => ({ dispose() {} }); } fire() {} dispose() {} },
};
const origLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? fake : origLoad.call(this, req, ...rest); };
const { DesignerProvider } = require('../out/designerProvider');
const dotnet = require('../out/dotnetTools');
Module._load = origLoad;

/** A TextDocument stand-in that edits in place, like WorkspaceEdit would. */
function makeDoc(file, text) {
  const d = {
    text,
    fileName: file,
    uri: { fsPath: file, toString: () => 'file:///' + file },
    getText() { return this.text; },
    positionAt(o) { const before = this.text.slice(0, o).split('\n'); return { line: before.length - 1, character: before[before.length - 1].length }; },
    apply(a, b, t) { this.text = t === undefined ? this.text : this.text.slice(0, a) + t + this.text.slice(b); },
  };
  // WorkspaceEdit.replace receives Range(position, position); translate back to offsets
  d.uri.__doc = d;
  return d;
}
// offsets: our fake Range stores Positions, so convert them in applyEdit
fake.workspace.applyEdit = async (we) => {
  const byDoc = new Map();
  for (const e of we.edits) { const d = e.uri.__doc; (byDoc.get(d) || byDoc.set(d, []).get(d)).push(e); }
  for (const [d, edits] of byDoc) {
    const off = (p) => { const lines = d.text.split('\n'); let o = 0; for (let i = 0; i < p.line; i++) o += lines[i].length + 1; return o + p.character; };
    edits.map((e) => ({ s: off(e.range.a), e: off(e.range.b), t: e.text })).sort((x, y) => y.s - x.s).forEach((x) => { d.text = d.text.slice(0, x.s) + x.t + d.text.slice(x.e); });
  }
  return true;
};

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avmk-host-'));
  fs.writeFileSync(path.join(dir, 'Demo.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><Nullable>enable</Nullable><AvaloniaUseCompiledBindingsByDefault>true</AvaloniaUseCompiledBindingsByDefault></PropertyGroup><ItemGroup><PackageReference Include="Avalonia" Version="11.3.12" /></ItemGroup></Project>');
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
  fs.writeFileSync(path.join(dir, 'MainWindow.axaml.cs'), cs);
  const axaml = `<Window xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        x:Class="Demo.MainWindow">
    <ListBox x:Name="list" />
</Window>
`;
  const file = path.join(dir, 'MainWindow.axaml');
  fs.writeFileSync(file, axaml);
  return { dir, file, axaml, cs };
}

function provider() {
  const p = Object.create(DesignerProvider.prototype);
  p.panels = new Map();
  p.mainPanels = new Map();
  p.templatePanels = new Map();
  p.pageKinds = new Map();
  p.toasts = [];
  p.toast = function (_d, m) { this.toasts.push(m); };
  return p;
}

test('bindables reports every public member with its kind and the item types of collections', () => {
  const { file, axaml } = project();
  const doc = makeDoc(file, axaml);
  const info = provider().bindables(doc);
  assert.strictEqual(info.className, 'MainWindow');
  assert.strictEqual(info.source, 'code-behind');
  assert.deepStrictEqual(info.members.map((m) => `${m.name}:${m.kind}`).sort(), ['Count:number', 'People:collection', 'Selected:other', 'Title2:string']);
  assert.deepStrictEqual(info.props, ['Title2']);
  assert.deepStrictEqual(info.types.Person.members.map((m) => m.name), ['Age', 'Name']);
  assert.strictEqual(info.types.Person.ns, 'Demo.Models');
});

test('createItemTemplate adds a DataTemplate typed to the item class and imports its namespace', async () => {
  const { file, axaml } = project();
  const doc = makeDoc(file, axaml);
  const p = provider();
  await p.createItemTemplate(doc, '0', 'Person', 'Name');
  assert.match(doc.text, /xmlns:local="using:Demo\.Models"/);
  assert.match(doc.text, /<ListBox\.ItemTemplate>/);
  assert.match(doc.text, /<DataTemplate x:DataType="local:Person">/);
  assert.match(doc.text, /<TextBlock Text="\{Binding Name\}" \/>/);
  const { parseAxaml } = require('../out/axaml/parser');
  assert.deepStrictEqual(parseAxaml(doc.text).errors, [], doc.text);
  // second call refuses
  await p.createItemTemplate(doc, '0', 'Person', 'Name');
  assert.ok(p.toasts.some((t) => t.includes('already has an ItemTemplate')));
  assert.strictEqual((doc.text.match(/ItemTemplate>/g) || []).length, 2);
});

test('createItemTemplate for a list of strings binds the item itself', async () => {
  const { file, axaml } = project();
  const doc = makeDoc(file, axaml);
  await provider().createItemTemplate(doc, '0', 'string');
  assert.match(doc.text, /<DataTemplate x:DataType="x:String">/);
  assert.match(doc.text, /\{Binding \.\}/);
});

test('makeBindingWork for a collection only sets DataContext and x:DataType; it does not rewrite the property', async () => {
  const { dir, file, axaml, cs } = project();
  const doc = makeDoc(file, axaml);
  const csFile = path.join(dir, 'MainWindow.axaml.cs');
  const csDoc = makeDoc(csFile, cs);
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  p.codeBehindUri = () => ({ fsPath: csFile, __doc: csDoc });
  fake.workspace.openTextDocument = async (u) => (u.__doc ? u.__doc : csDoc);
  await p.makeBindingWork(doc, 'People');
  assert.match(csDoc.text, /DataContext = this;/);
  assert.ok(csDoc.text.includes('public ObservableCollection<Person> People { get; } = new();'), 'collection untouched');
  assert.ok(!/INotifyPropertyChanged/.test(csDoc.text), 'no notification plumbing for a collection');
  assert.match(doc.text, /x:DataType="local:MainWindow"/);
  assert.match(doc.text, /xmlns:local="using:Demo"/);
  // a plain int property is made reactive
  await p.makeBindingWork(doc, 'Count');
  assert.match(csDoc.text, /NotifyPropertyChanged\(nameof\(Count\)\)/);
  assert.match(csDoc.text, /private int _count/);
  fake.workspace.textDocuments = [];
});

// Optional: with AVMK_EMIT_DIR set, writes the files produced by a complete binding session so a real dotnet build can check them.
test('emit a complete binding session for a real build', { skip: !process.env.AVMK_EMIT_DIR }, async () => {
  const out = process.env.AVMK_EMIT_DIR;
  const { dir, file, axaml, cs } = project();
  const doc = makeDoc(file, axaml.replace('<ListBox x:Name="list" />', '<StackPanel>\n        <TextBlock x:Name="title" />\n        <ListBox x:Name="list" />\n    </StackPanel>'));
  const csFile = path.join(dir, 'MainWindow.axaml.cs');
  const csDoc = makeDoc(csFile, cs);
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  p.codeBehindUri = () => ({ fsPath: csFile, __doc: csDoc });
  const { setAttrs } = require('../out/axaml/edit');
  const { parseAxaml, nodeAtPath, pathFromString } = require('../out/axaml/parser');
  const setBinding = async (nodePath, prop, value, bindName) => {
    const root = parseAxaml(doc.text).root;
    const node = nodeAtPath(root, pathFromString(nodePath));
    const edits = setAttrs(doc.text, node, { [prop]: value });
    for (const e of edits.sort((a, b) => b.start - a.start)) doc.text = doc.text.slice(0, e.start) + e.text + doc.text.slice(e.end);
    await p.makeBindingWork(doc, bindName);
  };
  await setBinding('0.0', 'Text', '{Binding Title2}', 'Title2');
  await setBinding('0.1', 'ItemsSource', '{Binding People}', 'People');
  await setBinding('0.1', 'SelectedItem', '{Binding Selected, Mode=TwoWay}', 'Selected');
  await p.createItemTemplate(doc, '0.1', 'Person', 'Name');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'MainWindow.axaml'), doc.text);
  fs.writeFileSync(path.join(out, 'MainWindow.axaml.cs'), csDoc.text);
  fs.writeFileSync(path.join(out, 'Person.cs'), fs.readFileSync(path.join(dir, 'Person.cs'), 'utf8'));
  fake.workspace.textDocuments = [];
});

// ---------------------------------------------------------------- item template editor (host)
function todoProject() {
  const { dir } = project();
  fs.writeFileSync(path.join(dir, 'TodoTask.cs'), 'namespace Demo.Models;\n\npublic record TodoTask(string Title, string? Description, bool IsCompleted);\n');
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
  fs.writeFileSync(path.join(dir, 'MainWindow.axaml.cs'), cs);
  const axaml = `<Window xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        x:Class="Demo.MainWindow">
    <ListBox ItemsSource="{Binding Tasks}" />
</Window>
`;
  const file = path.join(dir, 'MainWindow.axaml');
  fs.writeFileSync(file, axaml);
  return { dir, file, axaml };
}

test('item template editor: context is the DataTemplate x:DataType, with nullability and writability', async () => {
  const { file, axaml } = todoProject();
  const doc = makeDoc(file, axaml);
  const p = provider();
  await p.createItemTemplate(doc, '0', 'TodoTask', undefined);
  const tpl = { listPath: '0' };
  const root = require('../out/axaml/parser').parseAxaml(doc.text).root;
  const dt = p.findTemplateNode(root, '0');
  assert.ok(dt, doc.text);
  assert.strictEqual(dt.name, 'DataTemplate');
  const info = p.bindablesForTemplate(doc, tpl);
  assert.strictEqual(info.className, 'TodoTask');
  assert.strictEqual(info.source, 'DataTemplate x:DataType');
  const by = Object.fromEntries(info.members.map((m) => [m.name, m]));
  assert.deepStrictEqual([by.Title.kind, by.Title.nullable, by.Description.nullable, by.IsCompleted.kind, by.IsCompleted.canWrite], ['string', false, true, 'bool', false]);
  // the doc message for the template panel is rooted at the DataTemplate and keeps absolute paths
  const msg = p.docMessage(doc, undefined, tpl);
  assert.strictEqual(msg.kind, 'DataTemplate');
  assert.strictEqual(msg.tree.local, 'DataTemplate');
  assert.strictEqual(msg.tree.path, '0.0.0');
  assert.strictEqual(msg.tree.children[0].local, 'StackPanel');
  assert.strictEqual(msg.tree.children[0].path, '0.0.0.0');
  assert.deepStrictEqual(msg.template, { listLocal: 'ListBox', itemType: 'TodoTask', stale: null });
});

test('item template editor: edits made through the template paths land inside the DataTemplate', async () => {
  const { file, axaml } = todoProject();
  const doc = makeDoc(file, axaml);
  const p = provider();
  await p.createItemTemplate(doc, '0', 'TodoTask', undefined);
  const before = doc.text;
  // insert a CheckBox bound to IsCompleted into the template's StackPanel (path 0.0.0.0), like the designer does
  await p.applyOps(doc, { type: 'ops', ops: [{ type: 'insert', parent: '0.0.0.0', tag: 'CheckBox', attrs: { IsChecked: '{Binding IsCompleted, Mode=OneWay}', Content: null } }] });
  assert.notStrictEqual(doc.text, before);
  assert.match(doc.text, /<TextBlock Text="\{Binding Title\}" \/>/, 'the default template prefers a name like field');
  assert.match(doc.text, /<CheckBox IsChecked="\{Binding IsCompleted, Mode=OneWay\}" \/>/);
  const { parseAxaml, nodeAtPath, pathFromString } = require('../out/axaml/parser');
  const parsed = parseAxaml(doc.text);
  assert.deepStrictEqual(parsed.errors, [], doc.text);
  const sp = nodeAtPath(parsed.root, pathFromString('0.0.0.0'));
  assert.ok(sp.children.some((c) => c.name === 'CheckBox'));
  // x:DataType is untouched and the view class is not turned into the binding source
  assert.match(doc.text, /<DataTemplate x:DataType="local:TodoTask">/);
});

test('makeBindingWork inside a template never edits the view or the item record', async () => {
  const { dir, file, axaml } = todoProject();
  const doc = makeDoc(file, axaml);
  const p = provider();
  await p.createItemTemplate(doc, '0', 'TodoTask', undefined);
  const csBefore = fs.readFileSync(path.join(dir, 'MainWindow.axaml.cs'), 'utf8');
  const recBefore = fs.readFileSync(path.join(dir, 'TodoTask.cs'), 'utf8');
  const textBefore = doc.text;
  await p.makeBindingWork(doc, 'Title', { listPath: '0' });
  assert.strictEqual(fs.readFileSync(path.join(dir, 'MainWindow.axaml.cs'), 'utf8'), csBefore);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'TodoTask.cs'), 'utf8'), recBefore);
  assert.strictEqual(doc.text, textBefore, 'the window keeps its own DataContext and x:DataType');
});

test('a template typed for the old item type is reported stale and retype moves it to the new type', async () => {
  const { dir, file } = todoProject();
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
  fs.writeFileSync(file, old);
  const doc = makeDoc(file, old);
  const p = provider();
  const { parseAxaml } = require('../out/axaml/parser');
  const stale = p.staleTemplate(doc, parseAxaml(doc.text).root, '0');
  assert.deepStrictEqual(stale, { expected: 'TodoTask', current: 'String' });
  assert.deepStrictEqual(p.docMessage(doc, undefined, { listPath: '0' }).template.stale, stale);
  await p.retypeTemplate(doc, '0');
  assert.match(doc.text, /xmlns:local="using:Demo\.Models"/);
  assert.match(doc.text, /<DataTemplate x:DataType="local:TodoTask">/);
  assert.match(doc.text, /<TextBlock Text="\{Binding Title, StringFormat=Task: \{0\}\}" \/>/, doc.text);
  assert.match(doc.text, /Text="Static"/);
  assert.deepStrictEqual(parseAxaml(doc.text).errors, [], doc.text);
  assert.strictEqual(p.staleTemplate(doc, parseAxaml(doc.text).root, '0'), null);
  assert.strictEqual(p.docMessage(doc, undefined, { listPath: '0' }).template.stale, null);
  assert.ok(p.toasts.some((t) => t.includes('TodoTask')));
  void dir;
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

test('listPages returns the Windows and UserControls of the project, not App or style files', () => {
  const dir = pagesProject();
  const doc = makeDoc(path.join(dir, 'MainWindow.axaml'), fs.readFileSync(path.join(dir, 'MainWindow.axaml'), 'utf8'));
  const pages = provider().listPages(doc);
  assert.deepStrictEqual(pages.map((p) => [p.name, p.kind, p.rel]), [['MainWindow', 'Window', 'MainWindow.axaml'], ['SettingsPage', 'UserControl', path.join('Views', 'SettingsPage.axaml')]]);
});

test('openPage opens in the same group and closes the old tab only when it has no unsaved changes', async () => {
  const dir = pagesProject();
  const mainFile = path.join(dir, 'MainWindow.axaml');
  const from = fake.Uri.file(mainFile);
  const target = fake.Uri.file(path.join(dir, 'Views', 'SettingsPage.axaml'));
  const TabInputCustom = fake.TabInputCustom;
  const closed = [];
  const tab = { input: new TabInputCustom(from, 'avaloniamaker.designer') };
  const other = { input: new TabInputCustom(target, 'avaloniamaker.designer') };
  fake.window.tabGroups = { all: [{ tabs: [other, tab] }], close: async (t) => { closed.push(t); return true; } };
  const calls = [];
  const realExec = fake.commands.executeCommand;
  fake.commands.executeCommand = async (...a) => { calls.push(a); };
  const p = provider();
  p.mainPanels = new Map([[from.toString(), { viewColumn: 2 }]]);
  try {
    fake.workspace.textDocuments = [];
    await p.openPage(target, from);
    assert.deepStrictEqual(calls[0].slice(0, 3), ['vscode.openWith', target, 'avaloniamaker.designer']);
    assert.deepStrictEqual(calls[0][3], { preview: false, viewColumn: 2 });
    assert.deepStrictEqual(closed, [tab], 'the page it came from was closed, the target was not');
    // unsaved edits keep the old tab open
    closed.length = 0;
    fake.workspace.textDocuments = [{ uri: from, isDirty: true, fileName: mainFile }];
    await p.openPage(target, from);
    assert.deepStrictEqual(closed, []);
    // no source page (opened from the sidebar): nothing is closed
    fake.workspace.textDocuments = [];
    await p.openPage(target);
    assert.deepStrictEqual(closed, []);
    // opening the page that is already open does nothing
    calls.length = 0;
    await p.openPage(from, from);
    assert.deepStrictEqual(calls, []);
  } finally {
    fake.commands.executeCommand = realExec;
    delete fake.window.tabGroups;
    fake.workspace.textDocuments = [];
  }
});

test('new pages are created next to the current page with its namespace; a dialog is a sized Window', async () => {
  const dir = pagesProject();
  const from = fake.Uri.file(path.join(dir, 'Views', 'SettingsPage.axaml'));
  const calls = [];
  const realExec = fake.commands.executeCommand;
  fake.commands.executeCommand = async (...a) => { calls.push(a); };
  const csproj = path.join(dir, 'Demo.csproj');
  fake.window.showInputBox = async (o) => (o.validateInput('Taken') ? undefined : o.value);
  fake.window.showWarningMessage = () => {};
  const tools = Object.create(dotnet.DotnetTools.prototype);
  tools.state = { notifyChanged() {}, resolve: () => undefined, allWorkspaceProjects: () => [csproj] };
  try {
    const file = await tools.addView('Dialog', from);
    assert.strictEqual(file, path.join(dir, 'Views', 'NewDialog.axaml'));
    const ax = fs.readFileSync(file, 'utf8');
    assert.match(ax, /^<Window /);
    assert.match(ax, /x:Class="Demo\.Views\.NewDialog"/);
    assert.match(ax, /SizeToContent="WidthAndHeight"/);
    assert.match(ax, /CanResize="False"/);
    const cs = fs.readFileSync(file + '.cs', 'utf8');
    assert.match(cs, /namespace Demo\.Views;/);
    assert.match(cs, /public partial class NewDialog : Window/);
    assert.strictEqual(calls.at(-1)[0], 'avaloniamaker.openPage');
    assert.strictEqual(calls.at(-1)[1].fsPath, file);
    assert.strictEqual(calls.at(-1)[2], from);
    // a UserControl page
    const f2 = await tools.addView('UserControl', from);
    assert.match(fs.readFileSync(f2, 'utf8'), /^<UserControl /);
    assert.match(fs.readFileSync(f2 + '.cs', 'utf8'), /: UserControl/);
    // duplicating replaces the source page as well
    await tools.duplicateView(from.fsPath, from);
    assert.ok(fs.existsSync(path.join(dir, 'Views', 'SettingsPageCopy.axaml')));
    assert.strictEqual(calls.at(-1)[2], from);
  } finally {
    fake.commands.executeCommand = realExec;
  }
});

test('resourcesFor lists the x:Key resources of the project dictionaries, then the Fluent keys', () => {
  const { dir, file, axaml } = project();
  fs.writeFileSync(path.join(dir, 'App.axaml'), `<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.App">
  <Application.Resources>
    <SolidColorBrush x:Key="BrandBrush">#FF3366</SolidColorBrush>
    <Color x:Key="BrandColor">#FF3366</Color>
    <CornerRadius x:Key="CardRadius">8</CornerRadius>
  </Application.Resources>
</Application>`);
  fs.writeFileSync(path.join(dir, 'Theme.axaml'), `<ResourceDictionary xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"><Thickness x:Key="PageGap">12</Thickness></ResourceDictionary>`);
  const doc = makeDoc(file, axaml);
  const items = provider().resourcesFor(doc);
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
test('addProperty writes a bindable INotifyPropertyChanged property into the view code-behind', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const before = fs.readFileSync(cs, 'utf8');
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(cs, before);
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  const ok = await p.addProperty(doc, 'Heading', 'string');
  assert.strictEqual(ok, true, p.toasts.join(' | '));
  const src = csDoc.getText();
  assert.notStrictEqual(src, before);
  // the same generator as binding: a backing field, a notifying setter and the event plumbing
  assert.match(src, /private string _heading = "";/);
  assert.match(src, /public string Heading\s*\{\s*get => _heading;/);
  assert.match(src, /NotifyPropertyChanged\(nameof\(Heading\)\)/);
  assert.match(src, /: Window, INotifyPropertyChanged|INotifyPropertyChanged/);
  // the class still ends properly and the property is listed as bindable
  const info = p.bindables(doc);
  assert.ok(info.members.some((m) => m.name === 'Heading' && m.kind === 'string' && m.canWrite === true), JSON.stringify(info.members));
});

test('addProperty rejects a bad name, a duplicate member and a view without code-behind', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, axaml);
  const before = fs.readFileSync(cs, 'utf8');
  const csDoc = makeDoc(cs, before);
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  assert.strictEqual(await p.addProperty(doc, '2Bad', 'string'), false);
  assert.strictEqual(await p.addProperty(doc, 'Title2', 'string'), false, 'Title2 already exists');
  assert.strictEqual(await p.addProperty(doc, 'Count', 'int'), false, 'Count already exists');
  assert.strictEqual(await p.addProperty(doc, 'Thing', 'Dictionary<string, int>'), false, 'only generic collections are written');
  assert.strictEqual(csDoc.getText(), before, 'nothing is written when it fails');
  assert.ok(p.toasts.some((t) => t.includes('already has a member called Title2')));
  // a view with no x:Class cannot take a property
  const noClass = '<Window xmlns="https://github.com/avaloniaui"><Grid/></Window>';
  const doc2 = makeDoc(file, noClass);
  assert.strictEqual(await p.addProperty(doc2, 'Foo', 'string'), false);
});

test('addProperty for a nullable and a value type leaves no string initializer', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(cs, fs.readFileSync(cs, 'utf8'));
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  assert.strictEqual(await p.addProperty(doc, 'Note', 'string?'), true, p.toasts.join(' | '));
  assert.strictEqual(await p.addProperty(doc, 'Done', 'bool'), true, p.toasts.join(' | '));
  const src = csDoc.getText();
  assert.match(src, /public string\? Note\s*\{\s*get => _note;/);
  assert.match(src, /private bool _done;/);
});

test('addProperty never leaves a stray semicolon after a generated property', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(cs, fs.readFileSync(cs, 'utf8'));
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  for (const [n, t] of [['Heading', 'string'], ['Note', 'string?'], ['Done', 'bool'], ['Count2', 'int']]) assert.strictEqual(await p.addProperty(doc, n, t), true, p.toasts.join(' | '));
  const src = csDoc.getText();
  assert.doesNotMatch(src, /^\s*;\s*$/m);
  assert.doesNotMatch(src, /\}\s*;\s*\n\s*\n\s*public/);
  const { parseAxaml } = require('../out/axaml/parser');
  assert.ok(src.includes('public bool Done'));
});

test('bindables marks the data class as the view\'s own class when x:DataType names it', () => {
  const { file, axaml } = project();
  const p = provider();
  const own = p.bindables(makeDoc(file, axaml.replace('x:Class="Demo.MainWindow">', 'x:Class="Demo.MainWindow" x:DataType="local:MainWindow" xmlns:local="using:Demo">')));
  assert.strictEqual(own.source, 'x:DataType');
  assert.strictEqual(own.ownClass, true);
  const other = p.bindables(makeDoc(file, axaml.replace('x:Class="Demo.MainWindow">', 'x:Class="Demo.MainWindow" x:DataType="local:Person" xmlns:local="using:Demo.Models">')));
  assert.strictEqual(other.className, 'Person');
  assert.strictEqual(other.ownClass, false);
  const plain = p.bindables(makeDoc(file, axaml));
  assert.strictEqual(plain.ownClass, true);
});

test('wireEvent writes a short args type with its using and no fully qualified name', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, '<Window xmlns="https://github.com/avaloniaui" x:Class="Demo.MainWindow"><Grid><Border x:Name="pad" /></Grid></Window>');
  const csDoc = makeDoc(cs, fs.readFileSync(cs, 'utf8'));
  fake.workspace.textDocuments = [csDoc];
  fake.workspace.openTextDocument = async (u) => (u.__doc ? u.__doc : csDoc);
  const shownBefore = fake.window.showTextDocument;
  fake.window.showTextDocument = async () => ({ revealRange() {} });
  try {
    const p = provider();
    await p.wireEvent(doc, '0.0', 'PointerPressed', 'OnDown');
    const src = csDoc.getText();
    assert.match(src, /using Avalonia\.Input;/);
    assert.match(src, /private void OnDown\(object\? sender, PointerPressedEventArgs e\)/);
    assert.ok(!src.includes('Avalonia.Input.PointerPressedEventArgs'), 'no fully qualified args type');
    assert.match(doc.getText(), /PointerPressed="OnDown"/);
    // wiring the same handler again adds nothing
    const once = src;
    await p.wireEvent(doc, '0.0', 'PointerPressed', 'OnDown');
    assert.strictEqual(csDoc.getText(), once);
  } finally {
    fake.window.showTextDocument = shownBefore;
  }
});

test('addProperty initializes a non-nullable reference type so the compiler does not warn', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(cs, fs.readFileSync(cs, 'utf8'));
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  assert.strictEqual(await p.addProperty(doc, 'Chosen', 'TodoTask'), true, p.toasts.join(' | '));
  assert.match(csDoc.getText(), /private TodoTask _chosen = default!;/);
  assert.strictEqual(await p.addProperty(doc, 'Due', 'DateTime'), true, p.toasts.join(' | '));
  assert.match(csDoc.getText(), /private DateTime _due;/);
  assert.strictEqual(await p.addProperty(doc, 'Picked', 'TodoTask?'), true, p.toasts.join(' | '));
  assert.match(csDoc.getText(), /public TodoTask\? Picked/);
});

test('addProperty adds using System for DateTime and leaves other usings alone', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(cs, fs.readFileSync(cs, 'utf8'));
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  assert.strictEqual(await p.addProperty(doc, 'Due', 'DateTime'), true, p.toasts.join(' | '));
  const src = csDoc.getText();
  assert.match(src, /^using System;$/m);
  assert.strictEqual(src.match(/^using System;$/gm).length, 1);
  assert.match(src, /public DateTime Due/);
  assert.strictEqual(await p.addProperty(doc, 'Count3', 'int'), true, p.toasts.join(' | '));
  assert.strictEqual(csDoc.getText().match(/^using System;$/gm).length, 1, 'not added twice');
});

test('designer edits are saved to disk, except in a file with unsaved typing or when autoSave is off', async () => {
  const run = async (opts) => {
    const { dir, file, axaml, cs } = project();
    const doc = makeDoc(file, axaml);
    const csFile = path.join(dir, 'MainWindow.axaml.cs');
    const csDoc = makeDoc(csFile, cs);
    csDoc.isDirty = !!opts.dirtyBefore;
    csDoc.saves = 0;
    csDoc.save = async function () { this.saves++; this.isDirty = false; return true; };
    fake.workspace.textDocuments = [csDoc];
    const p = provider();
    p.codeBehindUri = () => ({ fsPath: csFile, __doc: csDoc });
    fake.workspace.openTextDocument = async (u) => (u.__doc ? u.__doc : csDoc);
    const apply = fake.workspace.applyEdit;
    const cfg = fake.workspace.getConfiguration;
    fake.workspace.applyEdit = async (we) => { const r = await apply(we); for (const e of we.edits) e.uri.__doc.isDirty = true; return r; };
    if (opts.off) fake.workspace.getConfiguration = () => ({ get: (k, d) => (k === 'autoSave' ? false : d) });
    try { await p.makeBindingWork(doc, 'Count'); } finally { fake.workspace.applyEdit = apply; fake.workspace.getConfiguration = cfg; fake.workspace.textDocuments = []; }
    return csDoc;
  };
  assert.strictEqual((await run({})).saves, 1, 'a clean file is saved after the edit');
  assert.strictEqual((await run({ dirtyBefore: true })).saves, 0, 'a file with unsaved typing is left alone');
  assert.strictEqual((await run({ off: true })).saves, 0, 'autoSave off saves nothing');
});

test('binding a control to a property the view registers writes #Root.Name and leaves the code-behind alone', async () => {
  const { dir } = project();
  const file = path.join(dir, 'Searchbar.axaml');
  const csFile = file + '.cs';
  const axaml = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.Searchbar">\n  <TextBox Text="{Binding SearchValue}" />\n</UserControl>\n';
  const cs = 'using Avalonia;\nusing Avalonia.Controls;\n\nnamespace Demo;\n\npublic partial class Searchbar : UserControl\n{\n    public static readonly StyledProperty<string> SearchValueProperty =\n        AvaloniaProperty.Register<Searchbar, string>(nameof(SearchValue), defaultValue: "");\n\n    public string SearchValue\n    {\n        get => GetValue(SearchValueProperty);\n        set => SetValue(SearchValueProperty, value);\n    }\n}\n';
  fs.writeFileSync(file, axaml);
  fs.writeFileSync(csFile, cs);
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(csFile, cs);
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  p.codeBehindUri = () => ({ fsPath: csFile, __doc: csDoc, toString: () => 'file:///' + csFile });
  fake.workspace.openTextDocument = async (u) => (u.__doc ? u.__doc : csDoc);
  assert.strictEqual(await p.bindStyledProperty(doc, 'SearchValue'), true);
  assert.ok(doc.text.includes('x:Name="Root"') && doc.text.includes('Text="{Binding #Root.SearchValue}"'), doc.text);
  assert.strictEqual(csDoc.text, cs, 'a styled property needs no change notification code');
  // a name the view does not register is not handled here
  assert.strictEqual(await p.bindStyledProperty(doc, 'Other'), false);
  fake.workspace.textDocuments = [];
});

test('exposeProperty adds the styled property with the current value and binds the control to it', async () => {
  const { dir } = project();
  const file = path.join(dir, 'Searchbar.axaml');
  const csFile = file + '.cs';
  const axaml = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.Searchbar">\n  <TextBox Text="" PlaceholderText="Search..." />\n</UserControl>\n';
  const cs = 'using Avalonia.Controls;\n\nnamespace Demo;\n\npublic partial class Searchbar : UserControl\n{\n    public Searchbar()\n    {\n        InitializeComponent();\n    }\n}\n';
  fs.writeFileSync(file, axaml);
  fs.writeFileSync(csFile, cs);
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(csFile, cs);
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  p.codeBehindUri = () => ({ fsPath: csFile, __doc: csDoc, toString: () => 'file:///' + csFile });
  fake.workspace.openTextDocument = async (u) => (u.__doc ? u.__doc : csDoc);
  assert.strictEqual(await p.exposeProperty(doc, '0', 'PlaceholderText', 'Placeholder', 'string', true), true);
  assert.ok(doc.text.includes('PlaceholderText="{Binding #Root.Placeholder}"') && doc.text.includes('x:Name="Root"'), doc.text);
  assert.ok(csDoc.text.includes('AvaloniaProperty.Register<Searchbar, string>(nameof(Placeholder), defaultValue: "Search...", defaultBindingMode: BindingMode.TwoWay)'), csDoc.text);
  assert.ok(csDoc.text.includes('public string Placeholder'));
  // already bound: refused, nothing added
  const before = csDoc.text;
  assert.strictEqual(await p.exposeProperty(doc, '0', 'PlaceholderText', 'Other', 'string', true), false);
  assert.strictEqual(csDoc.text, before);
  fake.workspace.textDocuments = [];
});

function appFile(dir) {
  const app = path.join(dir, 'App.axaml');
  fs.writeFileSync(app, '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.App">\n  <Application.Styles>\n    <FluentTheme />\n  </Application.Styles>\n</Application>\n');
  return makeDoc(app, fs.readFileSync(app, 'utf8'));
}

test('Move into class: the values leave the control and go into the class in App.axaml', async () => {
  const { dir, file } = project();
  const appDoc = appFile(dir);
  const doc = makeDoc(file, '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.MainWindow">\n  <Button Content="Add" Classes="primary" Background="#6C8CFF" CornerRadius="10"/>\n</Window>\n');
  fake.workspace.textDocuments = [doc, appDoc];
  const p = provider();
  assert.strictEqual(await p.moveToClass(doc, { path: '0', cls: 'primary', props: ['Background', 'CornerRadius'], source: 'App.axaml' }), true);
  assert.match(doc.text, /<Button Content="Add" Classes="primary"\/>/);
  assert.match(appDoc.text, /Selector="Button.primary"[\s\S]*Background" Value="#6C8CFF"[\s\S]*CornerRadius" Value="10"/);
});

test('Move into class in a component keeps the class in the component, even with no Styles block yet', async () => {
  const { dir } = project();
  const appDoc = appFile(dir);
  const file = path.join(dir, 'SearchBar.axaml');
  const text = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" x:Class="Demo.SearchBar">\n  <StackPanel>\n    <TextBox Classes="input" Background="#FF0000" BorderBrush="#00FF00"/>\n    <Button Content="Go" Background="#123456"/>\n  </StackPanel>\n</UserControl>\n';
  fs.writeFileSync(file, text);
  const doc = makeDoc(file, text);
  fake.workspace.textDocuments = [doc, appDoc];
  const p = provider();
  assert.strictEqual(await p.moveToClass(doc, { path: '0.0', cls: 'input', props: ['Background', 'BorderBrush'], source: 'SearchBar.axaml' }), true);
  assert.ok(!/Selector="TextBox.input"/.test(appDoc.text), 'nothing in App.axaml');
  assert.match(doc.text, /<UserControl.Styles>[\s\S]*Selector="TextBox.input"[\s\S]*Background" Value="#FF0000"[\s\S]*BorderBrush" Value="#00FF00"/);
  assert.match(doc.text, /<TextBox Classes="input"\/>/, 'the values left the TextBox');
  assert.match(doc.text, /<Button Content="Go" Background="#123456"\/>/, 'and nothing else changed');
});

test('createItemTemplate with no item type adds a blank DataTemplate without x:DataType or bindings', async () => {
  const { file, axaml } = project();
  const doc = makeDoc(file, axaml);
  await provider().createItemTemplate(doc, '0', '');
  const t = doc.text;
  assert.match(t, /<ListBox\.ItemTemplate>/);
  assert.match(t, /<DataTemplate>/);
  assert.ok(!/x:DataType|Binding \./.test(t), t);
  assert.match(t, /<TextBlock Text="Item" \/>/);
  assert.deepStrictEqual(require('../out/axaml/parser').parseAxaml(t).errors, [], t);
});

test('addProperty accepts a generic collection: a read-only property that starts empty, with its using', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(cs, fs.readFileSync(cs, 'utf8'));
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  assert.strictEqual(await p.addProperty(doc, 'NavItems', 'ObservableCollection<NavItem>'), true, p.toasts.join(' | '));
  const src = csDoc.getText();
  assert.match(src, /public ObservableCollection<NavItem> NavItems \{ get; \} = new\(\);/);
  assert.match(src, /using System\.Collections\.ObjectModel;/);
  assert.ok(!/_navItems|NotifyPropertyChanged\(nameof\(NavItems\)\)/.test(src), 'no backing field or notification for a collection');
  // other generics and junk are still refused
  assert.strictEqual(await p.addProperty(doc, 'Bad', 'Dictionary<string, int>'), false);
  assert.strictEqual(await p.addProperty(doc, 'Bad2', 'List<>'), false);
});


test('a data class is created in a nested folder, with that folder namespace, and then found and imported', async () => {
  const { dir, file, axaml } = project();
  const cs = path.join(dir, 'MainWindow.axaml.cs');
  const doc = makeDoc(file, axaml);
  const csDoc = makeDoc(cs, fs.readFileSync(cs, 'utf8'));
  fake.workspace.textDocuments = [csDoc];
  const p = provider();
  p.refreshBindables = () => {};
  assert.strictEqual(await p.addModelClass(doc, { name: 'NavItem', folder: 'Models/Navigation', props: [{ name: 'Title', type: 'string' }, { name: 'Icon', type: 'string' }, { name: 'Count', type: 'int' }] }), true, p.toasts.join(' | '));
  const written = fs.readFileSync(path.join(dir, 'Models', 'Navigation', 'NavItem.cs'), 'utf8');
  assert.match(written, /namespace Demo\.Models\.Navigation;/);
  assert.match(written, /public class NavItem/);
  assert.match(written, /public string Title/);
  assert.match(written, /public int Count/);
  assert.strictEqual(await p.addModelClass(doc, { name: 'NavItem', folder: 'Other' }), false, 'a class with that name exists');
  const listed = p.projectClassList(doc).find((c) => c.name === 'NavItem');
  assert.ok(listed && listed.folder === 'Models/Navigation' && listed.ns === 'Demo.Models.Navigation' && listed.props === 3, JSON.stringify(listed));
  assert.strictEqual(await p.addModelClass(doc, { name: 'Dup', folder: '', props: [{ name: 'A', type: 'string' }, { name: 'A', type: 'int' }] }), false, 'a property twice');
  assert.strictEqual(await p.addModelClass(doc, { name: 'class', folder: '' }), false);
  assert.strictEqual(await p.addModelClass(doc, { name: 'Thing', folder: '../out' }), false);
  // a property typed with it: the code-behind gets the using of the folder namespace
  assert.strictEqual(await p.addProperty(doc, 'NavItems', 'ObservableCollection<NavItem>'), true, p.toasts.join(' | '));
  assert.match(csDoc.getText(), /using Demo\.Models\.Navigation;/);
  assert.match(csDoc.getText(), /ObservableCollection<NavItem> NavItems/);
  // an item template for it: found in the folder, x:DataType with the right xmlns
  fake.workspace.textDocuments = [csDoc];
  const ok = await p.createItemTemplate(doc, '0', 'NavItem', 'Title');
  assert.ok(/Demo\.Models\.Navigation/.test(doc.getText()), p.toasts.join(' | ') + doc.getText());
});
