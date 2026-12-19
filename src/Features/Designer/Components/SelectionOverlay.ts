/* SelectionOverlay: the outline and handles of the selected controls, and the hover outline.
 * Starting point only: the logic still lives in ui/designer.js (drawHover, showTargetMarker) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface SelectionOverlayProps {
  class?: string;
}

export function SelectionOverlay(p: SelectionOverlayProps = {}): HTMLElement {
  return h('div', { class: cx('designer-selection-overlay', p.class), 'aria-hidden': 'true' });
}
