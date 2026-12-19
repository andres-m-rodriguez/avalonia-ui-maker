/* ToolItem: one control in the toolbox.
 * Starting point only: the logic still lives in ui/designer.js (buildToolbox) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ToolItemProps {
  class?: string;
}

export function ToolItem(p: ToolItemProps = {}): HTMLElement {
  return h('div', { class: cx('toolbox-tool-item', p.class) });
}
