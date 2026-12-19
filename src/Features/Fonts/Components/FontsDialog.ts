/* FontsDialog: imports font files and makes FontFamily resources.
 * Starting point only: the logic still lives in ui/designer.js (openFontsDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface FontsDialogProps {
  onClose?: () => void;
}

export function FontsDialog(p: FontsDialogProps = {}): ModalElement {
  return Modal({ title: 'Fonts', onClose: p.onClose }, h('div', { class: 'fonts-dialog' }));
}
