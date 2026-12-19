/* PageBar: the tabs of the project's pages and the + button.
 * Starting point only: the logic still lives in ui/designer.js (buildPageBar) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface PageBarProps {
  class?: string;
}

export function PageBar(p: PageBarProps = {}): HTMLElement {
  return h('div', { class: cx('pages-page-bar', p.class), role: 'toolbar', 'aria-label': 'Pages' });
}
