/* GradientStops: the stops of a gradient, to drag and recolor.
 * Starting point only: the logic still lives in ui/designer.js (openGradientDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface GradientStopsProps {
  class?: string;
}

export function GradientStops(p: GradientStopsProps = {}): HTMLElement {
  return h('div', { class: cx('gradients-gradient-stops', p.class), role: 'toolbar', 'aria-label': 'Stops' });
}
