/* ItemTemplatePage: edits a list's ItemTemplate in its own tab.
 * Starting point only: the logic still lives in ui/designer.js (renderTemplateSurface) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ItemTemplatePageProps {
  class?: string;
}

export function ItemTemplatePage(p: ItemTemplatePageProps = {}): HTMLElement {
  return h('main', { class: cx('item-templates-item-template-page', p.class), 'aria-label': 'Item template' });
}
