// The designer UI's component kit (ui/components) and its gallery.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const OUT = path.join(__dirname, '..', 'out', 'ui');
const built = (f) => fs.readFileSync(path.join(OUT, f), 'utf8');
const KIT = built('kit.js');
const GALLERY = built('gallery.js');

function boot(withGallery) {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  // the gallery bundle has the kit inside it
  w.eval(withGallery ? GALLERY : KIT);
  return { w, doc: w.document, UI: w.DesignerUI };
}
const lazy = (v) => (typeof v === 'function' ? v() : v);
const key = (w, el, k, opts) => el.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts || {})));

test('kit: the bundle carries every component stylesheet, and the sources are TypeScript', () => {
  const src = path.join(__dirname, '..', 'ui', 'components');
  const css = built('kit.css');
  for (const f of fs.readdirSync(src).filter((n) => n.endsWith('.css'))) assert.ok(css.includes(f.replace('.css', '')), f + ' is in kit.css');
  assert.deepStrictEqual(fs.readdirSync(src).filter((n) => n.endsWith('.js')), [], 'no plain JS in ui/components');
});

test('kit: every component draws every example in every state', () => {
  const { UI } = boot();
  const names = [...UI.components.keys()];
  assert.deepStrictEqual(names.sort(), ['Badge', 'Button', 'Checkbox', 'Field', 'IconButton', 'Modal', 'Section', 'Segmented', 'Select', 'Switch', 'TextInput']);
  for (const name of names) {
    const def = UI.components.get(name);
    assert.ok(def.description, name + ' says what it is for');
    assert.ok(def.examples && def.examples.length, name + ' has examples');
    for (const ex of def.examples) {
      for (const state of ['default', ...Object.keys(def.states || {})]) {
        const el = UI.render(name, lazy(ex.props) || {}, lazy(ex.children) || [], state);
        assert.ok(el && el.nodeType === 1, `${name} ${ex.label} ${state}`);
        if (def.states[state] === 'force') {
          const target = def.forceTarget ? def.forceTarget(el) : el;
          assert.ok(target.classList.contains('is-' + state), `${name} is forced into ${state}`);
        }
      }
    }
  }
});

test('kit: every forced state and the main prop states have CSS', () => {
  const css = built('kit.css');
  for (const st of ['is-hover', 'is-pressed', 'is-focus', 'is-invalid', 'is-disabled', 'is-selected', 'is-on', 'is-loading', 'is-collapsed']) {
    assert.ok(css.includes('.' + st), st + ' is styled');
  }
  // the kit uses the theme tokens, not fixed colors, for text and surfaces
  assert.ok(!/(^|[;{\s])color:\s*#/m.test(css), 'text colors come from tokens');
});

test('h: classes, styles, events, properties and children', () => {
  const { UI, w } = boot();
  let clicks = 0;
  const e = UI.h('div', { class: ['a', { b: true, c: false }], style: { color: 'red' }, dataset: { k: '1' }, onClick: () => clicks++, 'aria-label': 'x', hidden: false, title: null },
    'text', 3, null, false, [UI.h('span', null, 'kid')]);
  assert.strictEqual(e.className, 'a b');
  assert.strictEqual(e.style.color, 'red');
  assert.strictEqual(e.dataset.k, '1');
  assert.strictEqual(e.getAttribute('aria-label'), 'x');
  assert.ok(!e.hasAttribute('title'));
  assert.strictEqual(e.textContent, 'text3kid');
  e.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  assert.strictEqual(clicks, 1);
  const i = UI.h('input', { value: 'v', disabled: true });
  assert.strictEqual(i.value, 'v');
  assert.strictEqual(i.disabled, true);
});

test('Button: variants, loading is busy and disabled, disabled does not click', () => {
  const { UI } = boot();
  let n = 0;
  const b = UI.Button({ label: 'Save', variant: 'primary', icon: 'check', onClick: () => n++ });
  assert.ok(b.classList.contains('ui-btn-primary'));
  assert.ok(b.querySelector('svg.ui-icon'));
  b.click();
  assert.strictEqual(n, 1);
  const busy = UI.Button({ label: 'Save', loading: true, onClick: () => n++ });
  assert.strictEqual(busy.disabled, true);
  assert.strictEqual(busy.getAttribute('aria-busy'), 'true');
  assert.ok(busy.querySelector('.ui-spinner'));
  busy.click();
  assert.strictEqual(n, 1);
  const ib = UI.IconButton({ icon: 'edit', label: 'Edit', selected: true });
  assert.strictEqual(ib.getAttribute('aria-label'), 'Edit');
  assert.strictEqual(ib.getAttribute('aria-pressed'), 'true');
});

test('TextInput and Select: value on the wrapper, callbacks, invalid', () => {
  const { UI, w } = boot();
  const got = [];
  const t = UI.TextInput({ value: 'a', onInput: (v) => got.push('in:' + v), onEnter: (v) => got.push('enter:' + v), invalid: true });
  assert.strictEqual(t.value, 'a');
  t.value = 'abc';
  t.control.dispatchEvent(new w.Event('input', { bubbles: true }));
  key(w, t.control, 'Enter');
  assert.deepStrictEqual(got, ['in:abc', 'enter:abc']);
  assert.ok(t.classList.contains('is-invalid'));
  assert.strictEqual(t.control.getAttribute('aria-invalid'), 'true');
  let picked = null;
  const s = UI.Select({ options: ['A', { value: 'B', label: 'Bee' }], value: 'B', placeholder: 'Pick', onChange: (v) => { picked = v; } });
  assert.strictEqual(s.value, 'B');
  assert.deepStrictEqual([...s.control.options].map((o) => o.textContent), ['Pick', 'A', 'Bee']);
  s.value = 'A';
  s.control.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.strictEqual(picked, 'A');
});

test('Checkbox, Switch and Segmented hold their value', () => {
  const { UI, w } = boot();
  const c = UI.Checkbox({ label: 'Clip', indeterminate: true });
  assert.strictEqual(c.control.indeterminate, true);
  let on = null;
  const sw = UI.Switch({ label: 'Spacing', onChange: (v) => { on = v; } });
  sw.control.click();
  assert.strictEqual(on, true);
  assert.strictEqual(sw.checked, true);
  assert.strictEqual(sw.control.getAttribute('aria-checked'), 'true');
  assert.ok(sw.classList.contains('is-on'));
  assert.strictEqual(sw.querySelector('label').htmlFor, sw.control.id);

  const seen = [];
  const seg = UI.Segmented({ options: ['A', { value: 'B', disabled: true }, 'C'], value: 'A', label: 'Pick', onChange: (v) => seen.push(v) });
  w.document.body.appendChild(seg);
  const opts = [...seg.querySelectorAll('.ui-seg-opt')];
  assert.deepStrictEqual(opts.map((o) => o.tabIndex), [0, -1, -1], 'one tab stop');
  key(w, opts[0], 'ArrowRight');
  assert.strictEqual(seg.value, 'C', 'arrow keys skip a disabled choice');
  assert.strictEqual(w.document.activeElement, opts[2]);
  key(w, opts[2], 'ArrowRight');
  opts[0].click();
  assert.deepStrictEqual(seen, ['C', 'A'], 'onChange on each change, not on a click of the current choice');
  assert.strictEqual(opts[0].getAttribute('aria-checked'), 'true');
});

test('Field links its label, hint and error to the control', () => {
  const { UI } = boot();
  const f = UI.Field({ label: 'Name', error: 'Required', required: true }, UI.TextInput({}));
  const input = f.querySelector('input');
  assert.strictEqual(f.querySelector('label').htmlFor, input.id);
  assert.strictEqual(input.getAttribute('aria-invalid'), 'true');
  assert.strictEqual(input.getAttribute('aria-required'), 'true');
  assert.strictEqual(f.querySelector('#' + input.getAttribute('aria-describedby')).textContent, 'Required');
  assert.ok(f.querySelector('.ui-input').classList.contains('is-invalid'));
});

test('Section collapses and says so', () => {
  const { UI } = boot();
  let shut = null;
  const s = UI.Section({ title: 'Brush', collapsible: true, onToggle: (v) => { shut = v; } }, 'body');
  const head = s.querySelector('.ui-section-toggle');
  head.click();
  assert.strictEqual(shut, true);
  assert.strictEqual(head.getAttribute('aria-expanded'), 'false');
  assert.strictEqual(s.querySelector('.ui-section-body').hidden, true);
});

test('Modal: opens with focus inside, keeps Tab inside, closes on Escape and gives focus back', () => {
  const { UI, w, doc } = boot();
  const opener = UI.Button({ label: 'Open' });
  doc.body.appendChild(opener);
  opener.focus();
  let closed = 0;
  const name = UI.TextInput({});
  const m = UI.Modal({ title: 'New class', subtitle: 'Sub', onClose: () => closed++, footer: [UI.Button({ label: 'Cancel' }), UI.Button({ label: 'Create', variant: 'primary' })] }, UI.Field({ label: 'Name' }, name));
  m.open();
  assert.ok(m.isConnected);
  const dialog = m.querySelector('[role="dialog"]');
  assert.strictEqual(dialog.getAttribute('aria-modal'), 'true');
  assert.strictEqual(doc.getElementById(dialog.getAttribute('aria-labelledby')).textContent, 'New class');
  assert.strictEqual(doc.activeElement, name.control, 'focus starts in the first field');
  const create = [...m.querySelectorAll('button')].find((b) => b.textContent === 'Create');
  create.focus();
  key(w, create, 'Tab');
  assert.ok(dialog.contains(doc.activeElement), 'Tab wraps to the start');
  key(w, doc.activeElement, 'Escape');
  assert.ok(!m.isConnected);
  assert.strictEqual(closed, 1);
  assert.strictEqual(doc.activeElement, opener);

  const fixed = UI.Modal({ title: 'Busy', dismissible: false });
  fixed.open();
  assert.ok(!fixed.querySelector('.ui-modal-close'), 'no close button');
  key(w, fixed, 'Escape');
  assert.ok(fixed.isConnected, 'Escape does not close it');
  fixed.close();
  assert.ok(!fixed.isConnected);
});

test('gallery: draws every component in every state', () => {
  const { w, UI } = boot(true);
  const root = w.__gallery;
  for (const [name, def] of UI.components) {
    const block = root.querySelector('#c-' + name);
    assert.ok(block, name + ' has a block');
    const per = 1 + Object.keys(def.states || {}).length;
    assert.strictEqual(block.querySelectorAll('.gal-cell').length, per * def.examples.length, name + ' cells');
  }
  assert.strictEqual(root.querySelectorAll('.gal-error').length, 0, 'nothing failed to draw');
  assert.ok(w.document.body.classList.contains('vscode-dark'), 'a browser starts dark');
});
