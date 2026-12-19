/* SpacingOverlay: margin and padding drawn around the selected control.
 * Starting point only: the logic still lives in ui/designer.js (drawSpacing) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface SpacingOverlayProps {
  class?: string;
}

export function SpacingOverlay(p: SpacingOverlayProps = {}): HTMLElement {
  return h('div', { class: cx('designer-spacing-overlay', p.class), 'aria-hidden': 'true' });
}
