/* Field, Section and Badge: the pieces panels are laid out with. */
import './layout.css';
import { h, cx, icon, define, uid, type Child } from './core';
import { IconButton } from './button';
import { TextInput, Select } from './inputs';

export interface FieldProps {
  label?: string;
  /** Help under the control. */
  hint?: string;
  /** Replaces the hint and marks the control invalid. */
  error?: string;
  required?: boolean;
  /** stack: label above (default); row: label beside, as in a property grid. */
  layout?: 'stack' | 'row';
  class?: string;
}

/** A label, a control (the children) and its help or error text, linked for screen readers. */
export const Field = define<FieldProps>('Field', {
  description: 'A label, a control and its help or error text. Links them for screen readers.',
  create(p, children) {
    const body = h('div', { class: 'ui-field-control' }, children);
    const control = body.querySelector<HTMLElement>('input, select, textarea, button');
    const labelId = uid('label');
    const noteId = uid('note');
    if (control) {
      if (!control.id) control.id = uid('control');
      if (p.hint || p.error) control.setAttribute('aria-describedby', noteId);
      if (p.error) {
        control.setAttribute('aria-invalid', 'true');
        control.closest('.ui-input, .ui-select')?.classList.add('is-invalid');
      }
      if (p.required) control.setAttribute('aria-required', 'true');
      if (control.tagName === 'BUTTON') control.setAttribute('aria-labelledby', labelId);
    }
    const note = p.error || p.hint;
    return h('div', { class: cx('ui-field', p.layout === 'row' && 'ui-field-row', p.error && 'is-invalid', p.class) },
      p.label != null ? h('label', { class: 'ui-field-label', id: labelId, htmlFor: control ? control.id : null }, p.label, p.required ? h('span', { class: 'ui-field-req', 'aria-hidden': 'true' }, ' *') : null) : null,
      h('div', { class: 'ui-field-main' }, body,
        note ? h('div', { class: cx('ui-field-note', p.error && 'is-error'), id: noteId, role: p.error ? 'alert' : null }, p.error ? icon('warning', 12) : null, note) : null));
  },
  states: { error: { error: 'Use letters and digits only.' } },
  examples: [
    { label: 'Stacked, with hint', props: { label: 'Class name', hint: 'Used as Classes="name" in AXAML.' }, children: () => [TextInput({ value: 'Primary' })] },
    { label: 'Row', props: { label: 'Weight', layout: 'row' }, children: () => [Select({ options: ['Normal', 'SemiBold', 'Bold'], value: 'Normal' })] },
  ],
});

export interface SectionProps {
  title?: string;
  description?: string;
  /** Shown at the right of the title. */
  actions?: Child;
  collapsible?: boolean;
  collapsed?: boolean;
  class?: string;
  onToggle?: (collapsed: boolean) => void;
}

/** A titled group inside a panel. */
export const Section = define<SectionProps>('Section', {
  description: 'A titled group inside a panel, optionally collapsible.',
  create(p, children) {
    let shut = !!p.collapsed;
    const bodyId = uid('section');
    const head = p.collapsible
      ? h('button', { type: 'button', class: 'ui-section-head ui-section-toggle', 'aria-expanded': String(!shut), 'aria-controls': bodyId }, icon('chevronRight', 14), h('span', { class: 'ui-section-title' }, p.title))
      : h('div', { class: 'ui-section-head' }, h('span', { class: 'ui-section-title' }, p.title));
    const body = h('div', { class: 'ui-section-body', id: bodyId, hidden: shut }, p.description ? h('p', { class: 'ui-section-desc' }, p.description) : null, children);
    const root = h('section', { class: cx('ui-section', shut && 'is-collapsed', p.class) },
      h('div', { class: 'ui-section-bar' }, head, p.actions ? h('div', { class: 'ui-section-actions' }, p.actions) : null), body);
    if (p.collapsible) head.addEventListener('click', () => {
      shut = !shut;
      head.setAttribute('aria-expanded', String(!shut));
      body.hidden = shut;
      root.classList.toggle('is-collapsed', shut);
      if (p.onToggle) p.onToggle(shut);
    });
    return root;
  },
  forceTarget: (el) => el.querySelector<HTMLElement>('.ui-section-head') || el,
  states: { collapsed: { collapsible: true, collapsed: true } },
  examples: [
    { label: 'Plain', props: { title: 'Layout' }, children: ['Width, height and margin.'] },
    { label: 'Collapsible, with action', props: () => ({ title: 'Brush', collapsible: true, actions: IconButton({ icon: 'plus', label: 'Add', size: 'sm' }) }), children: ['Background and border colors.'] },
  ],
});

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
export interface BadgeProps { label?: string; tone?: BadgeTone; class?: string }

/** A small label for counts and status. */
export const Badge = define<BadgeProps>('Badge', {
  description: 'A small label for counts and status, such as "3 values" or "Recording".',
  create(p, children) {
    return h('span', { class: cx('ui-badge', 'ui-badge-' + (p.tone || 'neutral'), p.class) }, children.length ? children : p.label);
  },
  states: {},
  examples: (['neutral', 'accent', 'success', 'warning', 'danger'] as BadgeTone[]).map((tone) => ({ label: tone[0].toUpperCase() + tone.slice(1), props: { tone, label: tone === 'neutral' ? '3 values' : tone } })),
});
