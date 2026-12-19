/* ResourceRow: one resource: its key, value and where it is used.
 * Starting point only: the logic still lives in ui/designer.js (buildResourcesPanel) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ResourceRowProps {
  class?: string;
}

export function ResourceRow(p: ResourceRowProps = {}): HTMLElement {
  return h('div', { class: cx('resources-resource-row', p.class) });
}
