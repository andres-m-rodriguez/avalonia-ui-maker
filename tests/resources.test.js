const test = require('node:test');
const assert = require('node:assert');
const { addResourceToApp, validateSpec } = require('../out/axaml/resources');
const { parseAxaml } = require('../out/axaml/parser');

const APP = `<Application xmlns="https://github.com/avaloniaui"
             xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
             x:Class="Demo.App">
    <Application.Styles>
        <FluentTheme />
    </Application.Styles>
</Application>`;

const APP_WITH_DICT = `<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">
    <Application.Resources>
        <ResourceDictionary>
            <Color x:Key="Accent">#2D6CDF</Color>
        </ResourceDictionary>
    </Application.Resources>
    <Application.Styles>
        <FluentTheme />
    </Application.Styles>
</Application>`;

test('a brush creates Application.Resources with a ResourceDictionary, and the file still parses', () => {
  const r = addResourceToApp(APP, { kind: 'brush', key: 'AccentBrush', value: '#2D6CDF' });
  assert.ok(r.text, r.error);
  assert.ok(r.text.includes('<Application.Resources>'));
  assert.ok(r.text.includes('<ResourceDictionary>'));
  assert.ok(r.text.includes('<SolidColorBrush x:Key="AccentBrush" Color="#2D6CDF" />'));
  assert.strictEqual(parseAxaml(r.text).errors.length, 0);
});

test('a new resource goes into the existing dictionary, and a duplicate key is refused', () => {
  const r = addResourceToApp(APP_WITH_DICT, { kind: 'corner', key: 'CardRadius', value: '12' });
  assert.ok(r.text.includes('<CornerRadius x:Key="CardRadius">12</CornerRadius>'));
  assert.strictEqual((r.text.match(/<ResourceDictionary>/g) || []).length, 1);
  assert.strictEqual(parseAxaml(r.text).errors.length, 0);
  assert.ok(addResourceToApp(APP_WITH_DICT, { kind: 'color', key: 'Accent', value: '#000000' }).error);
});

test('the number, thickness and colour kinds write their own element', () => {
  assert.ok(addResourceToApp(APP, { kind: 'number', key: 'Gap', value: '8' }).text.includes('<x:Double x:Key="Gap">8</x:Double>'));
  assert.ok(addResourceToApp(APP, { kind: 'thickness', key: 'PageMargin', value: '16,8' }).text.includes('<Thickness x:Key="PageMargin">16,8</Thickness>'));
  assert.ok(addResourceToApp(APP, { kind: 'color', key: 'Ink', value: '#111111' }).text.includes('<Color x:Key="Ink">#111111</Color>'));
});

test('a style class adds a class selector to Application.Styles', () => {
  const r = addResourceToApp(APP, { kind: 'styleClass', control: 'Button', cls: 'primary', property: 'Background', value: '#2D6CDF' });
  assert.ok(/<Style Selector="Button\.primary">\r?\n\s+<Setter Property="Background" Value="#2D6CDF" \/>\r?\n\s+<\/Style>/.test(r.text), 'a new rule, its setter on its own line');
  assert.strictEqual(parseAxaml(r.text).errors.length, 0);
});

test('a second property for the same class goes on the same rule, not a new one', () => {
  const a = addResourceToApp(APP, { kind: 'styleClass', control: 'Button', cls: 'primary', property: 'Background', value: '#2D6CDF' });
  const b = addResourceToApp(a.text, { kind: 'styleClass', control: 'Button', cls: 'primary', property: 'Foreground', value: '#ffffff' });
  assert.strictEqual((b.text.match(/Selector="Button.primary"/g) || []).length, 1);
  assert.ok(b.text.includes('<Setter Property="Background" Value="#2D6CDF" />'));
  assert.ok(b.text.includes('<Setter Property="Foreground" Value="#ffffff" />'));
  // the same property again changes its value instead of adding a second setter
  const c = addResourceToApp(b.text, { kind: 'styleClass', control: 'Button', cls: 'primary', property: 'Background', value: '#000000' });
  assert.strictEqual((c.text.match(/Property="Background"/g) || []).length, 1);
  assert.ok(c.text.includes('Value="#000000"'));
  assert.strictEqual(parseAxaml(c.text).errors.length, 0);
});

test('rules a class already has twice are folded into one when it is edited', () => {
  const app = APP.replace('<FluentTheme />', `<FluentTheme />
        <Style Selector="Button.primary"><Setter Property="Background" Value="#111111" /></Style>
        <Style Selector="Button.primary"><Setter Property="Foreground" Value="#ffffff" /><Setter Property="Background" Value="#222222" /></Style>`);
  const r = addResourceToApp(app, { kind: 'styleClass', control: 'Button', cls: 'primary', property: 'Padding', value: '8' });
  assert.strictEqual((r.text.match(/Selector="Button.primary"/g) || []).length, 1);
  assert.ok(r.text.includes('Value="#222222"'), 'the later rule wins');
  assert.ok(!r.text.includes('#111111'));
  assert.ok(r.text.includes('Property="Foreground"'));
  assert.ok(r.text.includes('Property="Padding"'));
  assert.strictEqual(parseAxaml(r.text).errors.length, 0);
});

test('a new state rule is written right after the class rule, and in a Styles file at its root', () => {
  const { editStyleRule } = require('../out/axaml/resources');
  const app = APP.replace('<FluentTheme />', `<FluentTheme />
        <Style Selector="Button.primary"><Setter Property="Background" Value="#111111" /></Style>
        <Style Selector="TextBlock"><Setter Property="FontSize" Value="14" /></Style>`);
  const r = editStyleRule(app, 'Button.primary:pressed', 'Opacity', '0.9');
  const iClass = r.text.indexOf('Selector="Button.primary"');
  const iState = r.text.indexOf('Selector="Button.primary:pressed"');
  assert.ok(iClass < iState && iState < r.text.indexOf('Selector="TextBlock"'), 'the state sits between its class and the next rule');
  assert.strictEqual(parseAxaml(r.text).errors.length, 0);
  const styles = `<Styles xmlns="https://github.com/avaloniaui">
    <Style Selector="TextBlock"><Setter Property="FontSize" Value="14" /></Style>
</Styles>`;
  const s = editStyleRule(styles, 'Button.ghost:pointerover', 'Background', '#eeeeee');
  assert.ok(!s.text.includes('Application.Styles'));
  assert.ok(s.text.includes('Selector="Button.ghost:pointerover"'));
  assert.ok(s.text.includes('PART_ContentPresenter'), 'a Button state Background also gets its template rule');
  assert.strictEqual(parseAxaml(s.text).errors.length, 0);
});

test('a resource for one page or one control goes into its Resources, and the property points at it', () => {
  const { addResourceToElement } = require('../out/axaml/resources');
  const page = `<ContentPage xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">
    <StackPanel>
        <Border BorderBrush="#3B5BDB" />
        <TextBlock Text="Hi" />
    </StackPanel>
</ContentPage>`;
  // the whole page: <ContentPage.Resources>, and the Border (path 0.0) uses it
  const a = addResourceToElement(page, [], { kind: 'brush', key: 'BlueBrush', value: '#3B5BDB' }, { paths: [[0, 0]], prop: 'BorderBrush' });
  assert.ok(a.text, a.error);
  assert.ok(a.text.includes('<ContentPage.Resources>'));
  assert.ok(a.text.includes('<SolidColorBrush x:Key="BlueBrush" Color="#3B5BDB" />'));
  assert.ok(a.text.includes('<Border BorderBrush="{DynamicResource BlueBrush}" />'));
  assert.strictEqual(parseAxaml(a.text).errors.length, 0);
  // the second resource joins the same Resources
  const b = addResourceToElement(a.text, [], { kind: 'corner', key: 'Radius8', value: '8' });
  assert.strictEqual((b.text.match(/<ContentPage.Resources>/g) || []).length, 1);
  assert.ok(addResourceToElement(b.text, [], { kind: 'corner', key: 'Radius8', value: '4' }).error, 'a key used in the file is refused');
  // one control: a self-closing Border gets <Border.Resources> and keeps its attribute
  const c = addResourceToElement(page, [0, 0], { kind: 'brush', key: 'EdgeBrush', value: '#112233' }, { paths: [[0, 0]], prop: 'BorderBrush' });
  assert.ok(c.text.includes('<Border.Resources>'), c.text);
  assert.ok(c.text.includes('BorderBrush="{DynamicResource EdgeBrush}"'));
  assert.strictEqual(parseAxaml(c.text).errors.length, 0);
});

test('deleting a style class removes its rule, its states and their template part rules, and nothing else', () => {
  const { removeStyleClass } = require('../out/axaml/resources');
  const styles = `<Styles xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">
    <Style Selector="Button.primary">
        <Setter Property="Background" Value="#2D6CDF" />
    </Style>
    <Style Selector="Button.primary:pointerover">
        <Setter Property="Background" Value="#4A8CFF" />
    </Style>
    <Style Selector="Button.primary:pointerover /template/ ContentPresenter#PART_ContentPresenter">
        <Setter Property="Background" Value="#4A8CFF" />
    </Style>
    <Style Selector="Button.primaryLarge">
        <Setter Property="FontSize" Value="18" />
    </Style>
    <Style Selector="StackPanel > Button.primary">
        <Setter Property="Margin" Value="4" />
    </Style>
    <Style Selector="TextBlock.primary">
        <Setter Property="Foreground" Value="#2D6CDF" />
    </Style>
</Styles>`;
  const r = removeStyleClass(styles, 'Button.primary');
  assert.strictEqual(r.removed, 3);
  assert.ok(!/Selector="Button\.primary(:pointerover)?["\s]/.test(r.text), r.text);
  assert.ok(r.text.includes('Button.primaryLarge'), 'a class whose name starts the same stays');
  assert.ok(r.text.includes('StackPanel > Button.primary'), 'a rule that only mentions the class stays');
  assert.ok(r.text.includes('TextBlock.primary'), 'the same class on another control stays');
  assert.strictEqual(parseAxaml(r.text).errors.length, 0);
  assert.strictEqual(removeStyleClass(r.text, 'Button.primary').removed, 0);
});

test('a control style adds a type selector', () => {
  const r = addResourceToApp(APP, { kind: 'styleType', control: 'TextBlock', property: 'FontSize', value: '14' });
  assert.ok(/<Style Selector="TextBlock">\r?\n\s+<Setter Property="FontSize" Value="14" \/>\r?\n\s+<\/Style>/.test(r.text), 'a new rule, its setter on its own line');
});

test('invalid input is refused with a reason', () => {
  assert.ok(validateSpec({ kind: 'brush', key: '1bad', value: '#fff' }));
  assert.ok(validateSpec({ kind: 'brush', key: 'Good', value: '' }));
  assert.ok(validateSpec({ kind: 'styleClass', control: 'Button', cls: 'bad name', property: 'Background', value: '#fff' }));
  assert.ok(validateSpec({ kind: 'styleType', control: 'Button', property: 'Margin; drop', value: '1' }));
});

test('editStyleRule changes a setter, adds a hover rule, and removes an empty rule', () => {
  const { editStyleRule, removeStyleRule } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n    <Style Selector="Button.primary">\n      <Setter Property="Background" Value="#2d6cdf" />\n    </Style>\n  </Application.Styles>\n</Application>\n';
  const a = editStyleRule(app, 'Button.primary', 'Background', '#ff0000');
  assert.ok(a.text.includes('Value="#ff0000"') && !a.text.includes('#2d6cdf'));
  const b = editStyleRule(a.text, 'Button.primary:pointerover', 'Background', '#4a8cff');
  assert.ok(b.text.includes('Selector="Button.primary:pointerover"') && b.text.includes('#4a8cff'));
  const c = editStyleRule(b.text, 'Button.primary', 'Background', '');
  assert.ok(!c.text.includes('Selector="Button.primary"') && c.text.includes('pointerover'), 'empty rule removed, hover kept');
  const d = removeStyleRule(b.text, 'Button.primary:pointerover');
  assert.ok(!d.text.includes('pointerover'));
});

test('a Button state Background also sets the template part, and clearing it removes both', () => {
  const { editStyleRule, removeStyleRule } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n    <Style Selector="Button.primary">\n      <Setter Property="Background" Value="#2d6cdf" />\n    </Style>\n  </Application.Styles>\n</Application>\n';
  const a = editStyleRule(app, 'Button.primary:pointerover', 'Background', '#4a8cff');
  assert.ok(a.text.includes('Selector="Button.primary:pointerover"'));
  assert.ok(a.text.includes('Selector="Button.primary:pointerover /template/ ContentPresenter#PART_ContentPresenter"'), 'template part rule written');
  const b = editStyleRule(a.text, 'Button.primary:pointerover', 'Background', '');
  assert.ok(!b.text.includes('pointerover'), 'both rules removed when the colour is cleared');
  const c = editStyleRule(a.text, 'Button.primary:pointerover', 'Background', '#123456');
  assert.ok(c.text.split('#123456').length === 3, 'the template rule is updated in place');
  const d = removeStyleRule(a.text, 'Button.primary:pointerover');
  assert.ok(!d.text.includes('pointerover'), 'removing the state removes the template rule too');
  const e = editStyleRule(app, 'Button.primary:pointerover', 'Opacity', '0.8');
  assert.ok(!e.text.includes('/template/'), 'only the colours the template paints are mirrored');
  const f = editStyleRule(app, 'Button.primary:pointerover', 'Foreground', '#ffffff');
  assert.ok(f.text.includes('/template/'), 'Foreground is painted by the template too');
});

test('item and toggle states are mirrored on the template part, and any property can be styled', () => {
  const { editStyleRule } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n  </Application.Styles>\n</Application>\n';
  const a = editStyleRule(app, 'ListBoxItem.row:selected', 'Background', '#223344');
  assert.ok(a.text.includes('Selector="ListBoxItem.row:selected /template/ ContentPresenter#PART_ContentPresenter"'));
  const b = editStyleRule(app, 'ToggleButton.chip:checked', 'BorderBrush', '#6c8cff');
  assert.ok(b.text.includes('ToggleButton.chip:checked /template/'));
  const c = editStyleRule(app, 'CheckBox.big:checked', 'Background', '#6c8cff');
  assert.ok(!c.text.includes('/template/'), 'a CheckBox template is different, nothing is mirrored');
  const d = editStyleRule(app, 'TextBox.search', 'FontFamily', 'Consolas');
  assert.ok(d.text.includes('<Setter Property="FontFamily" Value="Consolas" />'), d.error);
  const e = editStyleRule(app, 'Grid.form', 'Grid.Row', '1');
  assert.ok(e.text.includes('Property="Grid.Row"'), 'an attached property can be set');
  assert.ok(editStyleRule(app, 'Button.x', 'Bad Name', '1').error);
});

test('editStyleRule edits NavigationPage template-part selectors', () => {
  const { editStyleRule } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n  </Application.Styles>\n</Application>\n';
  const a = editStyleRule(app, 'NavigationPage /template/ Border#PART_NavigationBar', 'Background', '#1a237e');
  assert.ok(a.text.includes('Selector="NavigationPage /template/ Border#PART_NavigationBar"'));
  assert.ok(a.text.includes('Property="Background" Value="#1a237e"'));
  const b = editStyleRule(a.text, 'NavigationPage /template/ ContentPresenter#PART_Header', 'TextElement.Foreground', '#ffffff');
  assert.ok(b.text.includes('TextElement.Foreground'));
  const c = editStyleRule(b.text, 'NavigationPage /template/ Path#PART_BackButtonDefaultIcon', 'Fill', '#ffffff');
  assert.ok(c.text.includes('Property="Fill"'));
  const d = editStyleRule(c.text, 'NavigationPage /template/ Border#PART_NavigationBar', 'Background', '');
  assert.ok(!d.text.includes('PART_NavigationBar'));
});

test('a TextBox hover or focus colour also sets PART_BorderElement, which the Fluent theme paints in those states', () => {
  const { editStyleRule, removeStyleRule } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n    <Style Selector="TextBox.search">\n      <Setter Property="Background" Value="#323232" />\n    </Style>\n  </Application.Styles>\n</Application>\n';
  const a = editStyleRule(app, 'TextBox.search:pointerover', 'Background', '#282828');
  assert.ok(a.text.includes('Selector="TextBox.search:pointerover /template/ Border#PART_BorderElement"'));
  const b = editStyleRule(a.text, 'TextBox.search:focus', 'BorderBrush', '#6c8cff');
  assert.ok(b.text.includes('Selector="TextBox.search:focus /template/ Border#PART_BorderElement"'));
  const c = editStyleRule(app, 'TextBox.search:pointerover', 'Foreground', '#ffffff');
  assert.ok(!c.text.includes('/template/'), 'the theme sets Foreground on the TextBox itself, nothing to mirror');
  const d = editStyleRule(app, 'TextBox.search', 'Background', '#111111');
  assert.ok(!d.text.includes('/template/'), 'the normal state uses the TextBox Background already');
  const e = removeStyleRule(b.text, 'TextBox.search:pointerover');
  assert.ok(!e.text.includes(':pointerover'), 'removing the state removes its part rule');
  assert.ok(e.text.includes(':focus /template/'), 'other states are kept');
});

test('state colours are mirrored on the parts the Fluent theme paints, for every control that has them', () => {
  const { editStyleRule, removeStyleRule, templatePartsFor } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n    <Style Selector="CheckBox.x"><Setter Property="Background" Value="#111111" /></Style>\n  </Application.Styles>\n</Application>\n';
  assert.deepStrictEqual(templatePartsFor('CheckBox.x:pointerover', 'Background'), ['CheckBox.x:pointerover /template/ Border#PART_Border']);
  assert.deepStrictEqual(templatePartsFor('CheckBox.x:pointerover', 'Foreground'), ['CheckBox.x:pointerover /template/ ContentPresenter#PART_ContentPresenter']);
  assert.deepStrictEqual(templatePartsFor('ComboBox.x:pointerover', 'Background'), ['ComboBox.x:pointerover /template/ Border#Background']);
  assert.deepStrictEqual(templatePartsFor('RadioButton:pressed', 'BorderBrush'), ['RadioButton:pressed /template/ Border#RootBorder']);
  assert.deepStrictEqual(templatePartsFor('TreeViewItem.x:pointerover', 'Background'), ['TreeViewItem.x /template/ Border#PART_LayoutRoot:pointerover'], 'TreeViewItem hover sits on the part');
  assert.deepStrictEqual(templatePartsFor('ToggleSwitch:pointerover', 'Background'), [], 'parts that do not show the control colour are left alone');
  assert.deepStrictEqual(templatePartsFor('Border.x:pointerover', 'Background'), [], 'a control without a template');
  assert.deepStrictEqual(templatePartsFor('CheckBox.x', 'Background'), [], 'the normal state needs no part rule');
  const a = editStyleRule(app, 'CheckBox.x:pointerover', 'Background', '#222222');
  assert.ok(a.text.includes('Selector="CheckBox.x:pointerover /template/ Border#PART_Border"'));
  const b = editStyleRule(a.text, 'TreeViewItem.x:selected', 'Background', '#333333');
  for (const p of ['TreeViewItem.x:selected /template/ Border#PART_LayoutRoot"', 'TreeViewItem.x:selected /template/ Border#PART_LayoutRoot:pointerover"']) assert.ok(b.text.includes(p), p);
  const c = removeStyleRule(b.text, 'TreeViewItem.x:selected');
  assert.ok(!c.text.includes('TreeViewItem'), 'removing the state removes every part rule');
});

const BR = require('../out/axaml/resources');
const BARE_APP = `<Application xmlns="https://github.com/avaloniaui">
    <Application.Styles>
        <Style Selector="Button.plain">
            <Setter Property="Foreground" Value="Red" />
            <Setter Property="Padding" Value="4" />
        </Style>
    </Application.Styles>
</Application>
`;

test('a bare look gives the class a ContentPresenter template and starting values, keeping its own', () => {
  const t = BR.setBareLook(BARE_APP, 'Button.plain', true).text;
  assert.match(t, /<Setter Property="Background" Value="Transparent" \/>/);
  assert.match(t, /<Setter Property="Padding" Value="4" \/>/, 'its own Padding is kept');
  assert.doesNotMatch(t, /Value="0" \/>\s*<Setter Property="Padding"/);
  assert.match(t, /<Setter Property="Template">[\s\S]*<ControlTemplate>\s*<ContentPresenter Background="\{TemplateBinding Background\}"[^>]*Content="\{TemplateBinding Content\}"/);
  // no name: the theme's state rules find their part by name
  assert.doesNotMatch(t, /PART_ContentPresenter/);
  assert.ok(BR.isBare(parseAxaml(t).root, 'Button.plain'));
  // a second time changes nothing
  assert.strictEqual(BR.setBareLook(t, 'Button.plain', true).text, t);
});

test('state colours of a bare class are not mirrored onto theme parts, and Restore takes out what it added', () => {
  let t = BR.setBareLook(BARE_APP, 'Button.plain', true).text;
  t = BR.editStyleRule(t, 'Button.plain:pointerover', 'Background', 'Orange').text;
  assert.match(t, /Button\.plain:pointerover/);
  assert.doesNotMatch(t, /\/template\//);
  // folding duplicate rules leaves the template alone
  assert.match(BR.mergeDuplicateStyles(t, 'Button.plain'), /<ControlTemplate>/);
  const back = BR.setBareLook(t, 'Button.plain', false).text;
  assert.doesNotMatch(back, /Template|Transparent|BorderThickness|CornerRadius/);
  assert.match(back, /<Setter Property="Padding" Value="4" \/>/);
  assert.match(back, /Button\.plain:pointerover/, 'its own hover stays');
});

test('a bare look is only offered for controls that show content, and creates the rule when there is none', () => {
  assert.match(BR.setBareLook(BARE_APP, 'CheckBox.tick', true).error, /Only controls that show content/);
  const t = BR.setBareLook(BARE_APP, 'ListBoxItem.row', true).text;
  assert.match(t, /<Style Selector="ListBoxItem.row">/);
  assert.match(t, /<ContentPresenter /);
});

test('a TextBox class can drop the default look and keeps its text parts', () => {
  const app = BARE_APP.replace('Button.plain', 'TextBox.search');
  const t = BR.setBareLook(app, 'TextBox.search', true).text;
  assert.ok(t.includes('xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"'), 'x:Static needs the XAML namespace');
  assert.ok(t.includes('<ScrollViewer Name="PART_ScrollViewer"'));
  assert.ok(t.includes('<TextPresenter Name="PART_TextPresenter" Text="{TemplateBinding Text, Mode=TwoWay}"'));
  assert.ok(t.includes('<Setter Property="MinHeight" Value="0" />'));
  assert.doesNotMatch(t, /PART_BorderElement/);
  const back = BR.setBareLook(t, 'TextBox.search', false).text;
  assert.doesNotMatch(back, /Template|MinHeight|MinWidth/);
});

test('setManySetters pastes several setters into a rule, made when missing, keeping its other setters', () => {
  const { setManySetters } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n    <Style Selector="Border.box:focus-within">\n      <Setter Property="Padding" Value="4" />\n      <Setter Property="Background" Value="Red" />\n    </Style>\n  </Application.Styles>\n</Application>\n';
  const r = setManySetters(app, 'Border.box:focus-within', [{ property: 'Background', value: '#FFF5F0' }, { property: 'BorderBrush', value: '#D97757' }]);
  assert.match(r.text, /Padding" Value="4"/);
  assert.match(r.text, /Background" Value="#FFF5F0"/);
  assert.ok(!/Value="Red"/.test(r.text));
  assert.match(r.text, /BorderBrush" Value="#D97757"/);
  const made = setManySetters(app, 'Border.box:pointerover', [{ property: 'Opacity', value: '0.8' }]);
  assert.match(made.text, /Selector="Border.box:pointerover"[\s\S]*Opacity" Value="0.8"/);
  assert.ok(setManySetters(app, 'Border.box', []).error);
});

test('setListItemsBare writes a transparent highlight for each state of ListBox.class ListBoxItem, and takes it away again', () => {
  const { setListItemsBare } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui"><Application.Styles><FluentTheme /></Application.Styles></Application>';
  const on = setListItemsBare(app, 'ListBox.nav', true);
  assert.ok(on.text, on.error);
  for (const st of [':pointerover', ':pressed', ':selected', ':selected:pointerover', ':selected:pressed', ':selected:focus']) {
    assert.ok(on.text.includes('Selector="ListBox.nav ListBoxItem' + st + ' /template/ ContentPresenter#PART_ContentPresenter"'), st);
  }
  assert.deepStrictEqual(parseAxaml(on.text).errors, [], on.text);
  assert.ok(/Property="Background" Value="Transparent"/.test(on.text));
  assert.ok(/Selector="ListBox.nav ListBoxItem">\s*<Setter Property="Padding" Value="0" \/>/.test(on.text), 'the theme padding of each item goes too');
  const kept = setListItemsBare(on.text.replace('<Setter Property="Padding" Value="0" />', '<Setter Property="Padding" Value="0" /><Setter Property="Margin" Value="2" />'), 'ListBox.nav', false);
  assert.ok(/Selector="ListBox.nav ListBoxItem">\s*<Setter Property="Margin"/.test(kept.text) && !/Property="Padding"/.test(kept.text), 'undo keeps the class own setters');
  const off = setListItemsBare(on.text, 'ListBox.nav', false);
  assert.ok(!/ListBoxItem/.test(off.text), off.text);
  assert.deepStrictEqual(parseAxaml(off.text).errors, [], off.text);
  assert.ok(setListItemsBare(app, 'Button.nav', true).error, 'only a ListBox class');
});


test('setBareLook gives a ComboBox class a template with its popup and items presenter, and takes it away again', () => {
  const { setBareLook } = require('../out/axaml/resources');
  const app = '<Application xmlns="https://github.com/avaloniaui"><Application.Styles><FluentTheme /><Style Selector="ComboBox.pick"><Setter Property="Foreground" Value="White" /></Style></Application.Styles></Application>';
  const on = setBareLook(app, 'ComboBox.pick', true);
  assert.ok(on.text, on.error);
  assert.deepStrictEqual(parseAxaml(on.text).errors, [], on.text);
  assert.match(on.text, /xmlns:x="http:\/\/schemas\.microsoft\.com\/winfx\/2006\/xaml"/, 'x:Static needs the XAML namespace');
  for (const part of ['Name="PART_Popup"', 'Name="PART_ItemsPresenter"', 'Name="PopupBorder"', 'IsOpen="{TemplateBinding IsDropDownOpen, Mode=TwoWay}"', 'SelectionBoxItem']) assert.ok(on.text.includes(part), part);
  assert.match(on.text, /<Setter Property="Padding" Value="10,6" \/>/);
  assert.match(on.text, /<Setter Property="Foreground" Value="White" \/>/, 'its own values stay');
  const off = setBareLook(on.text, 'ComboBox.pick', false);
  assert.ok(!/PART_Popup|Value="10,6"/.test(off.text), off.text);
  assert.match(off.text, /Property="Foreground" Value="White"/);
});


test('a state of items inside a class also sets the colour on the theme part of the item', () => {
  const { editStyleRule, templatePartsFor } = require('../out/axaml/resources');
  assert.deepStrictEqual(templatePartsFor('ComboBox.pick ComboBoxItem:selected', 'Background'), ['ComboBox.pick ComboBoxItem:selected /template/ ContentPresenter']);
  assert.deepStrictEqual(templatePartsFor('ComboBox.pick /template/ Border#PopupBorder', 'Background'), []);
  const app = '<Application xmlns="https://github.com/avaloniaui"><Application.Styles><FluentTheme /></Application.Styles></Application>';
  const r = editStyleRule(app, 'ComboBox.pick ComboBoxItem:selected', 'Background', '#334455');
  assert.ok(r.text, r.error);
  assert.match(r.text, /Selector="ComboBox\.pick ComboBoxItem:selected"/);
  assert.match(r.text, /Selector="ComboBox\.pick ComboBoxItem:selected \/template\/ ContentPresenter"[\s\S]*Value="#334455"/);
});


test('two states of an item take the theme part once: ListBoxItem:selected:pointerover', () => {
  const { templatePartsFor } = require('../out/axaml/resources');
  assert.deepStrictEqual(templatePartsFor('ListBox.nav ListBoxItem:selected:pointerover', 'Background'), ['ListBox.nav ListBoxItem:selected:pointerover /template/ ContentPresenter#PART_ContentPresenter']);
  assert.deepStrictEqual(templatePartsFor('ListBox.nav ListBoxItem:selected', 'Background'), ['ListBox.nav ListBoxItem:selected /template/ ContentPresenter#PART_ContentPresenter']);
});
