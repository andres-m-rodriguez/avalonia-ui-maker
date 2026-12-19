/* EventsSection: the events of the selection and their handlers.
 * Starting point only: the logic still lives in ui/designer.js (buildEvents) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface EventsSectionProps {
  class?: string;
}

export function EventsSection(p: EventsSectionProps = {}): HTMLElement {
  return h('section', { class: cx('properties-events-section', p.class), 'aria-label': 'Events' });
}
