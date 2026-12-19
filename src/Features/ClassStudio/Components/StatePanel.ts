/* StatePanel: the setters of one state, such as Hover or Pressed.
 * Starting point only: the logic still lives in ui/designer.js (drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface StatePanelProps {
  class?: string;
}

export function StatePanel(p: StatePanelProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-state-panel', p.class), 'aria-label': 'State' });
}
