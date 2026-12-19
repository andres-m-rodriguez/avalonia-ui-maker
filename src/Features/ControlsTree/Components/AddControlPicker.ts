/* AddControlPicker: picks a control to add inside the chosen one.
 * Starting point only: the logic still lives in ui/designer.js (openAddPicker) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface AddControlPickerProps {
  class?: string;
}

export function AddControlPicker(p: AddControlPickerProps = {}): HTMLElement {
  return h('div', { class: cx('controls-tree-add-control-picker', p.class), role: 'dialog', 'aria-label': 'Add control' });
}
