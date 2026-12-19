/* Canvas: the surface that draws the open file as it will run, with zoom and panning.
 * Starting point only: the logic still lives in ui/designer.js (renderSurface) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface CanvasProps {
  class?: string;
}

export function Canvas(p: CanvasProps = {}): HTMLElement {
  return h('section', { class: cx('designer-canvas', p.class), 'aria-label': 'Canvas' });
}
