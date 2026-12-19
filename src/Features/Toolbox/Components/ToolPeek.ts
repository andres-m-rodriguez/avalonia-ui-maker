/* ToolPeek: A preview of a control and what it is for.
 * Starting point only: the logic still lives in ui/designer.js (openToolPeek) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ToolPeekProps {
  class?: string;
}

export function ToolPeek(p: ToolPeekProps = {}): HTMLElement {
  return h('div', { class: cx('toolbox-tool-peek', p.class), role: 'dialog', 'aria-label': 'Tool preview' });
}
