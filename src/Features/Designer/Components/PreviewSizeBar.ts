/* PreviewSizeBar: phone, tablet, desktop or a custom width for the preview.
 * Starting point only: the logic still lives in ui/designer.js (the size bar in buildShell) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface PreviewSizeBarProps {
  class?: string;
}

export function PreviewSizeBar(p: PreviewSizeBarProps = {}): HTMLElement {
  return h('div', { class: cx('designer-preview-size-bar', p.class), role: 'toolbar', 'aria-label': 'Preview size' });
}
