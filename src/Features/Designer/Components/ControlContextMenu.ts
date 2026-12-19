/* ControlContextMenu: right click on the canvas: cut, copy, wrap, delete and more.
 * Starting point only: the logic still lives in ui/designer.js (showContextMenu) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ControlContextMenuProps {
  class?: string;
}

export function ControlContextMenu(p: ControlContextMenuProps = {}): HTMLElement {
  return h('div', { class: cx('designer-control-context-menu', p.class), role: 'menu', 'aria-label': 'Control actions' });
}
