// Page templates: Avalonia 12 Page is abstract, so a generated page is a ContentPage.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

const origLoad = Module._load;
Module._load = function (req, ...rest) { return req === 'vscode' ? {} : origLoad.call(this, req, ...rest); };
const tools = require('../out/dotnetTools');
const projectInfo = require('../out/projectInfo');
Module._load = origLoad;

test('a generated Page is a ContentPage in XAML and in code-behind', () => {
  const xaml = tools.axamlTemplate('Page', 'AvaloniaSample', 'NewPage');
  assert.match(xaml, /^<ContentPage /);
  assert.match(xaml, /<\/ContentPage>\s*$/);
  assert.match(xaml, /x:Class="AvaloniaSample\.NewPage"/);
  assert.doesNotMatch(xaml, /<Page[ >]/);
  const cs = tools.csTemplate('Page', 'AvaloniaSample', 'NewPage');
  assert.match(cs, /public partial class NewPage : ContentPage/);
  assert.match(cs, /public NewPage\(\)/);
});

test('a Page has no fixed Title and no Window-only attributes', () => {
  const xaml = tools.axamlTemplate('Page', 'AvaloniaSample', 'NewPage');
  assert.doesNotMatch(xaml, /Title=/);
  assert.doesNotMatch(xaml, /SizeToContent/);
});

test('UserControl and Window templates are unchanged by the Page mapping', () => {
  assert.match(tools.axamlTemplate('UserControl', 'A', 'U'), /^<UserControl /m);
  assert.match(tools.csTemplate('UserControl', 'A', 'U'), /: UserControl/);
  assert.match(tools.axamlTemplate('Window', 'A', 'W'), /^<Window /m);
});

test('the classifier reads a ContentPage root as a Page', () => {
  const info = projectInfo.classifyAxaml('NewPage.axaml', '<ContentPage xmlns="https://github.com/avaloniaui" x:Class="A.NewPage" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"><Grid /></ContentPage>');
  assert.strictEqual(info.kind, 'Page');
  assert.strictEqual(info.designable, true);
});

test('NavigationPage is in the Pages section of the toolbox as a single-content container', () => {
  const catalog = require('../out/axaml/catalog');
  const nav = catalog.CONTROLS.find((c) => c.tag === 'NavigationPage');
  assert.ok(nav, 'NavigationPage is in the catalog');
  assert.strictEqual(nav.section, 'Pages');
  assert.strictEqual(nav.container, 'single');
  assert.strictEqual(nav.contentProp, 'Content');
});

test('TabbedPage, CarouselPage and DrawerPage are in the Pages section with Avalonia 12.2 members', () => {
  const catalog = require('../out/axaml/catalog');
  const get = (tag) => catalog.CONTROLS.find((c) => c.tag === tag);
  const tabs = get('TabbedPage'), carousel = get('CarouselPage'), drawer = get('DrawerPage');
  for (const c of [tabs, carousel, drawer]) assert.strictEqual(c.section, 'Pages', c.tag);
  assert.strictEqual(tabs.container, 'tab');
  assert.strictEqual(carousel.container, 'tab');
  assert.strictEqual(drawer.container, 'split');
  assert.strictEqual(drawer.contentProp, 'Content');
  const prop = (c, n) => catalog.propsFor(c.tag).find((p) => p.name === n);
  assert.deepStrictEqual(prop(tabs, 'TabPlacement').values, ['Auto', 'Top', 'Bottom', 'Left', 'Right']);
  assert.deepStrictEqual(prop(drawer, 'DrawerLayoutBehavior').values, ['Overlay', 'Split', 'CompactOverlay', 'CompactInline']);
  assert.deepStrictEqual(prop(drawer, 'DrawerBehavior').values, ['Auto', 'Flyout', 'Locked', 'Disabled']);
  assert.strictEqual(prop(drawer, 'DrawerLength').default, '320');
  // handlers get the argument types Avalonia 12.2.1 declares
  const ev = (c, n) => catalog.eventsFor(c.tag).find((e) => e.name === n);
  assert.strictEqual(ev(tabs, 'SelectionChanged').args, 'Avalonia.Controls.PageSelectionChangedEventArgs');
  assert.strictEqual(ev(carousel, 'CurrentPageChanged').args, 'System.EventArgs');
  assert.strictEqual(ev(drawer, 'Closing').args, 'Avalonia.Controls.DrawerClosingEventArgs');
  // the snippets put pages inside, which is what these hosts take
  assert.match(tabs.snippet, /<ContentPage Header="Tab 1">/);
  assert.match(drawer.snippet, /<ContentPage Header="Home">/);
  assert.ok(catalog.toolboxSections().some((s) => s.section === 'Pages' && s.items.some((i) => i.tag === 'DrawerPage')));
});

test('a file whose root is any Avalonia 12 page is listed as a designable Page', () => {
  for (const root of ['TabbedPage', 'CarouselPage', 'DrawerPage', 'NavigationPage']) {
    const info = projectInfo.classifyAxaml('Shell.axaml', `<${root} xmlns="https://github.com/avaloniaui" x:Class="A.Shell" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"><ContentPage /></${root}>`);
    assert.strictEqual(info.kind, 'Page', root);
    assert.strictEqual(info.designable, true, root);
  }
});

test('a new Tabbed, Carousel or Drawer page starts with pages inside and the matching base class', () => {
  const parser = require('../out/axaml/parser');
  for (const kind of ['TabbedPage', 'CarouselPage', 'DrawerPage']) {
    const xaml = tools.axamlTemplate(kind, 'A', 'Shell');
    const parsed = parser.parseAxaml(xaml);
    assert.deepStrictEqual(parsed.errors, [], kind);
    assert.strictEqual(parser.localName(parsed.root.name), kind);
    assert.match(xaml, /<ContentPage Header="/, kind);
    assert.match(tools.csTemplate(kind, 'A', 'Shell'), new RegExp('public partial class Shell : ' + kind), kind);
    assert.ok(tools.VIEW_KINDS.includes(kind), kind);
    assert.strictEqual(projectInfo.classifyAxaml('Shell.axaml', xaml).kind, 'Page', kind);
  }
  assert.match(tools.axamlTemplate('DrawerPage', 'A', 'Shell'), /<DrawerPage\.Drawer>/);
  // the plain kinds keep their Grid
  assert.match(tools.axamlTemplate('Page', 'A', 'P'), /<ContentPage[\s\S]*?>\n    <Grid>/);
});
