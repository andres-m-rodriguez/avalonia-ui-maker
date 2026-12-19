/* ControlClassCreator: creates a class that derives from a control and raises events.
 * Starting point only: the logic still lives in ui/designer.js (buildControlClassCreator, openControlClass) and moves here when it is reworked. */
import { h, cx } from '../../../../ui/components';

export interface ControlClassCreatorProps {
  class?: string;
}

export function ControlClassCreator(p: ControlClassCreatorProps = {}): HTMLElement {
  return h('section', { class: cx('create-control-control-class-creator', p.class), 'aria-label': 'Control class' });
}
