/* ClassStudioPage: edits a styled class: its states, item parts, theme look, colors and animations, with a live preview.
 * Starting point only: the logic still lives in ui/designer.js (openClassDialog, drawClassDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ClassStudioPageProps {
  class?: string;
}

export function ClassStudioPage(p: ClassStudioPageProps = {}): HTMLElement {
  return h('main', { class: cx('class-studio-page', p.class), 'aria-label': 'Class studio' });
}
