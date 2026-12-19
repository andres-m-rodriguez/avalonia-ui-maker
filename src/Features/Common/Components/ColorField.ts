/* ColorField: A swatch and a text box for a color, with the resource picker.
 * Starting point only: the logic still lives in ui/designer.js (pg-color) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ColorFieldProps {
  class?: string;
}

export function ColorField(p: ColorFieldProps = {}): HTMLElement {
  return h('div', { class: cx('common-color-field', p.class) });
}
