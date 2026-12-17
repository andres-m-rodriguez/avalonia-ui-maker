const test = require('node:test');
const assert = require('node:assert');
const R = require('../out/axaml/resources');
const { parseAxaml } = require('../out/axaml/parser');
const { boot } = require('./designerHarness');

const APP = '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">\n</Application>';

test('a Dark value goes into the Dark dictionary of the ThemeDictionaries, which is created when missing', () => {
  const out = R.addResourceToApp(APP, { kind: 'brush', key: 'CardBrush', value: '#2A2E36', theme: 'Dark' });
  assert.strictEqual(out.error, undefined);
  assert.strictEqual(parseAxaml(out.text).errors.length, 0);
  assert.ok(out.text.includes('<ResourceDictionary.ThemeDictionaries>'));
  assert.ok(/<ResourceDictionary x:Key="Dark">\s*<SolidColorBrush x:Key="CardBrush" Color="#2A2E36" \/>\s*<\/ResourceDictionary>/.test(out.text), out.text);
  assert.ok(!out.text.includes('x:Key="Light"'));
});

test('the same key can be given a Light value too, in its own dictionary, and not twice in one', () => {
  const dark = R.addResourceToApp(APP, { kind: 'brush', key: 'CardBrush', value: '#2A2E36', theme: 'Dark' }).text;
  const both = R.addResourceToApp(dark, { kind: 'brush', key: 'CardBrush', value: '#FFFFFF', theme: 'Light' });
  assert.strictEqual(both.error, undefined);
  assert.strictEqual(parseAxaml(both.text).errors.length, 0);
  assert.strictEqual((both.text.match(/x:Key="CardBrush"/g) || []).length, 2);
  assert.strictEqual((both.text.match(/<ResourceDictionary.ThemeDictionaries>/g) || []).length, 1, 'one ThemeDictionaries');
  assert.ok(R.addResourceToApp(both.text, { kind: 'brush', key: 'CardBrush', value: '#000', theme: 'Dark' }).error, 'Dark already has it');
});

test('a plain resource and a themed one are written independently, and a gradient can be themed', () => {
  const plain = R.addResourceToApp(APP, { kind: 'color', key: 'Accent', value: '#2D6CDF' });
  assert.ok(plain.text.includes('<Color x:Key="Accent">'));
  const g = '<LinearGradientBrush StartPoint="0%,0%" EndPoint="100%,0%">\n    <GradientStop Color="#000" Offset="0" />\n    <GradientStop Color="#FFF" Offset="1" />\n</LinearGradientBrush>';
  const both = R.addResourceToApp(plain.text, { kind: 'brush', key: 'Hero', value: g, theme: 'Light' });
  assert.strictEqual(both.error, undefined);
  assert.ok(both.text.includes('<LinearGradientBrush x:Key="Hero"'));
  assert.ok(both.text.includes('x:Key="Light"') && both.text.includes('x:Key="Accent"'));
  assert.strictEqual(parseAxaml(both.text).errors.length, 0);
});

// ---------------------------------------------------------------- the webview
const send = (h, items) => h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items } }));
const CARD = { key: 'CardBrush', kind: 'brush', value: '#FFFFFF', source: 'App.axaml', themes: { Light: { value: '#FFFFFF' }, Dark: { value: '#101010' } } };

test('a resource with Light and Dark values is drawn with the one of the canvas theme', () => {
  const h = boot();
  send(h, [CARD]);
  h.doc('<Window><Border Background="{DynamicResource CardBrush}"/></Window>');
  assert.strictEqual(h.d.colorToCss('{DynamicResource CardBrush}'), '#FFFFFF');
  h.$('#btn-theme').click();
  assert.strictEqual(h.d.S.theme, 'dark');
  assert.strictEqual(h.d.colorToCss('{DynamicResource CardBrush}'), '#101010');
  assert.strictEqual(h.$('.t-Border').style.background, 'rgb(16, 16, 16)', 'the canvas was drawn again');
  h.$('#btn-theme').click();
  assert.strictEqual(h.d.colorToCss('{DynamicResource CardBrush}'), '#FFFFFF');
});

test('the new resource dialog offers Always, Light and Dark and sends the choice', () => {
  const h = boot();
  h.doc('<Window><Border/></Window>');
  h.$$('.side-action').find((b) => b.textContent === '+ Resource').click();
  assert.deepStrictEqual(h.$$('.rd-theme').map((b) => b.textContent), ['Always', 'Light', 'Dark']);
  assert.ok(h.$('.rd-theme.on').dataset.theme === '', 'Always is the default');
  assert.ok(h.$$('.rd-scope').length >= 2, 'page and app choices for an always resource');
  h.$$('.rd-theme').find((b) => b.dataset.theme === 'Dark').click();
  assert.deepStrictEqual(h.$$('.rd-scope').map((b) => b.dataset.scope), ['app'], 'a Dark value is a whole app value');
  const value = h.$('.rd-value');
  value.value = '12';
  value.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('.rd-create').click();
  const m = h.last('addResource');
  assert.strictEqual(m.theme, 'Dark');
  assert.strictEqual(m.scope, 'app');
});

test('adding a Dark value for a name that has only a Light one is allowed, a repeat is not', () => {
  const h = boot();
  send(h, [{ key: 'CardRadius', kind: 'corner', value: '8', source: 'App.axaml', themes: { Light: { value: '8' } } }]);
  h.doc('<Window><Border/></Window>');
  h.$$('.side-action').find((b) => b.textContent === '+ Resource').click();
  const value = h.$('.rd-value');
  const name = h.$('.rd-name');
  value.value = '12';
  value.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  name.value = 'CardRadius';
  name.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.ok(h.$('.rd-create').disabled, 'already taken as Always');
  h.$$('.rd-theme').find((b) => b.dataset.theme === 'Dark').click();
  assert.strictEqual(h.$('.rd-create').disabled, false, 'Dark is free');
  h.$$('.rd-theme').find((b) => b.dataset.theme === 'Light').click();
  assert.ok(h.$('.rd-create').disabled, 'Light is taken');
});

test('a gradient saved as a resource can be for one theme', () => {
  const h = boot();
  h.doc('<Window><Border/></Window>');
  h.d.openGradientDialog(null, []);
  h.$('.gr-res-name').value = 'HeroGradient';
  const sel = h.$('.gr-theme');
  assert.strictEqual(sel.disabled, false);
  sel.value = 'Dark';
  h.$('.gr-apply').click();
  assert.strictEqual(h.last('addResource').theme, 'Dark');
});
