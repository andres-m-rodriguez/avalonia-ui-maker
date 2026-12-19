/* CodePanel: the members of the code-behind: properties, commands and handlers.
 * Starting point only: the logic still lives in ui/designer.js (buildCodePanel) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface CodePanelProps {
  class?: string;
}

export function CodePanel(p: CodePanelProps = {}): HTMLElement {
  return h('section', { class: cx('code-behind-code-panel', p.class), 'aria-label': 'Code' });
}
