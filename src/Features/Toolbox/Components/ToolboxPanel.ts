/* ToolboxPanel: the controls to drag onto the canvas, by section.
 * Starting point only: the logic still lives in ui/designer.js (buildToolbox) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ToolboxPanelProps {
  class?: string;
}

export function ToolboxPanel(p: ToolboxPanelProps = {}): HTMLElement {
  return h('section', { class: cx('toolbox-panel', p.class), 'aria-label': 'Toolbox' });
}
