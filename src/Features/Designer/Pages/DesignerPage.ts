/* DesignerPage: the whole designer: side panels, canvas and Properties around the open file.
 * Starting point only: the logic still lives in ui/designer.js (buildShell) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface DesignerPageProps {
  class?: string;
}

export function DesignerPage(p: DesignerPageProps = {}): HTMLElement {
  return h('main', { class: cx('designer-page', p.class), 'aria-label': 'Designer' });
}
