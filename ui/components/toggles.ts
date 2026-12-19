/* Checkbox, Switch and Segmented: controls that hold an on/off or one-of-many value. */
import './toggles.css';
import { h, cx, icon, define, uid, type IconRef } from './core';

export interface CheckboxProps {
  label?: string;
  checked?: boolean;
  /** A mixed value, such as a group partly checked. */
  indeterminate?: boolean;
  disabled?: boolean;
  class?: string;
  onChange?: (checked: boolean, e: Event) => void;
}

/** A box to tick. The returned label has checked; its own control property is the input. */
export const Checkbox = define<CheckboxProps>('Checkbox', {
  description: 'A box to tick, for options that are independent of each other.',
  create(p) {
    const input: HTMLInputElement = h('input', { type: 'checkbox', class: 'ui-check-input', checked: !!p.checked, disabled: !!p.disabled, onChange: p.onChange ? (e: Event) => p.onChange!(input.checked, e) : null });
    input.indeterminate = !!p.indeterminate;
    const root = h('label', { class: cx('ui-check', p.disabled && 'is-disabled', p.class) },
      input,
      h('span', { class: 'ui-check-box', 'aria-hidden': 'true' }, icon('check', 12), icon('minus', 12)),
      p.label != null ? h('span', { class: 'ui-check-label' }, p.label) : null);
    Object.defineProperty(root, 'checked', { get: () => input.checked, set: (v: boolean) => { input.checked = !!v; }, configurable: true });
    return root;
  },
  states: { hover: 'force', focus: 'force', checked: { checked: true }, indeterminate: { indeterminate: true }, disabled: { disabled: true }, 'checked disabled': { checked: true, disabled: true } },
  examples: [{ label: 'With label', props: { label: 'Clip to bounds' } }],
});

export interface SwitchProps {
  label?: string;
  checked?: boolean;
  disabled?: boolean;
  class?: string;
  onChange?: (checked: boolean, e: Event) => void;
}

/** An on/off switch. The returned element has checked and control (the switch button). */
export const Switch = define<SwitchProps>('Switch', {
  description: 'An on/off switch for a setting that applies at once.',
  create(p) {
    let on = !!p.checked;
    const id = uid('switch');
    const btn = h('button', { type: 'button', role: 'switch', id, class: 'ui-switch-track', 'aria-checked': String(on), disabled: !!p.disabled },
      h('span', { class: 'ui-switch-thumb' }));
    const root = h('div', { class: cx('ui-switch', on && 'is-on', p.disabled && 'is-disabled', p.class) }, btn,
      p.label != null ? h('label', { class: 'ui-switch-label', htmlFor: id }, p.label) : null);
    const set = (v: boolean) => { on = !!v; btn.setAttribute('aria-checked', String(on)); root.classList.toggle('is-on', on); };
    btn.addEventListener('click', (e) => { set(!on); if (p.onChange) p.onChange(on, e); });
    Object.defineProperty(root, 'checked', { get: () => on, set, configurable: true });
    Object.defineProperty(root, 'control', { value: btn });
    return root;
  },
  states: { hover: 'force', focus: 'force', on: { checked: true }, disabled: { disabled: true }, 'on disabled': { checked: true, disabled: true } },
  examples: [{ label: 'With label', props: { label: 'Show spacing' } }],
});

export interface SegmentedOption { value: string; label?: string; icon?: IconRef; title?: string; disabled?: boolean }

export interface SegmentedProps {
  options?: (string | SegmentedOption)[];
  value?: string;
  /** Names the group for screen readers. */
  label?: string;
  size?: 'md' | 'sm';
  disabled?: boolean;
  class?: string;
  onChange?: (value: string, e: Event) => void;
}

/** A row of choices where exactly one is on. Arrow keys move the choice. The returned element has value. */
export const Segmented = define<SegmentedProps>('Segmented', {
  description: 'A row of choices where exactly one is on, such as Light and Dark, or the parts of a control.',
  create(p) {
    const opts: SegmentedOption[] = (p.options || []).map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
    let value = p.value === undefined && opts.length ? opts[0].value : p.value;
    const root = h('div', { class: cx('ui-seg', p.size === 'sm' && 'ui-seg-sm', p.disabled && 'is-disabled', p.class), role: 'radiogroup', 'aria-label': p.label });
    const buttons = opts.map((o) => h('button', {
      type: 'button',
      role: 'radio',
      class: 'ui-seg-opt',
      dataset: { value: o.value },
      title: o.title,
      disabled: !!(p.disabled || o.disabled),
      onClick: (e: Event) => choose(o.value, e),
    }, o.icon ? icon(o.icon, 14) : null, o.label != null ? h('span', null, o.label) : null));
    root.append(...buttons);
    function paint() {
      buttons.forEach((b, i) => {
        const on = opts[i].value === value;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
        b.classList.toggle('is-selected', on);
      });
      if (!buttons.some((b) => b.tabIndex === 0) && buttons[0]) buttons[0].tabIndex = 0;
    }
    function choose(v: string, e: Event) {
      if (v === value) return;
      value = v;
      paint();
      if (p.onChange) p.onChange(v, e);
    }
    root.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const live = opts.map((_, i) => i).filter((i) => !buttons[i].disabled);
      if (!live.length) return;
      const at = live.indexOf(opts.findIndex((o) => o.value === value));
      const next = live[(at + step + live.length) % live.length];
      choose(opts[next].value, e);
      buttons[next].focus();
    });
    paint();
    Object.defineProperty(root, 'value', { get: () => value, set: (v: string) => { value = v; paint(); }, configurable: true });
    return root;
  },
  forceTarget: (el) => el.querySelector<HTMLElement>('.ui-seg-opt:not(.is-selected)') || el,
  states: { hover: 'force', focus: 'force', disabled: { disabled: true } },
  examples: [
    { label: 'Text', props: { options: ['Normal', 'Hover', 'Pressed', 'Disabled'], value: 'Hover', label: 'State' } },
    { label: 'Small', props: { options: ['Light', 'Dark'], value: 'Light', size: 'sm', label: 'Theme' } },
  ],
});
