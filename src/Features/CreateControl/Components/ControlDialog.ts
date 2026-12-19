/* ControlDialog: creates a custom control view.
 * Starting point only: the logic still lives in ui/designer.js (openControlDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface ControlDialogProps {
  onClose?: () => void;
}

export function ControlDialog(p: ControlDialogProps = {}): ModalElement {
  return Modal({ title: 'New control', onClose: p.onClose }, h('div', { class: 'create-control-control-dialog' }));
}
