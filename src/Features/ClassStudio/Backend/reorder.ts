/** Class studio: the order of the setters of a style rule, changed by dragging the rows. */
import { reorderSetters } from '../../../axaml/reorderSetters';
import type { UiToHost } from '../../Common/Protocol/messages';
import type { Ctx } from '../../Common/Backend/context';

/** Puts the setters of a rule (a state rule such as Button.primary:pointerover too) in the order of msg.order. */
export function reorderStyle(cx: Ctx, msg: UiToHost['reorderStyle']): boolean {
  if (!cx.csproj()) return false;
  const source = String(msg.source ?? 'App.axaml');
  const file = cx.projectFile(source);
  if (!file) { cx.toast('Cannot find ' + source + ' in the project.'); return false; }
  const selector = String(msg.selector ?? '');
  const order = Array.isArray(msg.order) ? msg.order.map(String) : [];
  const edits = reorderSetters(cx.text(file), selector, order);
  if (!edits) { cx.toast('Cannot find the rule ' + selector + ' in ' + source + '.'); return false; }
  if (!edits.length) return true;
  if (!cx.edit(edits, file)) { cx.toast('Could not change the order of the properties.'); return false; }
  cx.refresh('resources');
  return true;
}

