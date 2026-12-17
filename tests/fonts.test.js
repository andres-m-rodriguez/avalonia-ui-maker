const test = require('node:test');
const assert = require('node:assert');
const R = require('../out/axaml/resources');
const { fontFamilyName } = require('../out/axaml/fontFile');
const { boot } = require('./designerHarness');

const eq = (a, b) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b);
const NS = 'xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"';

/** A minimal font file: just a name table with the given (platform, nameId, text) records. */
function fontBytes(records) {
  const strs = records.map(([plat, , text]) => (plat === 3 ? Buffer.from(text, 'utf16le').swap16() : Buffer.from(text, 'latin1')));
  const nameHead = 6 + records.length * 12;
  const nameLen = nameHead + strs.reduce((n, s) => n + s.length, 0);
  const buf = Buffer.alloc(12 + 16 + nameLen);
  buf.writeUInt32BE(0x00010000, 0);
  buf.writeUInt16BE(1, 4);
  buf.write('name', 12, 'latin1');
  buf.writeUInt32BE(28, 20);
  buf.writeUInt32BE(nameLen, 24);
  buf.writeUInt16BE(0, 28);
  buf.writeUInt16BE(records.length, 30);
  buf.writeUInt16BE(nameHead, 32);
  let off = 0;
  records.forEach(([plat, id], i) => {
    const r = 34 + i * 12;
    buf.writeUInt16BE(plat, r);
    buf.writeUInt16BE(plat === 3 ? 1 : 0, r + 2);
    buf.writeUInt16BE(plat === 3 ? 0x409 : 0, r + 4);
    buf.writeUInt16BE(id, r + 6);
    buf.writeUInt16BE(strs[i].length, r + 8);
    buf.writeUInt16BE(off, r + 10);
    strs[i].copy(buf, 28 + nameHead + off);
    off += strs[i].length;
  });
  return buf;
}

test('the family name is read from a font file, the typographic family first', () => {
  assert.strictEqual(fontFamilyName(fontBytes([[3, 1, 'Nunito']])), 'Nunito');
  assert.strictEqual(fontFamilyName(fontBytes([[1, 1, 'Mac Name']])), 'Mac Name');
  assert.strictEqual(fontFamilyName(fontBytes([[3, 1, 'Inter Bold'], [3, 16, 'Inter']])), 'Inter');
  assert.strictEqual(fontFamilyName(Buffer.from('not a font at all')), null);
  assert.strictEqual(fontFamilyName(Buffer.alloc(4)), null);
});

test('a font resource is written as a FontFamily, and a bad value is refused', () => {
  const app = `<Application ${NS}>\n  <Application.Resources>\n  </Application.Resources>\n</Application>`;
  const res = R.addResourceToApp(app, { kind: 'font', key: 'HeadingFont', value: 'avares://App/Assets/Fonts#Nunito' });
  assert.ok(res.text.includes('<FontFamily x:Key="HeadingFont">avares://App/Assets/Fonts#Nunito</FontFamily>'), res.text);
  assert.ok(R.addResourceToApp(app, { kind: 'font', key: 'Bad', value: '<script>' }).error);
});

const RES = [
  { key: 'BodyFont', kind: 'font', value: 'Inter, Segoe UI', source: 'App.axaml' },
  { key: 'BrandBrush', kind: 'brush', value: '#2D6CDF', source: 'App.axaml' },
];
const FONTS = [{ family: 'Nunito', value: 'avares://App/Assets/Fonts#Nunito', files: [] }];
const send = (h) => {
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: RES } }));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'projectFonts', items: FONTS } }));
};
const fill = (h, input, v) => { input.value = v; input.dispatchEvent(new h.window.Event('input', { bubbles: true })); };

test('the CSS font of a FontFamily value follows resources and reads avares fonts', () => {
  const h = boot();
  send(h);
  assert.strictEqual(h.d.fontCss('Segoe UI'), '"Segoe UI"');
  assert.strictEqual(h.d.fontCss('avares://App/Assets/Fonts#Nunito, Arial'), 'Nunito, Arial');
  assert.strictEqual(h.d.fontCss('{DynamicResource BodyFont}'), 'Inter, "Segoe UI"');
  assert.strictEqual(h.d.fontCss('{DynamicResource Missing}'), null);
  assert.strictEqual(h.d.fontResourceName('Segoe UI, Arial'), 'SegoeUIFont');
  assert.strictEqual(h.d.fontResourceName('avares://App/Assets/Fonts#Nunito'), 'NunitoFont');
  // the canvas draws a control with a font resource in that font
  h.doc('<Window><TextBlock Text="Hi" FontFamily="{DynamicResource BodyFont}"/></Window>');
  assert.ok(h.$('.t-TextBlock').style.fontFamily.includes('Inter'));
});

test('Fonts in + Resource makes several FontFamily resources at once', () => {
  const h = boot();
  send(h);
  h.doc('<Window><Border/></Window>');
  h.$$('.side-action').find((b) => b.textContent === '+ Resource').click();
  h.$$('.rd-kind').find((b) => b.dataset.kind === 'fonts').click();
  assert.ok(h.$('.fonts-dialog'));
  assert.strictEqual(h.$('.fonts-dialog .rd-title').textContent, 'Fonts');
  // one typed, named by hand
  fill(h, h.$('.fonts-dialog .bk-name-input'), 'HeadingFont');
  fill(h, h.$('.fonts-dialog .ft-value-input'), 'Segoe UI, Arial');
  h.$('.fonts-dialog .bk-add').click();
  // one picked from the menu: the project's font, named after it
  h.$('.fonts-dialog .cm-open').click();
  const heads = h.$$('.fm-pop .cm-head').map((e) => e.textContent);
  assert.ok(heads.includes('In this project') && heads.includes('Common fonts'), heads.join());
  h.$$('.fm-pop .fm-project').find((b) => b.textContent.includes('Nunito')).click();
  assert.strictEqual(h.$('.fonts-dialog .ft-value-input').value, 'avares://App/Assets/Fonts#Nunito');
  h.$('.fonts-dialog .bk-add').click();
  eq(h.$$('.fonts-dialog .bk-row .bk-name').map((e) => e.textContent), ['HeadingFont', 'NunitoFont']);
  assert.ok(h.$$('.fonts-dialog .bk-badge').some((b) => b.textContent === 'Project file'));
  // a taken name is refused
  fill(h, h.$('.fonts-dialog .bk-name-input'), 'BodyFont');
  fill(h, h.$('.fonts-dialog .ft-value-input'), 'Arial');
  h.$('.fonts-dialog .bk-add').click();
  assert.ok(h.$('.fonts-dialog .bk-warn').textContent.includes('Already a resource'));
  h.$('.fonts-dialog .bk-create').click();
  eq(h.last('addResources'), { type: 'addResources', kind: 'font', items: [
    { name: 'HeadingFont', value: 'Segoe UI, Arial' },
    { name: 'NunitoFont', value: 'avares://App/Assets/Fonts#Nunito' },
  ] });
  assert.strictEqual(h.$('.fonts-dialog'), null);
});

test('Import a font file asks the host, and the imported families join the list', () => {
  const h = boot();
  send(h);
  h.doc('<Window><Border/></Window>');
  h.d.openFontsDialog();
  h.$('.fonts-dialog .ft-import').click();
  assert.ok(h.last('importFont'));
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'fontImported', items: [{ family: 'Lora', value: 'avares://App/Assets/Fonts#Lora' }] } }));
  eq(h.$$('.fonts-dialog .bk-row .bk-name').map((e) => e.textContent), ['LoraFont']);
});

test('FontFamily in the property grid opens the font menu, with font resources', () => {
  const h = boot();
  send(h);
  h.doc('<Window><TextBlock Text="Hi"/></Window>');
  h.mouse(h.$('.t-TextBlock'), 'mousedown');
  h.mouse(h.window, 'mouseup');
  const btn = h.$('.pg-row[data-prop="FontFamily"] .ft-trigger');
  assert.ok(btn, 'a font menu button');
  assert.strictEqual(h.$('.pg-row[data-prop="FontFamily"] input[list]'), null, 'no browser list');
  btn.click();
  h.$$('.fm-pop .fm-res').find((b) => b.textContent.includes('BodyFont')).click();
  eq(h.last('ops').ops[0].changes, { FontFamily: '{DynamicResource BodyFont}' });
  // the make-a-resource button opens Fonts with the value, and points the property at it
  h.doc('<Window><TextBlock Text="Hi" FontFamily="Georgia"/></Window>');
  h.d.setSelection(['0']);
  h.$('.pg-row[data-prop="FontFamily"] .pg-mkres').click();
  eq(h.$$('.fonts-dialog .bk-row .bk-name').map((e) => e.textContent), ['GeorgiaFont']);
  h.$('.fonts-dialog .bk-create').click();
  eq(h.last('ops').ops[0].changes, { FontFamily: '{DynamicResource GeorgiaFont}' });
});