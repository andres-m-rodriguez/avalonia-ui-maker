/* WrapDialog: picks a container to wrap the selection in, with a preview.
 * Starting point only: the logic still lives in ui/designer.js (openWrapDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface WrapDialogProps {
  onClose?: () => void;
}

export function WrapDialog(p: WrapDialogProps = {}): ModalElement {
  return Modal({ title: 'Wrap in', onClose: p.onClose }, h('div', { class: 'wrap-dialog' }));
}
