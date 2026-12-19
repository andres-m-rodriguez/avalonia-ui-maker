/* DesignDataPanel: sample data for the selection, shown only in the designer.
 * Starting point only: the logic still lives in ui/designer.js (the Data side panel) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface DesignDataPanelProps {
  class?: string;
}

export function DesignDataPanel(p: DesignDataPanelProps = {}): HTMLElement {
  return h('section', { class: cx('design-data-panel', p.class), 'aria-label': 'Data' });
}
