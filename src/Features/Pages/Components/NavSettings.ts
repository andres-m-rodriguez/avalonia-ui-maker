/* NavSettings: settings of a NavigationPage.
 * Starting point only: the logic still lives in ui/designer.js (showNavSettings) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface NavSettingsProps {
  class?: string;
}

export function NavSettings(p: NavSettingsProps = {}): HTMLElement {
  return h('section', { class: cx('pages-nav-settings', p.class), 'aria-label': 'Navigation' });
}
