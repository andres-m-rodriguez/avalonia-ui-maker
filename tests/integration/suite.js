const vscode = require('vscode');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WS = process.env.AVMK_WS;
const PROJ = path.join(WS, 'AvaloniaTest');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const VIEW = `<Window xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        x:Class="AvaloniaTest.TestView"
        Title="T" Width="400" Height="300">
    <Grid RowDefinitions="Auto,*">
        <Button x:Name="go" Content="Go" />
        <StackPanel Grid.Row="1">
            <TextBlock x:Name="lbl" Text="hello" />
        </StackPanel>
    </Grid>
</Window>
`;
const VIEW_CS = `using Avalonia.Controls;

namespace AvaloniaTest;

public partial class TestView : Window
{
    public TestView()
    {
        InitializeComponent();
        var s = lbl.Text;
    }
}
`;

exports.run = async function run() {
  const failures = [];
  const t = async (name, fn) => {
    try {
      await fn();
      console.log('ok - ' + name);
    } catch (e) {
      failures.push(name);
      console.log('FAIL - ' + name + '\n   ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n   ') : e));
    }
  };

  fs.writeFileSync(path.join(PROJ, 'TestView.axaml'), VIEW);
  fs.writeFileSync(path.join(PROJ, 'TestView.axaml.cs'), VIEW_CS);
  fs.writeFileSync(path.join(WS, 'Scratch.axaml'), '<Grid xmlns="https://github.com/avaloniaui">\n    <Border Background="#80FF0000" />\n    <Button HorizontalAlignment="" />\n    <Button  />\n</Grid>\n');

  const ext = vscode.extensions.getExtension('local.avalonia-ui-maker');
  let api;
  await t('extension is found and activates', async () => {
    assert.ok(ext, 'extension not found');
    api = await ext.activate();
    assert.ok(api && api.provider && api.tools, 'activate() returns the test API');
  });
  if (!api) throw new Error('cannot continue without activation');

  await t('all commands are registered', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const c of ['newProject', 'openProject', 'openDesigner', 'openCodeBeside', 'build', 'run', 'stop', 'debug', 'release', 'addWindow', 'addUserControl', 'duplicateView', 'refresh', 'setWorkingProject', 'installTemplates']) {
      assert.ok(all.includes('avaloniamaker.' + c), 'missing command avaloniamaker.' + c);
    }
  });

  await t('the working project resolves from the opened file', async () => {
    const doc = await vscode.workspace.openTextDocument(path.join(PROJ, 'TestView.axaml'));
    await vscode.window.showTextDocument(doc);
    const p = api.state.resolve();
    assert.ok(p, 'no working project');
    assert.strictEqual(p.name, 'AvaloniaTest');
    assert.strictEqual(p.isAvalonia, true);
    assert.deepStrictEqual(p.tfms, ['net10.0']);
  });

  const scratch = await vscode.workspace.openTextDocument(path.join(WS, 'Scratch.axaml'));
  await vscode.window.showTextDocument(scratch);

  await t('IntelliSense: attribute names (no duplicates of present attributes)', async () => {
    const at = scratch.positionAt(scratch.getText().indexOf('<Button  />') + '<Button '.length);
    const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', scratch.uri, at);
    const labels = list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
    assert.ok(labels.includes('IsDefault'), 'IsDefault');
    assert.ok(labels.includes('Click'), 'Click');
    assert.ok(labels.includes('Grid.Row'), 'attached Grid.Row from parent Grid');
  });

  await t('IntelliSense: enum values', async () => {
    const at = scratch.positionAt(scratch.getText().indexOf('HorizontalAlignment=""') + 'HorizontalAlignment="'.length);
    const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', scratch.uri, at);
    const labels = list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
    for (const v of ['Left', 'Center', 'Right', 'Stretch']) assert.ok(labels.includes(v), v);
  });

  await t('IntelliSense: elements offered after <', async () => {
    const edit = new vscode.WorkspaceEdit();
    const end = scratch.positionAt(scratch.getText().indexOf('</Grid>'));
    edit.insert(scratch.uri, end, '    <Sl');
    await vscode.workspace.applyEdit(edit);
    const at = scratch.positionAt(scratch.getText().indexOf('<Sl') + 3);
    const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', scratch.uri, at);
    const labels = list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
    assert.ok(labels.includes('Slider'), 'Slider');
  });

  await t('hover documentation for elements and attributes', async () => {
    const posEl = scratch.positionAt(scratch.getText().indexOf('<Border') + 3);
    const h1 = await vscode.commands.executeCommand('vscode.executeHoverProvider', scratch.uri, posEl);
    assert.ok(h1.length && JSON.stringify(h1[0].contents).includes('Draws a border'), 'element hover');
    const posAt = scratch.positionAt(scratch.getText().indexOf('Background=') + 3);
    const h2 = await vscode.commands.executeCommand('vscode.executeHoverProvider', scratch.uri, posAt);
    assert.ok(h2.length && JSON.stringify(h2[0].contents).includes('Background'), 'attribute hover');
  });

  await t('color swatches use Avalonia ARGB order', async () => {
    const cols = await vscode.commands.executeCommand('vscode.executeDocumentColorProvider', scratch.uri);
    assert.strictEqual(cols.length, 1);
    assert.ok(Math.abs(cols[0].color.alpha - 128 / 255) < 0.01);
    assert.strictEqual(Math.round(cols[0].color.red * 255), 255);
    const pres = await vscode.commands.executeCommand('vscode.executeColorPresentationProvider', cols[0].color, { uri: scratch.uri, range: cols[0].range });
    assert.strictEqual(pres[0].label, '#80FF0000');
  });

  const view = await vscode.workspace.openTextDocument(path.join(PROJ, 'TestView.axaml'));
  const cs = await vscode.workspace.openTextDocument(path.join(PROJ, 'TestView.axaml.cs'));

  await t('the custom editor opens a designer tab for an .axaml file', async () => {
    await vscode.commands.executeCommand('vscode.openWith', view.uri, 'avaloniamaker.designer');
    await sleep(1500);
    const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs);
    const custom = tabs.find((x) => x.input && x.input.viewType && x.input.viewType.includes('avaloniamaker.designer'));
    assert.ok(custom, 'no designer tab: ' + tabs.map((x) => x.label).join(','));
  });

  const panel = { webview: { postMessage: async () => true } };
  const text = () => view.getText();

  await t('designer op: insert a control with attributes', async () => {
    const sel = await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'insert', parent: '0.1', tag: 'CheckBox', attrs: { Content: 'Hi' } }] });
    assert.ok(text().includes('<CheckBox Content="Hi" />'), text());
    assert.strictEqual(sel, '0.1.1');
  });

  await t('designer op: move, setProps, duplicate, remove keep the document well formed', async () => {
    await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'setProps', paths: ['0.1.1'], changes: { Margin: '4', Content: null } }] });
    assert.ok(/<CheckBox Margin="4" \/>/.test(text()), text());
    await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'duplicate', paths: ['0.1.0'] }] });
    assert.ok(text().includes('x:Name="lbl1"'), 'unique name for the copy');
    await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'move', path: '0.1.1', parent: '0', index: 0 }] });
    assert.ok(text().indexOf('lbl1') < text().indexOf('<Button'), 'moved before the button');
    await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'remove', paths: ['0.0'] }] });
    assert.ok(!text().includes('lbl1'), 'removed');
    const { parseAxaml } = require(path.join(__dirname, '..', '..', 'out', 'axaml', 'parser'));
    assert.deepStrictEqual(parseAxaml(text()).errors, []);
  });

  await t('Ctrl+Z style undo restores the document', async () => {
    const before = text();
    await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'setProps', paths: [''], changes: { Title: 'Changed' } }] });
    assert.ok(text().includes('Title="Changed"'));
    await vscode.window.showTextDocument(view, { preview: false, viewColumn: vscode.ViewColumn.Beside });
    await vscode.commands.executeCommand('undo');
    assert.strictEqual(text(), before);
  });

  await t('wire an event: attribute set and a compilable stub added to the code-behind', async () => {
    await api.provider.wireEvent(view, '0.0', 'Click');
    assert.ok(/Click="go_Click"/.test(text()), text());
    assert.ok(cs.getText().includes('private void go_Click(object? sender, Avalonia.Interactivity.RoutedEventArgs e)'), cs.getText());
    // wiring again is idempotent
    const csBefore = cs.getText();
    await api.provider.wireEvent(view, '0.0', 'Click');
    assert.strictEqual(cs.getText(), csBefore);
  });

  await t('rename a control: AXAML and code-behind references follow', async () => {
    await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'setProps', paths: ['0.1.0'], changes: { Name: 'status' } }] });
    assert.ok(text().includes('x:Name="status"'), text());
    assert.ok(cs.getText().includes('status.Text') && !cs.getText().includes('lbl.Text'), cs.getText());
  });

  await t('copy and paste through the clipboard create uniquely named controls', async () => {
    await api.provider.copy(view, ['0.0'], false, panel);
    const clip = await vscode.env.clipboard.readText();
    assert.ok(clip.startsWith('<Button'), clip);
    await api.provider.paste(view, '0.1', undefined, panel);
    assert.ok(/x:Name="go1"/.test(text()), text());
    await api.provider.copy(view, ['0.1.1'], true, panel); // cut
    assert.ok(!/x:Name="go1"/.test(text()), 'cut removed it');
  });

  await t('binding a property makes it reactive and sets DataContext', async () => {
    await api.provider.applyOps(view, { type: 'ops', ops: [{ type: 'setProps', paths: ['0.1.0'], changes: { Text: '{Binding Caption}' } }] });
    const before = cs.getText();
    fs.writeFileSync(path.join(PROJ, 'TestView.axaml.cs'), before.replace('var s = lbl.Text;', 'var s = 1;').replace('InitializeComponent();', 'InitializeComponent();').replace('public partial class TestView : Window\n{', 'public partial class TestView : Window\n{\n    public string Caption { get; set; } = "x";'));
    await sleep(500);
    await api.provider.makeBindingWork(view, 'Caption');
    const after = cs.getText();
    assert.ok(after.includes('DataContext = this;'), after);
    assert.ok(after.includes('NotifyPropertyChanged(nameof(Caption))'), after);
    assert.ok(/x:DataType="local:TestView"/.test(text()), text());
  });

  await t('templates produce parseable AXAML and C#', async () => {
    const { parseAxaml } = require(path.join(__dirname, '..', '..', 'out', 'axaml', 'parser'));
    for (const kind of ['Window', 'UserControl']) {
      const x = api.templates.axamlTemplate(kind, 'My.App', 'Foo');
      const r = parseAxaml(x);
      assert.deepStrictEqual(r.errors, []);
      assert.strictEqual(r.root.name, kind);
      assert.ok(x.includes('x:Class="My.App.Foo"'));
      assert.ok(api.templates.csTemplate(kind, 'My.App', 'Foo').includes(`public partial class Foo : ${kind}`));
    }
  });

  await vscode.workspace.saveAll(false);

  await t('Build command compiles the project, including generated handler stubs', async function () {
    const ok = await vscode.commands.executeCommand('avaloniamaker.build');
    assert.strictEqual(ok, true, 'build failed; diagnostics: ' + JSON.stringify(vscode.languages.getDiagnostics().flatMap(([u, ds]) => ds.filter((d) => d.severity === 0).map((d) => u.fsPath + ': ' + d.message))));
    assert.ok(fs.existsSync(path.join(PROJ, 'bin', 'Debug')), 'bin/Debug created');
  });

  await t('build errors reach the Problems panel', async () => {
    const f = path.join(PROJ, 'Broken.cs');
    fs.writeFileSync(f, 'class Broken { void M() { int x = "no"; } }\n');
    const ok = await vscode.commands.executeCommand('avaloniamaker.build');
    assert.strictEqual(ok, false);
    const diags = vscode.languages.getDiagnostics(vscode.Uri.file(f));
    assert.ok(diags.some((d) => d.code === 'CS0029'), JSON.stringify(diags.map((d) => d.message)));
    fs.rmSync(f);
    assert.strictEqual(await vscode.commands.executeCommand('avaloniamaker.build'), true, 'clean again');
    assert.strictEqual(vscode.languages.getDiagnostics(vscode.Uri.file(f)).length, 0, 'diagnostics cleared');
  });

  await t('Run starts the app, the toggle flips to Stop, and Stop ends it', async () => {
    const started = vscode.commands.executeCommand('avaloniamaker.run');
    const deadline = Date.now() + 120000;
    while (!api.tools.isRunning && Date.now() < deadline) await sleep(300);
    assert.strictEqual(api.tools.isRunning, true, 'should be running');
    await sleep(4000);
    assert.strictEqual(api.tools.isRunning, true, 'still running after a few seconds');
    await vscode.commands.executeCommand('avaloniamaker.stop');
    const end = Date.now() + 20000;
    while (api.tools.isRunning && Date.now() < end) await sleep(300);
    assert.strictEqual(api.tools.isRunning, false, 'stopped');
    await started;
  });

  if (failures.length) throw new Error(`${failures.length} integration test(s) failed: ${failures.join('; ')}`);
};
