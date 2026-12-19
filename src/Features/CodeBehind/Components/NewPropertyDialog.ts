/* NewPropertyDialog: adds a property to the code-behind.
 * Starting point only: the logic still lives in ui/designer.js (openNewProperty) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface NewPropertyDialogProps {
  onClose?: () => void;
}

export function NewPropertyDialog(p: NewPropertyDialogProps = {}): ModalElement {
  return Modal({ title: 'New property', onClose: p.onClose }, h('div', { class: 'code-behind-new-property-dialog' }));
}
