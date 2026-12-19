/* BindingRow: one binding: property, path and mode.
 * Starting point only: the logic still lives in ui/designer.js (buildBindingRows) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface BindingRowProps {
  class?: string;
}

export function BindingRow(p: BindingRowProps = {}): HTMLElement {
  return h('div', { class: cx('properties-binding-row', p.class) });
}
