/* AddPropertyDialog: picks a property the selection does not set yet.
 * Starting point only: the logic still lives in ui/designer.js (openAddPropertyModal) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface AddPropertyDialogProps {
  onClose?: () => void;
}

export function AddPropertyDialog(p: AddPropertyDialogProps = {}): ModalElement {
  return Modal({ title: 'Add property', onClose: p.onClose }, h('div', { class: 'properties-add-property-dialog' }));
}
