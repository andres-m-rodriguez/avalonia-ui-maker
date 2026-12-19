/* SampleRow: one row of sample data.
 * Starting point only: the logic still lives in ui/designer.js (renderSampleRow) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface SampleRowProps {
  class?: string;
}

export function SampleRow(p: SampleRowProps = {}): HTMLElement {
  return h('div', { class: cx('design-data-sample-row', p.class) });
}
