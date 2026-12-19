/* SizeReadout: the width and height shown while resizing.
 * Starting point only: the logic still lives in ui/designer.js (showSizeReadout) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface SizeReadoutProps {
  class?: string;
}

export function SizeReadout(p: SizeReadoutProps = {}): HTMLElement {
  return h('div', { class: cx('designer-size-readout', p.class), 'aria-hidden': 'true' });
}
