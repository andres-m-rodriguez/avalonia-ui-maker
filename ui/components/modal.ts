/* Modal: a dialog shell to put other components in. */
import './modal.css';
import { h, cx, define, uid, type Child } from './core';
import { Button, IconButton } from './button';
import { Field } from './layout';
import { TextInput, Select } from './inputs';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalProps {
  title?: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Usually Buttons, right aligned. */
  footer?: Child;
  /** true (default): Escape, the close button and a click on the backdrop close it. */
  dismissible?: boolean;
  onClose?: () => void;
  /** Draw it in place without a backdrop, for the gallery. */
  inline?: boolean;
  class?: string;
}

/** The backdrop element a Modal returns. */
export type ModalElement = HTMLDivElement & {
  dialog: HTMLDivElement;
  /** Adds it to the page (default: document.body), moves focus into it and keeps Tab inside. */
  open(parent?: HTMLElement): ModalElement;
  /** Removes it, gives focus back and calls onClose. */
  close(): void;
};

/**
 * A dialog shell. Children are the body.
 *
 *   const m = Modal({ title: 'New class', footer: [Button({ label: 'Cancel', onClick: () => m.close() })] }, form);
 *   m.open();
 */
const ModalComponent = define<ModalProps>('Modal', {
  description: 'A dialog shell with a title, a body of any components, and a footer of actions. Traps focus while open.',
  create(p, children) {
    const dismissible = p.dismissible !== false;
    const titleId = uid('modal-title');
    const subId = uid('modal-sub');
    let lastFocus: Element | null = null;
    const close = () => {
      if (!back.isConnected) return;
      back.remove();
      if (lastFocus instanceof HTMLElement && lastFocus.isConnected) lastFocus.focus();
      if (p.onClose) p.onClose();
    };
    const footer = p.footer == null ? [] : [p.footer].flat();
    const dialog = h('div', {
      class: cx('ui-modal', 'ui-modal-' + (p.size || 'md'), p.class),
      role: 'dialog',
      'aria-modal': p.inline ? null : 'true',
      'aria-labelledby': p.title != null ? titleId : null,
      'aria-describedby': p.subtitle != null ? subId : null,
      tabIndex: -1,
    },
    h('div', { class: 'ui-modal-head' },
      h('div', { class: 'ui-modal-titles' },
        p.title != null ? h('h2', { class: 'ui-modal-title', id: titleId }, p.title) : null,
        p.subtitle != null ? h('p', { class: 'ui-modal-sub', id: subId }, p.subtitle) : null),
      dismissible ? IconButton({ icon: 'close', label: 'Close', size: 'sm', class: 'ui-modal-close', onClick: () => close() }) : null),
    h('div', { class: 'ui-modal-body' }, children),
    footer.length ? h('div', { class: 'ui-modal-foot' }, footer) : null);

    const back = h('div', { class: cx('ui-modal-backdrop', p.inline && 'is-inline') }, dialog) as ModalElement;
    back.addEventListener('mousedown', (e) => { if (dismissible && e.target === back && !p.inline) close(); });
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && dismissible) { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.closest('[hidden]'));
      if (!items.length) { e.preventDefault(); dialog.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    back.dialog = dialog;
    back.close = close;
    back.open = (parent) => {
      lastFocus = document.activeElement;
      (parent || document.body).appendChild(back);
      // the first field, else the first action that is not the close button, else the dialog itself
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const target = items.find((x) => x.matches('input, select, textarea')) || items.find((x) => !x.classList.contains('ui-modal-close')) || dialog;
      target.focus();
      return back;
    };
    return back;
  },
  states: {},
  examples: [
    {
      label: 'Form in a modal',
      props: () => ({ inline: true, title: 'New styled class', subtitle: 'A class sets the look of every control that has it.', footer: [Button({ label: 'Cancel' }), Button({ label: 'Create class', variant: 'primary' })] }),
      children: () => [
        Field({ label: 'Control' }, Select({ options: ['Button', 'TextBox', 'ComboBox'], value: 'Button' })),
        Field({ label: 'Class name', hint: 'Letters and digits, such as Primary.' }, TextInput({ value: 'Primary' })),
      ],
    },
  ],
});

export const Modal = (props?: ModalProps, ...children: Child[]): ModalElement => ModalComponent(props, ...children) as ModalElement;
