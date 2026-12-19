/* ComponentBar: the bar of a component file: its states and recording.
 * Starting point only: the logic still lives in ui/designer.js (buildCompBar) and moves here when it is reworked. */
import { h, cx } from '../../../ui/components';

export interface ComponentBarProps {
  class?: string;
}

export function ComponentBar(p: ComponentBarProps = {}): HTMLElement {
  return h('div', { class: cx('components-component-bar', p.class), role: 'toolbar', 'aria-label': 'Component' });
}
