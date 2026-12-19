/* ValueInput: the editor for one value by its type: text, number, color, enum, brush.
 * Starting point only: the logic still lives in ui/designer.js (buildFields, valueInput in drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ValueInputProps {
  class?: string;
}

export function ValueInput(p: ValueInputProps = {}): HTMLElement {
  return h('div', { class: cx('common-value-input', p.class) });
}
