/* PropertiesPanel: every property of the selection, by category.
 * Starting point only: the logic still lives in ui/designer.js (buildProps) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface PropertiesPanelProps {
  class?: string;
}

export function PropertiesPanel(p: PropertiesPanelProps = {}): HTMLElement {
  return h('section', { class: cx('properties-panel', p.class), 'aria-label': 'Properties' });
}
