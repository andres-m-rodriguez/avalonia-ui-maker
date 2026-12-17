const test = require('node:test');
const assert = require('node:assert');
const C = require('../out/axaml/controlGen');
const { parseAxaml } = require('../out/axaml/parser');
const { publicProperties } = require('../out/axaml/codeBehind');

const spec = (over) => Object.assign({
  name: 'TodoCard', ns: 'My.App',
  model: { mode: 'new', name: 'TodoTask', ns: 'My.App', observable: true, props: [{ name: 'Title', type: 'string' }, { name: 'Description', type: 'string' }, { name: 'IsCompleted', type: 'bool' }, { name: 'DueDate', type: 'DateTime' }, { name: 'Cost', type: 'decimal' }, { name: 'Count', type: 'int' }] },
}, over);

test('the control binds to its model through x:DataType, one row per property', () => {
  const xml = C.controlAxaml(spec());
  assert.deepStrictEqual(parseAxaml(xml).errors, [], xml);
  assert.ok(xml.includes('x:Class="My.App.TodoCard"') && xml.includes('xmlns:models="using:My.App"') && xml.includes('x:DataType="models:TodoTask"'), xml);
  assert.ok(xml.includes('<TextBlock Text="{Binding Title}" FontSize="16" FontWeight="SemiBold" TextWrapping="Wrap" />'), 'the first string is the heading');
  assert.ok(xml.includes('<TextBlock Text="{Binding Description}" TextWrapping="Wrap" Opacity="0.75" />'));
  assert.ok(xml.includes('<ToggleSwitch IsChecked="{Binding IsCompleted}" />') && xml.includes('Text="Completed"'));
  assert.ok(xml.includes("StringFormat='{}{0:d}'") && xml.includes("StringFormat='{}{0:N2}'"));
  assert.ok(xml.includes('<TextBlock Text="{Binding Count}" />'));
});

test('a control without a model has no x:DataType and still parses', () => {
  const xml = C.controlAxaml(spec({ model: { mode: 'none', name: '', ns: 'My.App', observable: false, props: [] } }));
  assert.deepStrictEqual(parseAxaml(xml).errors, [], xml);
  assert.ok(!xml.includes('x:DataType') && !xml.includes('xmlns:models'));
  assert.ok(xml.includes('<TextBlock Text="TodoCard" />'));
});

test('an existing model from another namespace is referenced by its own', () => {
  const xml = C.controlAxaml(spec({ model: { mode: 'existing', name: 'Person', ns: 'My.App.Models', observable: false, props: [{ name: 'FullName', type: 'string' }] } }));
  assert.ok(xml.includes('xmlns:models="using:My.App.Models"') && xml.includes('x:DataType="models:Person"') && xml.includes('{Binding FullName}'), xml);
});

test('the model class has plain or notifying properties, and the designer reads both', () => {
  const plain = C.modelCs(spec({ model: Object.assign({}, spec().model, { observable: false }) }));
  assert.ok(plain.includes('namespace My.App;') && plain.includes('public string Title { get; set; } = "";') && plain.includes('public bool IsCompleted { get; set; }'), plain);
  const obs = C.modelCs(spec());
  assert.ok(obs.includes('public class TodoTask : INotifyPropertyChanged') && obs.includes('OnPropertyChanged();') && obs.includes('private string _title = "";'), obs);
  assert.ok(obs.includes('[CallerMemberName]'));
  for (const src of [plain, obs]) {
    const names = publicProperties(src, 'TodoTask').map((m) => m.name);
    assert.deepStrictEqual(names, ['Title', 'Description', 'IsCompleted', 'DueDate', 'Cost', 'Count'], src);
  }
});

test('specProblem catches names that would not compile', () => {
  assert.strictEqual(C.specProblem(spec()), '');
  assert.ok(C.specProblem(spec({ name: '1Card' })));
  assert.ok(C.specProblem(spec({ name: 'class' })));
  const m = (over) => Object.assign({}, spec().model, over);
  assert.ok(C.specProblem(spec({ model: m({ name: 'TodoCard' }) })), 'same name as the control');
  assert.ok(C.specProblem(spec({ model: m({ props: [{ name: 'A', type: 'string' }, { name: 'A', type: 'int' }] }) })), 'twice');
  assert.ok(C.specProblem(spec({ model: m({ props: [{ name: 'my prop', type: 'string' }] }) })));
  assert.ok(C.specProblem(spec({ model: m({ props: [{ name: 'TodoTask', type: 'string' }] }) })), 'a property named like its class');
  assert.strictEqual(C.specProblem(spec({ model: m({ mode: 'none', name: '' }) })), '');
  assert.ok(C.specProblem(spec({ model: m({ mode: 'existing', name: '' }) })), 'no class picked');
});

test('a read-only property of the model binds one way', () => {
  const xml = C.controlAxaml(spec({ model: { mode: 'existing', name: 'TodoTask', ns: 'My.App', observable: false, props: [{ name: 'IsComplete', type: 'bool', readOnly: true }, { name: 'Done', type: 'bool' }] } }));
  assert.ok(xml.includes('<ToggleSwitch IsChecked="{Binding IsComplete, Mode=OneWay}" />'), xml);
  assert.ok(xml.includes('<ToggleSwitch IsChecked="{Binding Done}" />'));
  assert.deepStrictEqual(parseAxaml(xml).errors, []);
});