/* GradientDialog: edits a linear, radial or conic gradient brush.
 * Starting point only: the logic still lives in ui/designer.js (openGradientDialog) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface GradientDialogProps {
  onClose?: () => void;
}

export function GradientDialog(p: GradientDialogProps = {}): ModalElement {
  return Modal({ title: 'Gradient', onClose: p.onClose }, h('div', { class: 'gradients-gradient-dialog' }));
}
