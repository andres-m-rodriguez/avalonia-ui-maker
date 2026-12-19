/* ShareItemsDialog: moves a list's items into a generic:List resource.
 * Starting point only: the logic still lives in ui/designer.js (shareListItems) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface ShareItemsDialogProps {
  onClose?: () => void;
}

export function ShareItemsDialog(p: ShareItemsDialogProps = {}): ModalElement {
  return Modal({ title: 'Share items as a resource', onClose: p.onClose }, h('div', { class: 'list-resources-share-items-dialog' }));
}
