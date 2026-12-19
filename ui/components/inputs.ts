/* TextInput and Select. The wrapper draws the box and carries the value. */
import './inputs.css';
import { h, cx, icon, define, uid, isIconName, type Child } from './core';

/** A wrapper element whose value, control and focus() reach the control inside. */
export type ValueElement<C extends HTMLInputElement | HTMLSelectElement> = HTMLDivElement & { value: string; control: C };

function exposeValue<C extends HTMLInputElement | HTMLSelectElement>(wrap: HTMLDivElement, control: C): ValueElement<C> {
  const w = wrap as ValueElement<C>;
  w.control = control;
  Object.defineProperty(w, 'value', { get: () => control.value, set: (v: string) => { control.value = v; }, configurable: true });
  w.focus = () => control.focus();
  return w;
}

export interface TextInputProps {
  value?: string | number;
  placeholder?: string;
  type?: 'text' | 'number' | 'search';
  /** Text, an icon name or a node, inside the box. */
  prefix?: Child;
  suffix?: Child;
  /** A code face, for values like 8,4. */
  mono?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  id?: string;
  /** For screen readers when no Field is around it. */
  label?: string;
  class?: string;
  onInput?: (value: string, e: Event) => void;
  onChange?: (value: string, e: Event) => void;
  onEnter?: (value: string) => void;
}

/** A one line text box. */
export const TextInput = define<TextInputProps>('TextInput', {
  description: 'A one line text box, with an optional prefix or suffix such as an icon or a unit.',
  create(p) {
    const affix = (x: Child, cls: string) => (x == null ? null : h('span', { class: cls }, isIconName(x) ? icon(x, 14) : x));
    const input: HTMLInputElement = h('input', {
      class: 'ui-input-control',
      id: p.id || uid('input'),
      type: p.type || 'text',
      value: p.value == null ? '' : String(p.value),
      placeholder: p.placeholder,
      disabled: !!p.disabled,
      readOnly: !!p.readOnly,
      'aria-label': p.label,
      'aria-invalid': p.invalid ? 'true' : null,
      spellcheck: 'false',
      onInput: p.onInput ? (e: Event) => p.onInput!(input.value, e) : null,
      onChange: p.onChange ? (e: Event) => p.onChange!(input.value, e) : null,
      onKeydown: p.onEnter ? (e: KeyboardEvent) => { if (e.key === 'Enter') p.onEnter!(input.value); } : null,
    });
    const wrap = h('div', {
      class: cx('ui-input', p.mono && 'ui-mono', p.invalid && 'is-invalid', p.disabled && 'is-disabled', p.readOnly && 'is-readonly', p.class),
    }, affix(p.prefix, 'ui-input-prefix'), input, affix(p.suffix, 'ui-input-suffix'));
    return exposeValue(wrap, input);
  },
  states: { hover: 'force', focus: 'force', invalid: { invalid: true }, disabled: { disabled: true }, readonly: { readOnly: true } },
  examples: [
    { label: 'Plain', props: { placeholder: 'Class name', label: 'Class name' } },
    { label: 'With value', props: { value: 'PrimaryButton', label: 'Name' } },
    { label: 'Prefix icon', props: { prefix: 'search', placeholder: 'Search properties', type: 'search', label: 'Search' } },
    { label: 'Unit suffix, mono', props: { value: '8,4', suffix: 'px', mono: true, label: 'Padding' } },
  ],
});

export interface SelectOption { value: string | number; label?: string; disabled?: boolean }

export interface SelectProps {
  options?: (string | SelectOption)[];
  value?: string | number;
  /** An empty first choice. */
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  label?: string;
  class?: string;
  onChange?: (value: string, e: Event) => void;
}

/** A closed list of choices. */
export const Select = define<SelectProps>('Select', {
  description: 'A closed list of choices, drawn like the text input.',
  create(p) {
    const opts: SelectOption[] = (p.options || []).map((o) => (typeof o === 'object' ? o : { value: o, label: o }));
    const sel: HTMLSelectElement = h('select', {
      class: 'ui-select-control',
      id: p.id || uid('select'),
      disabled: !!p.disabled,
      'aria-label': p.label,
      'aria-invalid': p.invalid ? 'true' : null,
      onChange: p.onChange ? (e: Event) => p.onChange!(sel.value, e) : null,
    },
    p.placeholder != null ? h('option', { value: '' }, p.placeholder) : null,
    opts.map((o) => h('option', { value: String(o.value), disabled: !!o.disabled }, o.label ?? String(o.value))));
    sel.value = p.value == null ? '' : String(p.value);
    const wrap = h('div', { class: cx('ui-select', p.invalid && 'is-invalid', p.disabled && 'is-disabled', p.class) }, sel, h('span', { class: 'ui-select-arrow' }, icon('chevronDown', 14)));
    return exposeValue(wrap, sel);
  },
  states: { hover: 'force', focus: 'force', invalid: { invalid: true }, disabled: { disabled: true } },
  examples: [
    { label: 'Plain', props: { options: ['Normal', 'Medium', 'SemiBold', 'Bold'], value: 'SemiBold', label: 'Weight' } },
    { label: 'Placeholder', props: { options: ['Left', 'Center', 'Right', 'Stretch'], placeholder: 'Choose alignment', label: 'Alignment' } },
  ],
});
