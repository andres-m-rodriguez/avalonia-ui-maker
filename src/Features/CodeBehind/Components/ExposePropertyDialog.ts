/* ExposePropertyDialog: exposes a property of an inner control on the view.
 * Starting point only: the logic still lives in ui/designer.js (openExposeProperty) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface ExposePropertyDialogProps {
  onClose?: () => void;
}

export function ExposePropertyDialog(p: ExposePropertyDialogProps = {}): ModalElement {
  return Modal({ title: 'Expose property', onClose: p.onClose }, h('div', { class: 'code-behind-expose-property-dialog' }));
}
