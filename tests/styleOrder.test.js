// Reordering the setters of a style rule: the pure function, the backend request, and the class studio drag.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { reorderSetters } = require('../out/axaml/reorderSetters');
const { applyEdits } = require('../out/axaml/edit');
const { parseAxaml } = require('../out/axaml/parser');
const { TsBackend } = require('../out/Features/Common/Backend/tsBackend');
const { boot } = require('./designerHarness');
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, m);

const FILE = `<Styles xmlns="https://github.com/avaloniaui">
    <Style Selector="Button.primary">
        <Setter Property="Background" Value="#2F6FED" />
        <!-- the edge -->
        <Setter Property="BorderBrush" Value="#FFFFFF" />

        <Setter Property="CornerRadius" Value="8" />
    </Style>
    <Style Selector="Button.primary:pointerover">
        <Setter Property="Background" Value="#4a8cff" />
        <Setter Property="Opacity" Value="0.9" />
    </Style>
</Styles>`;

const reorder = (text, selector, order) => {
  const edits = reorderSetters(text, selector, order);
  return edits === null ? null : applyEdits(text, edits);
};
const propsOf = (text, selector) => {
  const style = parseAxaml(text).root.children.find((c) => c.attrs.some((a) => a.name === 'Selector' && a.value === selector));
  return style.children.map((c) => c.attrs.find((a) => a.name === 'Property').value);
};

test('a setter moves up above the one before it', () => {
  const out = reorder(FILE, 'Button.primary', ['BorderBrush', 'Background', 'CornerRadius']);
  eq(propsOf(out, 'Button.primary'), ['BorderBrush', 'Background', 'CornerRadius']);
  assert.ok(out.includes('        <Setter Property="BorderBrush" Value="#FFFFFF" />\n        <!-- the edge -->'), 'indent kept');
});

test('a setter moves down past the ones after it', () => {
  const out = reorder(FILE, 'Button.primary', ['BorderBrush', 'CornerRadius', 'Background']);
  eq(propsOf(out, 'Button.primary'), ['BorderBrush', 'CornerRadius', 'Background']);
});

test('comments and blank lines stay where they are', () => {
  const out = reorder(FILE, 'Button.primary', ['CornerRadius', 'BorderBrush', 'Background']);
  eq(propsOf(out, 'Button.primary'), ['CornerRadius', 'BorderBrush', 'Background']);
  assert.ok(out.includes('<!-- the edge -->'));
  assert.strictEqual(out.split('\n').length, FILE.split('\n').length, 'same lines');
  assert.ok(/\/>\n\n\s+<Setter/.test(out), 'the blank line stays');
  assert.strictEqual(parseAxaml(out).errors.length, 0);
});

test('the same order gives no edits', () => {
  eq(reorderSetters(FILE, 'Button.primary', ['Background', 'BorderBrush', 'CornerRadius']), []);
});

test('a selector that is not in the file gives null', () => {
  assert.strictEqual(reorderSetters(FILE, 'Button.ghost', ['Background']), null);
  assert.strictEqual(reorderSetters('<Styles><Style', 'Button.primary', []), null);
});

test('properties not in the order keep their order after the named ones', () => {
  const out = reorder(FILE, 'Button.primary', ['CornerRadius']);
  eq(propsOf(out, 'Button.primary'), ['CornerRadius', 'Background', 'BorderBrush']);
  const same = reorder(FILE, 'Button.primary', ['Nope']);
  eq(propsOf(same, 'Button.primary'), ['Background', 'BorderBrush', 'CornerRadius']);
});

test('a state rule is reordered on its own', () => {
  const out = reorder(FILE, 'Button.primary:pointerover', ['Opacity', 'Background']);
  eq(propsOf(out, 'Button.primary:pointerover'), ['Opacity', 'Background']);
  eq(propsOf(out, 'Button.primary'), ['Background', 'BorderBrush', 'CornerRadius'], 'the normal rule is untouched');
});

// ------------------------------------------------------------------ backend

function project(axaml) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avmk-order-'));
  fs.writeFileSync(path.join(dir, 'Demo.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Avalonia" Version="12.0.0" /></ItemGroup></Project>');
  const styles = path.join(dir, 'Styles.axaml');
  fs.writeFileSync(styles, axaml);
  const view = path.join(dir, 'MainWindow.axaml');
  fs.writeFileSync(view, '<Window xmlns="https://github.com/avaloniaui" />');
  return { dir, styles, view };
}

async function run(msg, axaml = FILE) {
  const p = project(axaml);
  const backend = new TsBackend();
  backend.syncDocument(p.styles, axaml);
  backend.syncDocument(p.view, '<Window xmlns="https://github.com/avaloniaui" />');
  const out = await backend.handle({ file: p.view, config: { autoSave: true, renameInCodeBehind: true, gridSize: 8 } }, msg);
  const edit = out.find((e) => e.kind === 'edit');
  return { out, text: edit ? applyEdits(axaml, edit.edits) : axaml, edit };
}

test('reorderStyle writes the new order of the rule to the file', async () => {
  const r = await run({ type: 'reorderStyle', source: 'Styles.axaml', selector: 'Button.primary', order: ['BorderBrush', 'Background', 'CornerRadius'] });
  assert.ok(r.edit, 'an edit was made');
  eq(propsOf(r.text, 'Button.primary'), ['BorderBrush', 'Background', 'CornerRadius']);
  assert.ok(r.out.some((e) => e.kind === 'refresh'), 'the UI refreshes');
});

test('reorderStyle on a state rule leaves the other rules alone', async () => {
  const r = await run({ type: 'reorderStyle', source: 'Styles.axaml', selector: 'Button.primary:pointerover', order: ['Opacity', 'Background'] });
  eq(propsOf(r.text, 'Button.primary:pointerover'), ['Opacity', 'Background']);
  eq(propsOf(r.text, 'Button.primary'), ['Background', 'BorderBrush', 'CornerRadius']);
});

test('reorderStyle with the same order, or an unknown rule, changes nothing', async () => {
  const same = await run({ type: 'reorderStyle', source: 'Styles.axaml', selector: 'Button.primary', order: ['Background', 'BorderBrush', 'CornerRadius'] });
  assert.ok(!same.edit);
  const none = await run({ type: 'reorderStyle', source: 'Styles.axaml', selector: 'Button.ghost', order: ['Background'] });
  assert.ok(!none.edit);
  assert.ok(none.out.some((e) => e.kind === 'toast'), 'says why');
});

// ------------------------------------------------------------------ the class studio

function openStudio() {
  const h = boot();
  h.doc('<Window><Button Content="Save" Classes="primary"/></Window>');
  h.window.dispatchEvent(new h.window.MessageEvent('message', { data: { type: 'resources', items: [
    { key: 'Button.primary', kind: 'style', value: '', source: 'Styles.axaml', setters: [{ property: 'Background', value: '#2F6FED' }, { property: 'BorderBrush', value: '#FFFFFF' }, { property: 'CornerRadius', value: '8' }] },
  ] } }));
  h.d.setSelection(['0']);
  h.$('#props-body .class-card .class-edit').click();
  assert.ok(h.$('.class-dialog'), 'the class studio opens');
  return h;
}
const rows = (h) => h.$$('.class-dialog .style-set:not(.class-pending)');
const names = (h) => rows(h).map((r) => r.querySelector('.style-prop').textContent);
const dnd = (h, el, type, y = 0) => {
  const ev = new h.window.Event(type, { bubbles: true, cancelable: true });
  Object.assign(ev, { dataTransfer: { effectAllowed: '', dropEffect: '', setData() {}, setDragImage() {} }, clientX: 0, clientY: y });
  el.dispatchEvent(ev);
};
const drag = (h, from, to, y) => {
  const r = rows(h);
  dnd(h, r[from].querySelector('.class-grip'), 'dragstart');
  dnd(h, r[to], 'dragover', y);
  dnd(h, r[to], 'drop', y);
};

test('dragging a row above another sends reorderStyle with the new order', () => {
  const h = openStudio();
  eq(names(h), ['Background', 'BorderBrush', 'CornerRadius']);
  drag(h, 1, 0, 0);
  eq(h.last('reorderStyle'), { type: 'reorderStyle', source: 'Styles.axaml', selector: 'Button.primary', order: ['BorderBrush', 'Background', 'CornerRadius'] });
});

test('dragging a row below another sends the order with it after', () => {
  const h = openStudio();
  drag(h, 0, 2, 5);
  eq(h.last('reorderStyle').order, ['BorderBrush', 'CornerRadius', 'Background']);
});

test('a drop that leaves the order as it was sends nothing', () => {
  const h = openStudio();
  drag(h, 0, 0, 0);
  drag(h, 1, 0, 5);
  drag(h, 0, 1, 0);
  assert.strictEqual(h.all('reorderStyle').length, 0);
});

test('the grip moves a row with Alt+Up and Alt+Down, and is labelled', () => {
  const h = openStudio();
  const grip = (i) => rows(h)[i].querySelector('.class-grip');
  assert.ok(/Move BorderBrush/.test(grip(1).getAttribute('aria-label')), 'labelled');
  assert.strictEqual(grip(1).tagName, 'BUTTON', 'focusable');
  const key = (el, k, alt = true) => el.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: k, altKey: alt, bubbles: true, cancelable: true }));
  key(grip(1), 'ArrowUp');
  eq(h.last('reorderStyle').order, ['BorderBrush', 'Background', 'CornerRadius']);
  key(grip(0), 'ArrowDown');
  eq(h.last('reorderStyle').order, ['BorderBrush', 'Background', 'CornerRadius'], 'down from the first row');
  const n = h.all('reorderStyle').length;
  key(grip(0), 'ArrowUp');
  key(grip(2), 'ArrowDown');
  key(grip(1), 'ArrowUp', false);
  assert.strictEqual(h.all('reorderStyle').length, n, 'the ends and a plain arrow send nothing');
});
