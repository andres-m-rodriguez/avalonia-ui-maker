/* IconPicker: searches the icon set and picks a path icon.
 * Starting point only: the logic still lives in ui/designer.js (openIconPicker) and moves here when it is reworked. */
import { h, Modal, type ModalElement } from '../../../../ui/components';

export interface IconPickerProps {
  onClose?: () => void;
}

export function IconPicker(p: IconPickerProps = {}): ModalElement {
  return Modal({ title: 'Icons', onClose: p.onClose }, h('div', { class: 'icons-icon-picker' }));
}
