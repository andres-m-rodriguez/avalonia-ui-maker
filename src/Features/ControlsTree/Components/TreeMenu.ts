/* TreeMenu: right click on a row of the tree.
 * Starting point only: the logic still lives in ui/designer.js (showTreeMenu) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface TreeMenuProps {
  class?: string;
}

export function TreeMenu(p: TreeMenuProps = {}): HTMLElement {
  return h('div', { class: cx('controls-tree-tree-menu', p.class), role: 'menu', 'aria-label': 'Control actions' });
}
