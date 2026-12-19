/* ThemeLookPanel: keep or drop what the theme draws.
 * Starting point only: the logic still lives in ui/designer.js (drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ThemeLookPanelProps {
  class?: string;
}

export function ThemeLookPanel(p: ThemeLookPanelProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-theme-look-panel', p.class), 'aria-label': 'Theme look' });
}
