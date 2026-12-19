/* ClassPreview: the control drawn with the class in the chosen state.
 * Starting point only: the logic still lives in ui/designer.js (previewControl) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ClassPreviewProps {
  class?: string;
}

export function ClassPreview(p: ClassPreviewProps = {}): HTMLElement {
  return h('section', { class: cx('class-studio-class-preview', p.class), 'aria-label': 'Preview' });
}
