/* NavBarDialog: the look of the bar NavigationPage draws.
 * Starting point only: the logic still lives in ui/designer.js (openNavBarDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface NavBarDialogProps {
  onClose?: () => void;
}

export function NavBarDialog(p: NavBarDialogProps = {}): ModalElement {
  return Modal({ title: 'Navigation bar', onClose: p.onClose }, h('div', { class: 'pages-nav-bar-dialog' }));
}
