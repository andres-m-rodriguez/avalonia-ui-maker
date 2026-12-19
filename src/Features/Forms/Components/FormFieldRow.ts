/* FormFieldRow: one field of the form: its member and the control that edits it.
 * Starting point only: the logic still lives in ui/designer.js (openFormDialog) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface FormFieldRowProps {
  class?: string;
}

export function FormFieldRow(p: FormFieldRowProps = {}): HTMLElement {
  return h('div', { class: cx('forms-form-field-row', p.class) });
}
