/* ZoomControl: zoom steps, Fit and 100%.
 * Starting point only: the logic still lives in ui/designer.js (the zoom menu in buildShell) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ZoomControlProps {
  class?: string;
}

export function ZoomControl(p: ZoomControlProps = {}): HTMLElement {
  return h('div', { class: cx('designer-zoom-control', p.class), role: 'toolbar', 'aria-label': 'Zoom' });
}
