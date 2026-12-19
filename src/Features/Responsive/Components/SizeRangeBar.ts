/* SizeRangeBar: phone, tablet or desktop: which size a value applies to.
 * Starting point only: the logic still lives in ui/designer.js (SIZE_RANGES) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface SizeRangeBarProps {
  class?: string;
}

export function SizeRangeBar(p: SizeRangeBarProps = {}): HTMLElement {
  return h('div', { class: cx('responsive-size-range-bar', p.class), role: 'toolbar', 'aria-label': 'Size range' });
}
