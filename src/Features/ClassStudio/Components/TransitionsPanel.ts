/* TransitionsPanel: transitions between states.
 * Starting point only: the logic still lives in ui/designer.js (drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface TransitionsPanelProps {
  class?: string;
}

export function TransitionsPanel(p: TransitionsPanelProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-transitions-panel', p.class), 'aria-label': 'Animate changes' });
}
