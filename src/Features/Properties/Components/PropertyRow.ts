/* PropertyRow: one property: its name and the editor for its type.
 * Starting point only: the logic still lives in ui/designer.js (buildFields) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface PropertyRowProps {
  class?: string;
}

export function PropertyRow(p: PropertyRowProps = {}): HTMLElement {
  return h('div', { class: cx('properties-property-row', p.class) });
}
