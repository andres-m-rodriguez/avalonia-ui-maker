/* Button and IconButton. */
import './button.css';
import { h, cx, icon, define, type IconRef } from './core';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type Size = 'md' | 'sm';

export interface ButtonProps {
  label?: string;
  variant?: ButtonVariant;
  size?: Size;
  icon?: IconRef;
  iconAfter?: IconRef;
  disabled?: boolean;
  /** Busy: disabled with a spinner. */
  loading?: boolean;
  /** Full width. */
  block?: boolean;
  title?: string;
  type?: 'button' | 'submit' | 'reset';
  class?: string;
  onClick?: (e: MouseEvent) => void;
}

/** A text button. Children, when given, replace label. */
export const Button = define<ButtonProps>('Button', {
  description: 'A text button. Primary for the main action of a view, secondary for the rest, ghost inside dense rows, danger for removing things.',
  create(p, children) {
    const busy = !!p.loading;
    const iconSize = p.size === 'sm' ? 14 : 16;
    return h('button', {
      type: p.type || 'button',
      class: cx('ui-btn', 'ui-btn-' + (p.variant || 'secondary'), p.size === 'sm' && 'ui-btn-sm', p.block && 'ui-btn-block', busy && 'is-loading', p.class),
      disabled: !!p.disabled || busy,
      title: p.title,
      'aria-busy': busy ? 'true' : null,
      onClick: p.onClick,
    },
    busy ? h('span', { class: 'ui-spinner', 'aria-hidden': 'true' }) : p.icon ? icon(p.icon, iconSize) : null,
    children.length ? children : p.label != null ? h('span', { class: 'ui-btn-label' }, p.label) : null,
    p.iconAfter ? icon(p.iconAfter, iconSize) : null);
  },
  states: { hover: 'force', pressed: 'force', focus: 'force', disabled: { disabled: true }, loading: { loading: true } },
  examples: [
    { label: 'Primary', props: { label: 'Create class', variant: 'primary' } },
    { label: 'Secondary', props: { label: 'Cancel' } },
    { label: 'Ghost', props: { label: 'Add property', variant: 'ghost', icon: 'plus' } },
    { label: 'Danger', props: { label: 'Delete', variant: 'danger', icon: 'trash' } },
    { label: 'Small', props: { label: 'Apply', size: 'sm', variant: 'primary' } },
  ],
});

export interface IconButtonProps {
  icon: IconRef;
  /** Read by screen readers and shown as the tooltip. */
  label: string;
  variant?: 'ghost' | 'secondary';
  size?: Size;
  /** A toggle that is on (sets aria-pressed); leave undefined for a plain button. */
  selected?: boolean;
  disabled?: boolean;
  class?: string;
  onClick?: (e: MouseEvent) => void;
}

/** A square button with only an icon. */
export const IconButton = define<IconButtonProps>('IconButton', {
  description: 'A square button with only an icon, for toolbars and row actions. Always has a label for screen readers.',
  create(p) {
    return h('button', {
      type: 'button',
      class: cx('ui-ibtn', 'ui-btn-' + (p.variant || 'ghost'), p.size === 'sm' && 'ui-ibtn-sm', p.class),
      'aria-label': p.label,
      title: p.label,
      'aria-pressed': p.selected === undefined ? null : String(!!p.selected),
      disabled: !!p.disabled,
      onClick: p.onClick,
    }, icon(p.icon, p.size === 'sm' ? 14 : 16));
  },
  states: { hover: 'force', pressed: 'force', focus: 'force', selected: { selected: true }, disabled: { disabled: true } },
  examples: [
    { label: 'Ghost', props: { icon: 'edit', label: 'Edit' } },
    { label: 'Secondary', props: { icon: 'plus', label: 'Add', variant: 'secondary' } },
    { label: 'Small', props: { icon: 'close', label: 'Close', size: 'sm' } },
  ],
});
