/* Resizer: the grab handle between two panels.
 * Starting point only: the logic still lives in ui/designer.js (makeResizer) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ResizerProps {
  class?: string;
}

export function Resizer(p: ResizerProps = {}): HTMLElement {
  return h('div', { class: cx('common-resizer', p.class), role: 'toolbar', 'aria-label': 'Resize' });
}
