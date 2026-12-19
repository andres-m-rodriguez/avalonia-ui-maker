/* EnumFillMenu: fills a list with the values of a project enum.
 * Starting point only: the logic still lives in ui/designer.js (fillWithEnum) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface EnumFillMenuProps {
  class?: string;
}

export function EnumFillMenu(p: EnumFillMenuProps = {}): HTMLElement {
  return h('div', { class: cx('list-resources-enum-fill-menu', p.class), role: 'menu', 'aria-label': 'Choose from enum values' });
}
