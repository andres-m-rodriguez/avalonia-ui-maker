/* ComponentApiView: the properties the component exposes.
 * Starting point only: the logic still lives in ui/designer.js (showCompApi) and moves here when it is reworked. */
import { h, cx } from '../../../ui/components';

export interface ComponentApiViewProps {
  class?: string;
}

export function ComponentApiView(p: ComponentApiViewProps = {}): HTMLElement {
  return h('section', { class: cx('components-component-api-view', p.class), 'aria-label': 'API' });
}
