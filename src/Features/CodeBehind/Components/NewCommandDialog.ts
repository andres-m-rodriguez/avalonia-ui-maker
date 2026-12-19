/* NewCommandDialog: adds a command to the code-behind.
 * Starting point only: the logic still lives in ui/designer.js (openNewCommand) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface NewCommandDialogProps {
  onClose?: () => void;
}

export function NewCommandDialog(p: NewCommandDialogProps = {}): ModalElement {
  return Modal({ title: 'New command', onClose: p.onClose }, h('div', { class: 'code-behind-new-command-dialog' }));
}
