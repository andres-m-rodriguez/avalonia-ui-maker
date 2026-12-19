/* AddMenu: the + menu: a property, an event handler or a control.
 * Starting point only: the logic still lives in ui/designer.js (showAddMenu) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface AddMenuProps {
  class?: string;
}

export function AddMenu(p: AddMenuProps = {}): HTMLElement {
  return h('div', { class: cx('properties-add-menu', p.class), role: 'menu', 'aria-label': 'Add' });
}
