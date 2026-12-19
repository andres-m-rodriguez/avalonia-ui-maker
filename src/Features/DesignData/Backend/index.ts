/** Design data, backend side: the sample data context a view shows in the designer only (Design.DataContext). */
import { TextEdit, eolOf, insertChild, setAttrs } from '../../../axaml/edit';
import { encodeAttr, nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import type { Ctx } from '../../Common/Backend/context';
import type { Handlers } from '../../Common/Backend/handlers';
import { resolveItemDataType } from '../../Common/Bindings/bindables';

/** Writes (or clears, with no type) the Design.DataContext of an element. */
export function setDesignData(cx: Ctx, nodePathStr: string, itemType: string, values: Record<string, unknown>): void {
  let root = parseAxaml(cx.text()).root;
  let node = root ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
  if (!root || !node) return;
  let snippet = '';
  if (itemType) {
    const res = resolveItemDataType(cx, root, itemType);
    if (res.error || !res.dataType) {
      cx.toast(res.error ?? 'Could not find the class ' + itemType + '.');
      return;
    }
    if (Object.keys(res.nsChanges).length) cx.edit(setAttrs(cx.text(), root, res.nsChanges));
    const attrs = Object.entries(values).filter(([k, v]) => /^[A-Za-z_]\w*$/.test(k) && typeof v === 'string' && v !== '').map(([k, v]) => ' ' + k + '="' + encodeAttr(v as string) + '"').join('');
    snippet = ['<Design.DataContext>', '    <' + res.dataType + attrs + ' />', '</Design.DataContext>'].join('\n');
    root = parseAxaml(cx.text()).root;
    node = root ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
    if (!node) return;
  }
  const old = node.children.find((c) => /^(?:[\w.]+:)?Design\.DataContext$/.test(c.name));
  const text = cx.text();
  if (old) {
    const indent = text.slice(text.lastIndexOf('\n', old.start) + 1, old.start).replace(/\S.*$/, '');
    const edits: TextEdit[] = [{ start: old.start, end: old.end, text: snippet ? snippet.split('\n').join(eolOf(text) + indent) : '' }];
    cx.edit(edits);
  } else if (snippet) {
    cx.edit(insertChild(text, node, snippet, 0));
  }
}

export const designDataHandlers: Handlers = {
  setDesignData: (cx, m) => setDesignData(cx, String(m.path ?? ''), String(m.itemType ?? ''), m.values && typeof m.values === 'object' ? m.values : {}),
};
