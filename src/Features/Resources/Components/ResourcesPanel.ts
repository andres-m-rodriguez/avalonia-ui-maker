/* ResourcesPanel: every resource of the project, by kind.
 * Starting point only: the logic still lives in ui/designer.js (buildResourcesPanel) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ResourcesPanelProps {
  class?: string;
}

export function ResourcesPanel(p: ResourcesPanelProps = {}): HTMLElement {
  return h('section', { class: cx('resources-panel', p.class), 'aria-label': 'Resources' });
}
