/* ColorResourcesPanel: the light and dark tones the class uses.
 * Starting point only: the logic still lives in ui/designer.js (drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ColorResourcesPanelProps {
  class?: string;
}

export function ColorResourcesPanel(p: ColorResourcesPanelProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-color-resources-panel', p.class), 'aria-label': 'Color resources' });
}
