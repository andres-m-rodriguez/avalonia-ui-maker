/* TreeRow: one control in the tree.
 * Starting point only: the logic still lives in ui/designer.js (buildTree) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface TreeRowProps {
  class?: string;
}

export function TreeRow(p: TreeRowProps = {}): HTMLElement {
  return h('div', { class: cx('controls-tree-tree-row', p.class) });
}
