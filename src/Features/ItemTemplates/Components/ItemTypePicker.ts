/* ItemTypePicker: picks the class the items of a list are.
 * Starting point only: the logic still lives in ui/designer.js (setItemType) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ItemTypePickerProps {
  class?: string;
}

export function ItemTypePicker(p: ItemTypePickerProps = {}): HTMLElement {
  return h('div', { class: cx('item-templates-item-type-picker', p.class), role: 'menu', 'aria-label': 'Item type' });
}
