/* PageMenu: open, duplicate or rename a page.
 * Starting point only: the logic still lives in ui/designer.js (showPageMenu) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface PageMenuProps {
  class?: string;
}

export function PageMenu(p: PageMenuProps = {}): HTMLElement {
  return h('div', { class: cx('pages-page-menu', p.class), role: 'menu', 'aria-label': 'Page actions' });
}
