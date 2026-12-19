/* BulkResourcesDialog: creates several resources at once, or from pasted text.
 * Starting point only: the logic still lives in ui/designer.js (openBulkDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface BulkResourcesDialogProps {
  onClose?: () => void;
}

export function BulkResourcesDialog(p: BulkResourcesDialogProps = {}): ModalElement {
  return Modal({ title: 'Add colors', onClose: p.onClose }, h('div', { class: 'bulk-resources-dialog' }));
}
