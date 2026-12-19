/* AnimationsPanel: animations that run when the class is added.
 * Starting point only: the logic still lives in ui/designer.js (drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface AnimationsPanelProps {
  class?: string;
}

export function AnimationsPanel(p: AnimationsPanelProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-animations-panel', p.class), 'aria-label': 'When class is added' });
}
