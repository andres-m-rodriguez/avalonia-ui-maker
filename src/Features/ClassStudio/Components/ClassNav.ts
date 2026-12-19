/* ClassNav: the left list: states, Dropdown or Items, theme look, colors, transitions, animations.
 * Starting point only: the logic still lives in ui/designer.js (drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ClassNavProps {
  class?: string;
}

export function ClassNav(p: ClassNavProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-class-nav', p.class), 'aria-label': 'Class parts' });
}
