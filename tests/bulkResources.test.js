const test = require('node:test');
const assert = require('node:assert');
const { boot } = require('./designerHarness');

const open = (h, kind) => {
  h.doc('<Window><Border/></Window>');
  h.$$('.side-action').find((b) => b.textContent === '+ Resource').click();
  h.$$('.rd-kind').find((b) => b.dataset.kind === (kind || 'brushes')).click();
};
const typeList = (h, text) => {
  const area = h.$('.bk-text');
  area.value = text;
  area.dispatchEvent(new h.window.Event('input', { bubbles: true }));
};

test('Brushes and Colors are kinds of the New resource dialog and open the list dialog', () => {
  const h = boot();
  open(h);
  assert.ok(h.$('.bulk-dialog'));
  assert.strictEqual(h.$('.res-dialog-wrap:not(.bulk-dialog-wrap)'), null, 'the first dialog closed');
  assert.strictEqual(h.$('.bk-create').disabled, true, 'nothing to create yet');
});

test('each line is a name and a color, in several common spellings', () => {
  const h = boot();
  const rows = h.d.parseBulkList('Primary #2D6CDF\nSurface: #1B1D22\nAccent=red\n--accent-soft: #6AA9FF;\n"Quoted" "#fff"', 'brush', '');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(rows.map((r) => [r.name, r.value, r.problem]))), [
    ['Primary', '#2D6CDF', ''],
    ['Surface', '#1B1D22', ''],
    ['Accent', 'red', ''],
    ['AccentSoft', '#6AA9FF', ''],
    ['Quoted', '#fff', ''],
  ]);
});

test('a line with only a color is named after it, and names stay unique', () => {
  const h = boot();
  const rows = h.d.parseBulkList('#FF0000\n#FF0000\nred', 'brush', '');
  const names = rows.map((r) => r.name);
  assert.strictEqual(new Set(names).size, 3, names.join());
  assert.ok(names.every((n) => /Brush\d*$/.test(n)), names.join());
  assert.ok(rows.every((r) => r.auto && !r.problem));
  assert.ok(h.d.parseBulkList('#00FF00', 'color', '')[0].name.endsWith('Color'));
});

const fill = (h, el, v) => { el.value = v; el.dispatchEvent(new h.window.Event('input', { bubbles: true })); };
const addOne = (h, name, value) => { fill(h, h.$('.bk-name-input'), name); fill(h, h.$('.bk-value-input'), value); h.$('.bk-add').click(); };

test('type a name and a value, press Add color, and it joins the list', () => {
  const h = boot();
  open(h);
  addOne(h, 'PrimaryColor', '#2D6CDF');
  assert.strictEqual(h.$$('.bk-row').length, 1);
  assert.strictEqual(h.$('.bk-name').textContent, 'PrimaryColor');
  assert.strictEqual(h.$('.bk-name-input').value, '', 'the form is ready for the next one');
  addOne(h, 'Surface', 'red');
  assert.strictEqual(h.$$('.bk-row').length, 2);
  assert.strictEqual(h.$('.bk-create').textContent, 'Create 2');
  h.$('.bk-create').click();
  const m = h.last('addResources');
  assert.strictEqual(m.kind, 'brush');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(m.items)), [{ name: 'PrimaryColor', value: '#2D6CDF' }, { name: 'Surface', value: 'red' }]);
  assert.strictEqual(h.$('.bulk-dialog'), null, 'closed');
});

test('a color can have its own value for Light and for Dark', () => {
  const h = boot();
  open(h);
  h.$$('.bk-mode').find((b) => b.dataset.value === 'both').click();
  assert.strictEqual(h.$$('.bk-value-input').length, 2, 'a Light field and a Dark field');
  fill(h, h.$('.bk-name-input'), 'PrimaryColor');
  const [light, dark] = h.$$('.bk-value-input');
  fill(h, light, '#FFFFFF');
  fill(h, dark, '#101010');
  h.$('.bk-add').click();
  assert.strictEqual(h.$$('.bk-row').length, 1);
  assert.ok(h.$('.bk-value').textContent.includes('Light #FFFFFF') && h.$('.bk-value').textContent.includes('Dark #101010'));
  h.$('.bk-create').click();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.last('addResources').items)), [
    { name: 'PrimaryColor', value: '#FFFFFF', theme: 'Light' },
    { name: 'PrimaryColor', value: '#101010', theme: 'Dark' },
  ]);
});

test('Always and Light and Dark colors can be mixed in one list, and Colors makes colors', () => {
  const h = boot();
  open(h, 'colours');
  assert.strictEqual(h.$('.bulk-dialog .rd-title').textContent, 'Colors');
  assert.strictEqual(h.$('.bk-add').textContent, 'Add color');
  assert.strictEqual(h.$('.bk-kind'), null, 'the kind is chosen before, not in the dialog');
  addOne(h, 'Accent', '#2D6CDF');
  h.$$('.bk-mode').find((b) => b.dataset.value === 'both').click();
  fill(h, h.$('.bk-name-input'), 'Ink');
  const [light, dark] = h.$$('.bk-value-input');
  fill(h, light, '#111111');
  fill(h, dark, '#EEEEEE');
  h.$('.bk-add').click();
  assert.strictEqual(h.$$('.bk-row').length, 2);
  h.$('.bk-create').click();
  const m = h.last('addResources');
  assert.strictEqual(m.kind, 'color');
  assert.strictEqual(m.items.length, 3);
});

test('a bad name or value is explained and nothing is added', () => {
  const h = boot();
  open(h);
  addOne(h, '9Bad', '#2D6CDF');
  assert.ok(h.$('.bk-warn').textContent.includes('name'));
  addOne(h, 'Ok', 'notacolor123');
  assert.ok(h.$('.bk-warn').textContent.includes('not a color'));
  assert.strictEqual(h.$$('.bk-row').length, 0);
  assert.strictEqual(h.$('.bk-create').disabled, true);
  addOne(h, 'Ok', '#2D6CDF');
  addOne(h, 'Ok', '#FFFFFF');
  assert.ok(h.$('.bk-warn').textContent.includes('already on the list'));
  assert.strictEqual(h.$$('.bk-row').length, 1);
});

test('a name that is taken is refused, and a pair is refused when one of its themes is taken', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [{ key: 'Card', kind: 'brush', value: '#fff', source: 'App.axaml', themes: { Light: { value: '#fff' } } }, { key: 'Plain', kind: 'brush', value: '#000', source: 'App.axaml' }] } }));
  open(h);
  addOne(h, 'Plain', '#123456');
  assert.ok(h.$('.bk-warn').textContent.includes('already a resource'));
  h.$$('.bk-mode').find((b) => b.dataset.value === 'both').click();
  fill(h, h.$('.bk-name-input'), 'Card');
  const [light, dark] = h.$$('.bk-value-input');
  fill(h, light, '#111111');
  fill(h, dark, '#EEEEEE');
  h.$('.bk-add').click();
  assert.ok(h.$('.bk-warn').textContent.includes('already has a Light value'));
});

test('a color with no name is named after its value, and a row can be edited or removed', () => {
  const h = boot();
  open(h);
  addOne(h, '', '#FF0000');
  assert.ok(/Brush/.test(h.$('.bk-name').textContent), h.$('.bk-name').textContent);
  h.$('.bk-edit').click();
  assert.strictEqual(h.$$('.bk-row').length, 0, 'taken back into the form');
  assert.strictEqual(h.$('.bk-value-input').value, '#FF0000');
  h.$('.bk-add').click();
  h.$('.bk-del').click();
  assert.strictEqual(h.$$('.bk-row').length, 0);
  assert.strictEqual(h.$('.bk-create').disabled, true);
});

test('a pasted list adds to the same list and skips what cannot be used', () => {
  const h = boot();
  open(h);
  const area = h.$('.bk-text');
  area.value = 'Primary #2D6CDF\nBroken notacolor123\n--accent-soft: #6AA9FF;';
  h.$('.bk-add-pasted').click();
  assert.deepStrictEqual(h.$$('.bk-row .bk-name').map((e) => e.textContent), ['Primary', 'AccentSoft']);
  assert.ok(h.$('.bk-warn').textContent.includes('Skipped'));
});

test('names already used are skipped, unless the other theme is free', () => {
  const h = boot();
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [{ key: 'Card', kind: 'brush', value: '#fff', source: 'App.axaml', themes: { Light: { value: '#fff' } } }, { key: 'Plain', kind: 'brush', value: '#000', source: 'App.axaml' }] } }));
  assert.strictEqual(h.d.parseBulkList('Card #000', 'brush', '')[0].problem, 'Already a resource');
  assert.strictEqual(h.d.parseBulkList('Card #000', 'brush', 'Dark')[0].problem, '');
  assert.strictEqual(h.d.parseBulkList('Card #000', 'brush', 'Light')[0].problem, 'Already has a Light value');
  assert.strictEqual(h.d.parseBulkList('Plain #fff', 'brush', 'Dark')[0].problem, 'Already a resource', 'a plain resource of that name is in the way');
});
