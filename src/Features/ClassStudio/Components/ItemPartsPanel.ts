/* ItemPartsPanel: the Dropdown of a ComboBox class or the Items of a ListBox class, with their parts.
 * Starting point only: the logic still lives in ui/designer.js (drawClassDialog (ITEM_PARTS)) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ItemPartsPanelProps {
  class?: string;
}

export function ItemPartsPanel(p: ItemPartsPanelProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-item-parts-panel', p.class), 'aria-label': 'Items' });
}
