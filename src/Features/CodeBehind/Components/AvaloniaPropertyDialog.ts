/* AvaloniaPropertyDialog: adds a styled or attached property.
 * Starting point only: the logic still lives in ui/designer.js (openAvaloniaProperty) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface AvaloniaPropertyDialogProps {
  onClose?: () => void;
}

export function AvaloniaPropertyDialog(p: AvaloniaPropertyDialogProps = {}): ModalElement {
  return Modal({ title: 'New Avalonia property', onClose: p.onClose }, h('div', { class: 'code-behind-avalonia-property-dialog' }));
}
