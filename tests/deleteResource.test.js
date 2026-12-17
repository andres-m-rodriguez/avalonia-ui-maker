const test = require('node:test');
const assert = require('node:assert');
const R = require('../out/axaml/resources');
const { boot } = require('./designerHarness');

const NS = 'xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"';

test('removeResource removes a plain resource and keeps the rest', () => {
  const app = `<Application ${NS}>\n  <Application.Resources>\n    <SolidColorBrush x:Key="Primary" Color="#2D6CDF"/>\n    <SolidColorBrush x:Key="Danger" Color="#E5484D"/>\n  </Application.Resources>\n</Application>`;
  const res = R.removeResource(app, 'Primary');
  assert.strictEqual(res.removed, 1);
  assert.ok(!res.text.includes('Primary'));
  assert.ok(res.text.includes('<SolidColorBrush x:Key="Danger" Color="#E5484D"/>'));
  assert.strictEqual(R.removeResource(app, 'Nope').removed, 0);
});

test('removeResource removes a themed value from both themes, and the theme dictionaries it leaves empty', () => {
  const app = `<Application ${NS}>
  <Application.Resources>
    <ResourceDictionary>
      <ResourceDictionary.ThemeDictionaries>
        <ResourceDictionary x:Key="Light">
          <SolidColorBrush x:Key="Ink" Color="#111318"/>
        </ResourceDictionary>
        <ResourceDictionary x:Key="Dark">
          <SolidColorBrush x:Key="Ink" Color="#E7E9EE"/>
          <SolidColorBrush x:Key="Card" Color="#22252B"/>
        </ResourceDictionary>
      </ResourceDictionary.ThemeDictionaries>
    </ResourceDictionary>
  </Application.Resources>
</Application>`;
  const res = R.removeResource(app, 'Ink');
  assert.strictEqual(res.removed, 2);
  assert.ok(!res.text.includes('Ink'));
  assert.ok(!res.text.includes('x:Key="Light"'), 'the emptied Light dictionary goes');
  assert.ok(res.text.includes('x:Key="Dark"') && res.text.includes('Card'), 'Dark keeps Card');
  const all = R.removeResource(res.text, 'Card');
  assert.ok(!all.text.includes('ThemeDictionaries'), 'nothing left, so ThemeDictionaries goes too');
  // a theme's own key is not a resource
  assert.strictEqual(R.removeResource(app, 'Light').removed, 0);
});

const RES = [
  { key: 'Primary', kind: 'brush', value: '#2D6CDF', source: 'App.axaml' },
  { key: 'SystemAccentColor', kind: 'color', value: '#0078D7', source: 'Fluent theme' },
  { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2D6CDF' }] },
  { key: 'Button.primary:pointerover', kind: 'style', value: '', source: 'Styles.axaml', setters: [] },
];
const menuItems = (h) => h.$$('#ctxmenu .ctx-item');
const rightClick = (h, row) => row.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));

test('right-click on a resource row offers Delete, which asks the host to delete it', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.doc('<Window/>');
  const row = h.$('#res-list .side-row[data-res-key="Primary"]');
  assert.ok(row);
  rightClick(h, row);
  const del = menuItems(h).find((m) => m.textContent === 'Delete resource');
  assert.ok(del && del.classList.contains('danger'));
  del.click();
  const m = h.last('deleteResource');
  assert.strictEqual(m.what, 'resource');
  assert.strictEqual(m.key, 'Primary');
  assert.strictEqual(m.source, 'App.axaml');
});

test('a Fluent theme resource cannot be deleted', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.doc('<Window/>');
  rightClick(h, h.$('#res-list .side-row[data-res-key="SystemAccentColor"]'));
  const del = menuItems(h).find((m) => m.textContent.startsWith('Delete'));
  assert.ok(del.classList.contains('disabled'));
  del.click();
  assert.strictEqual(h.last('deleteResource'), undefined);
});

test('right-click on a style class offers Edit and Delete class', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.doc('<Window/>');
  const row = h.$('#res-list .side-row[data-style-class="Button.primary"]');
  rightClick(h, row);
  const labels = menuItems(h).map((m) => m.textContent);
  assert.ok(labels.includes('Edit class...') && labels.includes('Delete class'), labels.join());
  menuItems(h).find((m) => m.textContent === 'Delete class').click();
  const m = h.last('deleteResource');
  assert.strictEqual(m.what, 'class');
  assert.strictEqual(m.key, 'Button.primary');
  assert.strictEqual(m.source, 'Styles.axaml');
});