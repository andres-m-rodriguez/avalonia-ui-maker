/* ColorMenu: named colors and color resources to pick from.
 * Starting point only: the logic still lives in ui/designer.js (openColorMenu) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ColorMenuProps {
  class?: string;
}

export function ColorMenu(p: ColorMenuProps = {}): HTMLElement {
  return h('div', { class: cx('resources-color-menu', p.class), role: 'menu', 'aria-label': 'Color' });
}
