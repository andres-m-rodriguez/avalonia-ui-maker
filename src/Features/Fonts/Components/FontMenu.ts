/* FontMenu: project and system fonts to pick from.
 * Starting point only: the logic still lives in ui/designer.js (openFontMenu) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface FontMenuProps {
  class?: string;
}

export function FontMenu(p: FontMenuProps = {}): HTMLElement {
  return h('div', { class: cx('fonts-font-menu', p.class), role: 'menu', 'aria-label': 'Font' });
}
