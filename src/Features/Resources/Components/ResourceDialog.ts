/* ResourceDialog: creates one resource.
 * Starting point only: the logic still lives in ui/designer.js (openResourceDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface ResourceDialogProps {
  onClose?: () => void;
}

export function ResourceDialog(p: ResourceDialogProps = {}): ModalElement {
  return Modal({ title: 'New resource', onClose: p.onClose }, h('div', { class: 'resources-resource-dialog' }));
}
