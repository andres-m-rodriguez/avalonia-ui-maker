// Exercises the VS Code shell of the designer (designerProvider.ts, dotnetTools.ts) against a fake `vscode` module and
// real files. What the backend does is in backend.test.js.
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
const { DesignerProvider, applyAndSave } = require('../out/designerProvider');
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
  fs.writeFileSync(path.join(dir, 'Demo.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><Nullable>enable</Nullable></PropertyGroup><ItemGroup><PackageReference Include="Avalonia" Version="12.0.0" /></ItemGroup></Project>');
  return { dir };
}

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
  const p = Object.create(DesignerProvider.prototype);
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
    // no source page: nothing is closed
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
  const realPick = fake.window.showQuickPick;
  let picked = null;
  const offered = [];
  fake.window.showQuickPick = async (items) => { offered.push(items.map((i) => i.label)); return picked ? items.find((i) => i.label === picked) : items[0]; };
  const tools = Object.create(dotnet.DotnetTools.prototype);
  tools.state = { notifyChanged() {}, resolve: () => undefined, allWorkspaceProjects: () => [csproj] };
  try {
    const file = await tools.addView('Dialog', from);
    assert.strictEqual(offered[0][0], 'Views', 'the open page folder is offered first');
    assert.ok(offered[0].includes('(project folder)') && offered[0].includes('New folder...'));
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
    // another folder: it is made, and its name gives the namespace
    picked = 'New folder...';
    fake.window.showInputBox = async (o) => (o.prompt && o.prompt.startsWith('Folder') ? 'Pages/Todos' : o.value);
    const f3 = await tools.addView('Page', from);
    assert.strictEqual(f3, path.join(dir, 'Pages', 'Todos', 'NewPage.axaml'));
    assert.match(fs.readFileSync(f3 + '.cs', 'utf8'), /namespace Demo\.Pages\.Todos;/);
    picked = null;
        // duplicating replaces the source page as well
    await tools.duplicateView(from.fsPath, from);
    assert.ok(fs.existsSync(path.join(dir, 'Views', 'SettingsPageCopy.axaml')));
    assert.strictEqual(calls.at(-1)[2], from);
  } finally {
    fake.commands.executeCommand = realExec;
    fake.window.showQuickPick = realPick;
  }
});

test('designer edits are saved to disk, except in a file with unsaved typing or when autoSave is off', async () => {
  const run = async (opts) => {
    const doc = makeDoc(path.join(os.tmpdir(), 'avmk-save.cs'), 'class A {}');
    doc.isDirty = !!opts.dirtyBefore;
    doc.saves = 0;
    doc.save = async function () { this.saves++; this.isDirty = false; return true; };
    fake.workspace.textDocuments = [doc];
    const apply = fake.workspace.applyEdit;
    const cfg = fake.workspace.getConfiguration;
    fake.workspace.applyEdit = async (we) => { const r = await apply(we); for (const e of we.edits) e.uri.__doc.isDirty = true; return r; };
    if (opts.off) fake.workspace.getConfiguration = () => ({ get: (k, d) => (k === 'autoSave' ? false : d) });
    try {
      const we = new fake.WorkspaceEdit();
      we.replace(doc.uri, new fake.Range(doc.positionAt(0), doc.positionAt(5)), 'record');
      assert.strictEqual(await applyAndSave(we), true);
      assert.strictEqual(doc.text, 'record A {}');
    } finally { fake.workspace.applyEdit = apply; fake.workspace.getConfiguration = cfg; fake.workspace.textDocuments = []; }
    return doc;
  };
  assert.strictEqual((await run({})).saves, 1, 'a clean file is saved after the edit');
  assert.strictEqual((await run({ dirtyBefore: true })).saves, 0, 'a file with unsaved typing is left alone');
  assert.strictEqual((await run({ off: true })).saves, 0, 'autoSave off saves nothing');
});

test('the shell knows no Avalonia: every request goes to the backend, and its effects are carried out', async () => {
  const sent = [];
  const backend = {
    syncDocument: (f, t) => sent.push(['sync', path.basename(f), t]),
    handle: async (_s, m) => { sent.push(['handle', m.type]); return [{ kind: 'post', message: { type: 'toast', message: 'hi' } }, { kind: 'clipboard', text: 'copied' }]; },
    snapshot: async () => ({}),
    dataTypeKey: async () => '',
  };
  const p = new DesignerProvider({ extensionUri: { fsPath: os.tmpdir() } }, backend);
  const posted = [];
  const doc = makeDoc(path.join(os.tmpdir(), 'avmk-shell.axaml'), '<Window/>');
  fake.workspace.textDocuments = [doc];
  let clip = '';
  const realWrite = fake.env.clipboard.writeText;
  fake.env.clipboard.writeText = async (t) => { clip = t; };
  try {
    const w = { document: doc, panel: {}, post: (m) => posted.push(m), session: () => ({ file: doc.fileName, config: {} }) };
    await p.run({ type: 'copy', paths: ['0'] }, w);
    assert.deepStrictEqual(sent, [['sync', 'avmk-shell.axaml', '<Window/>'], ['handle', 'copy']]);
    assert.deepStrictEqual(posted, [{ type: 'toast', message: 'hi' }]);
    assert.strictEqual(clip, 'copied');
  } finally {
    fake.env.clipboard.writeText = realWrite;
    fake.workspace.textDocuments = [];
  }
});
