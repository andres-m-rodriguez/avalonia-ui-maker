const test = require('node:test');
const assert = require('node:assert');
const { shareListItems, useListResource, listResources, fillWithEnum } = require('../out/axaml/listResource');
const { parseAxaml } = require('../out/axaml/parser');

const PAGE = `<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" xmlns:nav="using:Demo.Navigation">
    <StackPanel>
        <ListBox>
            <ListBox.ItemTemplate>
                <DataTemplate x:DataType="nav:NavItem">
                    <TextBlock Text="{Binding Title}" />
                </DataTemplate>
            </ListBox.ItemTemplate>
            <nav:NavItem Title="Todos" Page="TodoList" />
            <nav:NavItem Title="Add" />
        </ListBox>
        <ListBox />
    </StackPanel>
</Window>`;

test('shareListItems moves the items of a list into a generic List resource and points the list at it', () => {
  const r = shareListItems(PAGE, '0.0', 'TodoItems');
  assert.ok(r.text, r.error);
  assert.deepStrictEqual(parseAxaml(r.text).errors, []);
  assert.match(r.text, /xmlns:generic="clr-namespace:System\.Collections\.Generic;assembly=System\.Collections"/);
  assert.match(r.text, /<Window\.Resources>\s*<generic:List x:Key="TodoItems" x:TypeArguments="nav:NavItem">\s*<nav:NavItem Title="Todos" Page="TodoList" \/>\s*<nav:NavItem Title="Add" \/>\s*<\/generic:List>/);
  assert.match(r.text, /<ListBox ItemsSource="\{StaticResource TodoItems\}">/);
  assert.strictEqual((r.text.match(/<nav:NavItem /g) || []).length, 2, 'the items are moved, not copied');
  assert.deepStrictEqual(listResources(r.text), [{ key: 'TodoItems', itemType: 'nav:NavItem' }]);
  // another list shows the same items
  const u = useListResource(r.text, '1.1', 'TodoItems');
  assert.match(u.text, /<ListBox ItemsSource="\{StaticResource TodoItems\}" \/>/);
  // refusals
  assert.ok(shareListItems(r.text, '1.0', 'TodoItems').error, 'a key in use');
  assert.ok(shareListItems(PAGE, '0.1', 'Other').error, 'a list with no item template');
  assert.ok(shareListItems(PAGE, '0.0', 'bad key').error);
  assert.ok(useListResource(PAGE, '0.1', 'Missing').error);
});

test('fillWithEnum replaces the items of a list with the values of an enum, adding the xmlns it needs', () => {
  const page = '<Window xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">\n    <ComboBox SelectedIndex="0">\n        <ComboBoxItem Content="Item 1" />\n    </ComboBox>\n</Window>';
  const r = fillWithEnum(page, '0', { name: 'NavPage', ns: 'Demo.Navigation', values: ['TodoList', 'Profile'] });
  assert.ok(r.text, r.error);
  assert.deepStrictEqual(parseAxaml(r.text).errors, []);
  assert.match(r.text, /xmlns:(\w+)="using:Demo\.Navigation"/);
  const pre = /xmlns:(\w+)="using:Demo\.Navigation"/.exec(r.text)[1];
  assert.ok(r.text.includes('<' + pre + ':NavPage>TodoList</' + pre + ':NavPage>') && r.text.includes('<' + pre + ':NavPage>Profile</' + pre + ':NavPage>'));
  assert.ok(!r.text.includes('ComboBoxItem'), 'the old items go');
  assert.ok(fillWithEnum(page, '0', { name: 'Empty', ns: 'X', values: [] }).error);
  assert.ok(fillWithEnum(page.replace('<ComboBox ', '<ComboBox ItemsSource="{Binding A}" '), '0', { name: 'NavPage', ns: 'Demo.Navigation', values: ['A'] }).error);
});

test('fillWithEnum with a property binds SelectedItem to it and drops a binding written as ItemsSource', () => {
  const page = '<UserControl xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" xmlns:models="using:Demo.Todos">\n    <ComboBox SelectedIndex="0" ItemsSource="{Binding Status, Mode=TwoWay}">\n    </ComboBox>\n</UserControl>';
  const r = fillWithEnum(page, '0', { name: 'TaskStatus', ns: 'Demo.Todos', values: ['Completed', 'Waiting'] }, 'Status');
  assert.ok(r.text, r.error);
  assert.deepStrictEqual(parseAxaml(r.text).errors, []);
  assert.match(r.text, /<ComboBox SelectedItem="\{Binding Status, Mode=TwoWay\}">/);
  assert.ok(!/ItemsSource|SelectedIndex/.test(r.text));
  assert.ok(r.text.includes('<models:TaskStatus>Completed</models:TaskStatus>') && r.text.includes('<models:TaskStatus>Waiting</models:TaskStatus>'), 'the existing prefix is used');
});
