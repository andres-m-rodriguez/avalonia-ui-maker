/* MemberRow: one member of the code-behind.
 * Starting point only: the logic still lives in ui/designer.js (buildCodePanel) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface MemberRowProps {
  class?: string;
}

export function MemberRow(p: MemberRowProps = {}): HTMLElement {
  return h('div', { class: cx('code-behind-member-row', p.class) });
}
