/* ResourceCreator: the kinds of resource to create, as a gallery.
 * Starting point only: the logic still lives in ui/designer.js (buildResourceCreator) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ResourceCreatorProps {
  class?: string;
}

export function ResourceCreator(p: ResourceCreatorProps = {}): HTMLElement {
  return h('section', { class: cx('resources-resource-creator', p.class), 'aria-label': 'New resource' });
}
