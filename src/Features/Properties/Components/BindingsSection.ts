/* BindingsSection: the bindings of the selection.
 * Starting point only: the logic still lives in ui/designer.js (buildBindings) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface BindingsSectionProps {
  class?: string;
}

export function BindingsSection(p: BindingsSectionProps = {}): HTMLElement {
  return h('section', { class: cx('properties-bindings-section', p.class), 'aria-label': 'Bindings' });
}
