/* DataItemForm: the fields of one data item, by the item class's members.
 * Starting point only: the logic still lives in ui/designer.js (the data item form) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface DataItemFormProps {
  class?: string;
}

export function DataItemForm(p: DataItemFormProps = {}): HTMLElement {
  return h('section', { class: cx('design-data-data-item-form', p.class), 'aria-label': 'Data item' });
}
