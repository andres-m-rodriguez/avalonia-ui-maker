/* StatePopover: adds a state to the component.
 * Starting point only: the logic still lives in ui/designer.js (openCompStatePop) and moves here when it is reworked. */
import { h, cx } from '../../../ui/components';

export interface StatePopoverProps {
  class?: string;
}

export function StatePopover(p: StatePopoverProps = {}): HTMLElement {
  return h('div', { class: cx('components-state-popover', p.class), role: 'dialog', 'aria-label': 'New state' });
}
