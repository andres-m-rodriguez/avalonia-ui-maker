/* FormDialog: builds a form view from a model class.
 * Starting point only: the logic still lives in ui/designer.js (openFormDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface FormDialogProps {
  onClose?: () => void;
}

export function FormDialog(p: FormDialogProps = {}): ModalElement {
  return Modal({ title: 'New form', onClose: p.onClose }, h('div', { class: 'forms-form-dialog' }));
}
