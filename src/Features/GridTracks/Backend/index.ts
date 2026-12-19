/**
 * Grid columns and rows, backend side. A Grid whose tracks are sizes only is written short, ColumnDefinitions="*,Auto";
 * once a track has a MinWidth or MaxWidth (MinHeight or MaxHeight for a row) it needs the long form,
 * <Grid.ColumnDefinitions><ColumnDefinition Width="*" MaxWidth="480" /></Grid.ColumnDefinitions>.
 * Other attributes a definition had (SharedSizeGroup and the like) are kept by position.
 */
import { TextEdit, eolOf, indentUnit, insertChild, removeNode, setAttrs } from '../../../axaml/edit';
import { localName, nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import type { GridTrack } from '../../../axaml/model';
import type { Ctx } from '../../Common/Backend/context';
import type { Handlers } from '../../Common/Backend/handlers';

export type TrackProp = 'ColumnDefinitions' | 'RowDefinitions';

const SIZE = /^(auto|\d*\.?\d*\*|\d+(\.\d+)?)$/i;
const LIMIT = /^\d+(\.\d+)?$/;

/** What is wrong with the tracks, or null. */
export function tracksProblem(tracks: GridTrack[], prop: TrackProp): string | null {
  const what = prop === 'RowDefinitions' ? 'row' : 'column';
  const dim = prop === 'RowDefinitions' ? 'Height' : 'Width';
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i];
    const n = what + ' ' + (i + 1);
    if (!SIZE.test(t.size.trim())) return 'The size of ' + n + ' must be Auto, *, 2* or a number such as 120.';
    if (t.min !== undefined && !LIMIT.test(t.min)) return 'Min' + dim + ' of ' + n + ' must be a number of 0 or more.';
    if (t.max !== undefined && !LIMIT.test(t.max)) return 'Max' + dim + ' of ' + n + ' must be a number of 0 or more.';
    if (t.min !== undefined && t.max !== undefined && Number(t.min) > Number(t.max)) return 'Min' + dim + ' of ' + n + ' is larger than its Max' + dim + '.';
  }
  return null;
}

/** Tracks as they arrive from the UI: sizes trimmed, Auto written as Avalonia does, empty limits dropped. */
export function cleanTracks(raw: unknown): GridTrack[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((t: Record<string, unknown>) => {
    const size = String(t?.size ?? '*').trim();
    const out: GridTrack = { size: /^auto$/i.test(size) ? 'Auto' : size || '*' };
    const min = t?.min === undefined || t?.min === null ? '' : String(t.min).trim();
    const max = t?.max === undefined || t?.max === null ? '' : String(t.max).trim();
    if (min) out.min = min;
    if (max) out.max = max;
    return out;
  });
}

/** Writes the columns or rows of the Grid at path, short when it can, as definition elements when a limit needs it. */
export function setGridTracks(cx: Ctx, path: string, prop: TrackProp, tracks: GridTrack[]): boolean {
  if (prop !== 'ColumnDefinitions' && prop !== 'RowDefinitions') return false;
  const problem = tracksProblem(tracks, prop);
  if (problem) { cx.toast(problem); return false; }
  const text = cx.text();
  const root = parseAxaml(text).root;
  const node = root ? nodeAtPath(root, pathFromString(path)) : null;
  if (!node || localName(node.name) !== 'Grid') { cx.toast('Columns and rows belong to a Grid.'); return false; }
  const dim = prop === 'RowDefinitions' ? 'Height' : 'Width';
  const defTag = prop === 'RowDefinitions' ? 'RowDefinition' : 'ColumnDefinition';
  const holder = node.children.find((c) => localName(c.name) === `${localName(node.name)}.${prop}`);
  // attributes the old definitions had beyond size and limits, kept by position
  const extras = holder ? holder.children.map((d) => d.attrs.filter((a) => ![dim, 'Min' + dim, 'Max' + dim].includes(a.name)).map((a) => `${a.name}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)) : [];
  const long = tracks.some((t, i) => t.min !== undefined || t.max !== undefined || (extras[i] && extras[i].length));
  const edits: TextEdit[] = [];
  if (holder) edits.push(...removeNode(text, holder));
  if (long || !tracks.length) edits.push(...setAttrs(text, node, { [prop]: null }));
  else edits.push(...setAttrs(text, node, { [prop]: tracks.map((t) => t.size).join(',') }));
  if (edits.length && !cx.edit(edits)) return false;
  if (!long) return true;
  const cur = cx.text();
  const fresh = parseAxaml(cur).root;
  const target = fresh ? nodeAtPath(fresh, pathFromString(path)) : null;
  if (!target) return false;
  const eol = eolOf(cur);
  const ind = indentUnit(cur);
  const lines = tracks.map((t, i) => {
    const attrs = [`${dim}="${t.size}"`, ...(t.min !== undefined ? [`Min${dim}="${t.min}"`] : []), ...(t.max !== undefined ? [`Max${dim}="${t.max}"`] : []), ...(extras[i] ?? [])];
    return ind + `<${defTag} ${attrs.join(' ')} />`;
  });
  const name = target.name + '.' + prop;
  // definitions go first, before the Grid's controls
  return cx.edit(insertChild(cur, target, `<${name}>${eol}${lines.join(eol)}${eol}</${name}>`, 0));
}

export const gridTrackHandlers: Handlers = {
  setGridTracks: (cx, m) => { setGridTracks(cx, String(m.path ?? ''), m.prop, cleanTracks(m.tracks)); },
};
