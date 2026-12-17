const test = require('node:test');
const assert = require('node:assert');
const G = require('../out/axaml/gradient');
const M = require('../out/axaml/model');
const R = require('../out/axaml/resources');
const { parseAxaml } = require('../out/axaml/parser');
const { applyEdits } = require('../out/axaml/edit');
const { boot } = require('./designerHarness');

const LINEAR = '<LinearGradientBrush StartPoint="0%,0%" EndPoint="100%,100%">\n    <GradientStop Color="#1a237e" Offset="0" />\n    <GradientStop Color="#42a5f5" Offset="1" />\n</LinearGradientBrush>';
const PAGE = '<Window xmlns="https://github.com/avaloniaui"><Border Name="b"><Border.Background>' + LINEAR + '</Border.Background></Border></Window>';
const eq = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

test('a gradient brush element is read into kind, attributes and stops', () => {
  const g = G.parseGradient(parseAxaml(LINEAR).root);
  assert.strictEqual(g.kind, 'linear');
  eq(g.attrs, { StartPoint: '0%,0%', EndPoint: '100%,100%' });
  eq(g.stops, [{ color: '#1a237e', offset: 0 }, { color: '#42a5f5', offset: 1 }]);
  assert.strictEqual(G.parseGradient(parseAxaml('<SolidColorBrush Color="red"/>').root), null);
  assert.strictEqual(G.parseGradient(parseAxaml('<RadialGradientBrush Center="50%,50%" RadiusX="40%"><RadialGradientBrush.GradientStops><GradientStop Color="Red" Offset="0.5"/></RadialGradientBrush.GradientStops></RadialGradientBrush>').root).stops[0].offset, 0.5);
});

test('only a real gradient is accepted as text to write', () => {
  assert.strictEqual(G.gradientProblem(LINEAR), null);
  assert.ok(G.gradientProblem('<Button/>'));
  assert.ok(G.gradientProblem('<LinearGradientBrush><GradientStop Color="Red" Offset="0"/></LinearGradientBrush>'), 'two stops at least');
  assert.ok(G.gradientProblem('<LinearGradientBrush><GradientStop Color="Red" Offset="0"/><Button/></LinearGradientBrush>'));
  assert.ok(G.gradientProblem(LINEAR + '<Button/>'), 'one brush only');
  assert.ok(G.gradientProblem('<LinearGradientBrush><GradientStop Color="Red" Offset="0" Foo="1"/><GradientStop Color="Blue" Offset="1"/></LinearGradientBrush>'));
  assert.strictEqual(G.withKey(LINEAR, 'Hero').split('\n')[0], '<LinearGradientBrush x:Key="Hero" StartPoint="0%,0%" EndPoint="100%,100%">');
});

test('a brush written as a property element is sent as a gradient, read only in the property grid', () => {
  const b = M.toWebviewTree(parseAxaml(PAGE).root).children[0];
  assert.strictEqual(b.gradients.Background.kind, 'linear');
  assert.strictEqual(b.attrs.Background, 'LinearGradientBrush');
  assert.ok(b.locked.includes('Background'));
});

test('setting a color on a control that has a gradient replaces the gradient', () => {
  const root = parseAxaml(PAGE).root;
  const out = M.applyOp(PAGE, parseAxaml(PAGE), { type: 'setProps', paths: ['0'], changes: { Background: '#FF0000' } });
  const text = applyEdits(PAGE, out.edits);
  assert.ok(text.includes('Background="#FF0000"'));
  assert.ok(!text.includes('GradientStop'));
  assert.ok(parseAxaml(text).errors.length === 0);
});

test('a gradient can be saved as a brush resource with its key', () => {
  const app = '<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"></Application>';
  const res = R.addResourceToApp(app, { kind: 'brush', key: 'Hero', value: LINEAR });
  assert.strictEqual(res.error, undefined);
  assert.ok(res.text.includes('<LinearGradientBrush x:Key="Hero"'));
  assert.strictEqual(parseAxaml(res.text).errors.length, 0);
  assert.ok(R.addResourceToApp(app, { kind: 'brush', key: 'Bad', value: '<Button/>' }).error);
});

// ---------------------------------------------------------------- the webview
test('the canvas draws a gradient written on a control, and one used through a resource', () => {
  const h = boot();
  h.doc(PAGE);
  assert.ok(/linear-gradient\(135deg/.test(h.$('.t-Border').style.background), h.$('.t-Border').style.background);
  const h2 = boot();
  h2.window.dispatchEvent(new h2.window.MessageEvent('message', { data: { type: 'resources', items: [{ key: 'Hero', kind: 'brush', value: 'LinearGradientBrush', source: 'App.axaml', gradient: { kind: 'linear', attrs: { StartPoint: '0%,50%', EndPoint: '100%,50%' }, stops: [{ color: '#FF0000', offset: 0 }, { color: '#0000FF', offset: 1 }] } }] } }));
  h2.doc('<Window><Border Background="{DynamicResource Hero}"/></Window>');
  assert.ok(/linear-gradient\(90deg/.test(h2.$('.t-Border').style.background), h2.$('.t-Border').style.background);
});

test('radial and conic gradients become the matching CSS', () => {
  const h = boot();
  const st = [{ color: '#FF0000', offset: 0 }, { color: '#0000FF', offset: 1 }];
  assert.ok(h.d.gradientCss({ kind: 'radial', attrs: { Center: '30%,40%', RadiusX: '60%', RadiusY: '50%' }, stops: st }).startsWith('radial-gradient(ellipse 60% 50% at 30% 40%'));
  assert.ok(h.d.gradientCss({ kind: 'conic', attrs: { Center: '50%,50%', Angle: '90' }, stops: st }).startsWith('conic-gradient(from 90deg at 50% 50%'));
  assert.strictEqual(h.d.gradientCss({ kind: 'linear', attrs: {}, stops: [st[0]] }), null);
});

test('the XML the designer writes is read back as the same gradient', () => {
  const h = boot();
  const g = { kind: 'radial', attrs: { Center: '50%,50%', RadiusX: '40%', RadiusY: '40%', StartPoint: '0%,0%' }, stops: [{ color: '#FF0000', offset: 1 }, { color: '#0000FF', offset: 0.25 }] };
  const xml = h.d.gradientXml(g);
  assert.strictEqual(G.gradientProblem(xml), null);
  const back = G.parseGradient(parseAxaml(xml).root);
  assert.strictEqual(back.kind, 'radial');
  assert.ok(!('StartPoint' in back.attrs), 'a setting of another type is not written');
  eq(back.stops, [{ color: '#0000FF', offset: 0.25 }, { color: '#FF0000', offset: 1 }]);
});

test('a color property has a gradient button that opens the editor, and Apply writes the gradient', () => {
  const h = boot();
  h.doc('<Window><Border Background="#336699"/></Window>');
  h.d.setSelection(['0']);
  const btn = h.$$('.pg-grad').find((b) => b.title.includes('Background'));
  assert.ok(btn, 'a gradient button on Background');
  btn.click();
  assert.ok(h.$('.grad-dialog'));
  assert.strictEqual(h.$$('.gr-stop').length, 2);
  assert.strictEqual(h.$('.gr-kind').value, 'linear');
  h.$('.gr-apply').click();
  const m = h.last('setGradient');
  assert.strictEqual(m.prop, 'Background');
  eq(m.paths, ['0']);
  assert.strictEqual(G.gradientProblem(m.xml), null);
  assert.ok(m.xml.includes('#336699'), 'starts from the color it had');
  assert.strictEqual(h.$('.grad-dialog'), null, 'closed');
});

test('the editor changes the type and the stops, and can save the gradient as a resource', () => {
  const h = boot();
  h.doc(PAGE);
  h.d.setSelection(['0']);
  h.$$('.pg-grad').find((b) => b.title.includes('Background')).click();
  assert.strictEqual(h.$$('.gr-stop').length, 2, 'the gradient it has');
  const set = (el, v) => { el.value = v; el.dispatchEvent(new h.window.Event('change', { bubbles: true })); };
  set(h.$('.gr-kind'), 'radial');
  assert.ok(h.$$('.gr-num').length >= 4);
  // add a stop: pressing the bar needs a width, so add by the offset field of a stop instead
  set(h.$('.gr-offset'), '40');
  h.$('.gr-res-chk').checked = true;
  h.$('.gr-res-chk').dispatchEvent(new h.window.Event('change'));
  h.$('.gr-res-name').value = 'bad name';
  h.$('.gr-apply').click();
  assert.ok(h.$('.gr-warn').textContent.length > 0, 'a bad name is refused');
  assert.ok(h.$('.grad-dialog'));
  h.$('.gr-res-name').value = 'HeroGradient';
  h.$('.gr-apply').click();
  const m = h.last('addResource');
  assert.strictEqual(m.kind, 'brush');
  assert.strictEqual(m.name, 'HeroGradient');
  assert.strictEqual(m.scope, 'app');
  eq(m.applyTo, { paths: ['0'], prop: 'Background' });
  assert.ok(m.xml === undefined && m.value.startsWith('<RadialGradientBrush'));
});

test('a control with a gradient can have it removed from the editor', () => {
  const h = boot();
  h.doc(PAGE);
  h.d.setSelection(['0']);
  h.$$('.pg-grad').find((b) => b.title.includes('Background')).click();
  h.$('.gr-remove').click();
  eq(h.last('setGradient'), { type: 'setGradient', paths: ['0'], prop: 'Background', xml: '' });
});

test('+ Resource is the one button, and Gradient is one of its kinds', () => {
  const h = boot();
  h.doc('<Window><Border/></Window>');
  assert.deepStrictEqual(h.$$('#side-res .side-action').map((b) => b.textContent), ['+ Resource'], 'one button');
  h.$$('.side-action').find((b) => b.textContent === '+ Resource').click();
  h.$$('.rd-kind').find((b) => b.dataset.kind === 'gradient').click();
  assert.strictEqual(h.$('.grad-dialog .rd-title').textContent, 'New gradient resource');
  assert.strictEqual(h.$('.gr-remove'), null);
  h.$('.gr-apply').click();
  assert.ok(h.$('.gr-warn').textContent.length > 0, 'a name is needed');
  h.$('.gr-res-name').value = 'HeroGradient';
  h.$('.gr-apply').click();
  const m = h.last('addResource');
  assert.strictEqual(m.name, 'HeroGradient');
  assert.strictEqual(m.kind, 'brush');
  assert.ok(m.value.startsWith('<LinearGradientBrush'));
  assert.strictEqual(m.applyTo, undefined, 'not tied to a control');
});

test('the New resource dialog offers Gradient as a kind', () => {
  const h = boot();
  h.doc('<Window/>');
  h.$$('.side-action').find((b) => b.textContent === '+ Resource').click();
  h.$$('.rd-kind').find((b) => b.dataset.kind === 'gradient').click();
  assert.ok(h.$('.grad-dialog'));
  assert.strictEqual(h.$('.res-dialog-wrap:not(.grad-dialog-wrap)'), null, 'the first dialog closed');
});

test('stops can be added many times, each blending in with its neighbours', () => {
  const h = boot();
  h.doc('<Window><Border Background="#FF0000"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.pg-grad').find((b) => b.title.includes('Background')).click();
  assert.strictEqual(h.$$('.gr-stop').length, 2);
  h.$('.gr-add').click();
  h.$('.gr-add').click();
  h.$('.gr-add').click();
  assert.strictEqual(h.$$('.gr-stop').length, 5);
  // give the middle stop its own color: the stop is edited by its own fields
  const txt = h.$('.gr-color-text');
  txt.value = '#00FF00';
  txt.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  h.$('.gr-apply').click();
  const xml = h.last('setGradient').xml;
  assert.strictEqual((xml.match(/<GradientStop/g) || []).length, 5);
  assert.ok(xml.includes('#00FF00'));
  const colors = [...xml.matchAll(/Color="([^"]+)"/g)].map((x) => x[1]);
  assert.strictEqual(new Set(colors).size, 5, 'each new stop got a color of its own: ' + colors);
});
test('pressing the bar does not add a stop, it picks the nearest one', () => {
  const h = boot();
  h.doc('<Window><Border Background="#FF0000"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.pg-grad').find((b) => b.title.includes('Background')).click();
  const bar = h.$('.gr-bar');
  Object.defineProperty(bar, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 200, height: 26, right: 200, bottom: 26 }) });
  h.mouse(bar, 'mousedown', { clientX: 190 });
  assert.strictEqual(h.$$('.gr-stop').length, 2);
  assert.strictEqual(h.$$('.gr-stoprow').length, 2);
  assert.ok(h.$$('.gr-stoprow')[1].classList.contains('sel'), 'the stop nearest the press is selected');
  h.mouse(bar, 'mousedown', { clientX: 5 });
  assert.ok(h.$$('.gr-stoprow')[0].classList.contains('sel'));
});

test('every stop is a row in a list, with its color, position and a remove button', () => {
  const h = boot();
  h.doc('<Window><Border Background="#FF0000"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.pg-grad').find((b) => b.title.includes('Background')).click();
  for (let i = 0; i < 10; i++) h.$('.gr-add').click();
  const rows = h.$$('.gr-stoprow');
  assert.strictEqual(rows.length, 12);
  assert.strictEqual(h.$('.gr-count').textContent, '12 color stops');
  assert.strictEqual(h.$$('.gr-stops').length, 1, 'one scrolling list');
  const offsets = h.$$('.gr-offset').map((i) => Number(i.value));
  assert.deepStrictEqual(offsets, offsets.slice().sort((a, b) => a - b), 'in order of position');
  // remove one from the middle: the rest stay, in order
  h.$$('.gr-del')[5].click();
  assert.strictEqual(h.$$('.gr-stoprow').length, 11);
  // the last two cannot be removed
  while (h.$$('.gr-stoprow').length > 2) h.$$('.gr-del')[0].click();
  assert.ok(h.$$('.gr-del').every((b) => b.disabled));
});

test('editing a row moves its stop and keeps the list in order', () => {
  const h = boot();
  h.doc('<Window><Border Background="#FF0000"/></Window>');
  h.d.setSelection(['0']);
  h.$$('.pg-grad').find((b) => b.title.includes('Background')).click();
  const second = h.$$('.gr-offset')[1];
  second.value = '20';
  second.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.deepStrictEqual(h.$$('.gr-offset').map((i) => i.value), ['0', '20'].reverse().length ? ['0', '20'] : []);
  assert.deepStrictEqual(h.$$('.gr-color-text').map((i) => i.value.toUpperCase()), ['#FF0000', '#42A5F5']);
});