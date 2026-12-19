/* ModelClassDialog: creates the class a form edits.
 * Starting point only: the logic still lives in ui/designer.js (openModelClassDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface ModelClassDialogProps {
  onClose?: () => void;
}

export function ModelClassDialog(p: ModelClassDialogProps = {}): ModalElement {
  return Modal({ title: 'New model class', onClose: p.onClose }, h('div', { class: 'forms-model-class-dialog' }));
}
