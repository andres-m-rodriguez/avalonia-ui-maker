/* ResourcePicker: picks a project resource or makes a new one, for any value field.
 * Starting point only: the logic still lives in ui/designer.js (openColorMenu, openSelectMenu) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ResourcePickerProps {
  class?: string;
}

export function ResourcePicker(p: ResourcePickerProps = {}): HTMLElement {
  return h('div', { class: cx('common-resource-picker', p.class), role: 'menu', 'aria-label': 'Resource' });
}
