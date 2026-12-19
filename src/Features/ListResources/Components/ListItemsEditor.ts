/* ListItemsEditor: the fixed items of a list, as rows.
 * Starting point only: the logic still lives in ui/designer.js (the list items section of buildProps) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ListItemsEditorProps {
  class?: string;
}

export function ListItemsEditor(p: ListItemsEditorProps = {}): HTMLElement {
  return h('section', { class: cx('list-resources-list-items-editor', p.class), 'aria-label': 'Items' });
}
