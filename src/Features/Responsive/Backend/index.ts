/** Responsive sizes, backend side: values that apply to one size range of the page only. */
import { setSizeProps } from '../../../axaml/responsive';
import type { Ctx } from '../../Common/Backend/context';
import type { UiToHost } from '../../Common/Protocol/messages';
import { applyOps } from '../../Designer/Backend';

export function setSizePropsOf(cx: Ctx, msg: UiToHost['setSizeProps']): void {
  // values for every size that came with it (names, the page's own) go first, in this same turn
  if (Array.isArray(msg.ops) && msg.ops.length) applyOps(cx, msg.ops);
  const paths = Array.isArray(msg.paths) ? msg.paths.map(String) : [];
  const text = cx.text();
  const res = setSizeProps(text, paths, String(msg.range ?? ''), msg.changes ?? {});
  if (res.error !== undefined || res.text === undefined) { cx.toast(res.error ?? 'That change could not be made for this size.'); return; }
  if (res.text === text) return;
  cx.replace(res.text);
  // the new paths of the controls, to keep them selected
  if (res.paths && res.paths.length) cx.select(res.paths.join('|'));
}

