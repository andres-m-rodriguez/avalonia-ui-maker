/* NewClassDialog: picks a control and names a new class.
 * Starting point only: the logic still lives in ui/designer.js (openNewClassDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface NewClassDialogProps {
  onClose?: () => void;
}

export function NewClassDialog(p: NewClassDialogProps = {}): ModalElement {
  return Modal({ title: 'New styled class', onClose: p.onClose }, h('div', { class: 'class-studio-new-class-dialog' }));
}
