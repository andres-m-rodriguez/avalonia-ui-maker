/* ControlsTreePanel: the controls of the file as a tree.
 * Starting point only: the logic still lives in ui/designer.js (buildTree) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ControlsTreePanelProps {
  class?: string;
}

export function ControlsTreePanel(p: ControlsTreePanelProps = {}): HTMLElement {
  return h('section', { class: cx('controls-tree-panel', p.class), 'aria-label': 'Controls' });
}
