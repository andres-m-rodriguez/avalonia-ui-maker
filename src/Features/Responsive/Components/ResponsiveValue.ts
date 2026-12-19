/* ResponsiveValue: A property value for each size range.
 * Starting point only: the logic still lives in ui/designer.js (setSizeProps) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ResponsiveValueProps {
  class?: string;
}

export function ResponsiveValue(p: ResponsiveValueProps = {}): HTMLElement {
  return h('div', { class: cx('responsive-value', p.class) });
}
