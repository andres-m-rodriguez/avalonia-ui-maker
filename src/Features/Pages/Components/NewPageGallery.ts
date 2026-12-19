/* NewPageGallery: the kinds of page to create, drawn as wireframes.
 * Starting point only: the logic still lives in ui/designer.js (PAGE_GALLERY) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface NewPageGalleryProps {
  class?: string;
}

export function NewPageGallery(p: NewPageGalleryProps = {}): HTMLElement {
  return h('div', { class: cx('pages-new-page-gallery', p.class), role: 'dialog', 'aria-label': 'New page' });
}
