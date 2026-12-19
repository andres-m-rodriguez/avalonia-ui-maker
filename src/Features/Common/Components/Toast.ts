/* Toast: A short message at the bottom of the designer.
 * Starting point only: the logic still lives in ui/designer.js (toast) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ToastProps {
  class?: string;
}

export function Toast(p: ToastProps = {}): HTMLElement {
  return h('div', { class: cx('common-toast', p.class), 'aria-hidden': 'true' });
}
