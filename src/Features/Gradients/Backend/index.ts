/** Gradients, backend side: writing a gradient brush as a control's property element. */
import { TextEdit, eolOf, indentUnit, insertChild, removeNode, setAttrs } from '../../../axaml/edit';
import { gradientProblem } from '../../../axaml/gradient';
import { localName, nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import type { Ctx } from '../../Common/Backend/context';
import type { Handlers } from '../../Common/Backend/handlers';

/**
 * Writes a gradient brush as the property element of each control, such as <Border.Background>, replacing a value
 * written as an attribute or as another element. With no xml the property is cleared.
 */
export function setGradient(cx: Ctx, paths: string[], prop: string, xml: string): void {
  if (!/^[A-Za-z_]\w*$/.test(prop) || !paths.length) return;
  xml = xml.trim();
  const problem = xml ? gradientProblem(xml) : null;
  if (problem) {
    cx.toast(problem);
    return;
  }
  // the last control in the file first, so the paths of the others stay right
  const nodes = paths.map((p) => ({ p, n: nodeAtPath(parseAxaml(cx.text()).root, pathFromString(p)) })).filter((x) => x.n).sort((a, b) => b.n!.start - a.n!.start);
  for (const { p } of nodes) {
    const text = cx.text();
    const root = parseAxaml(text).root;
    const node = root ? nodeAtPath(root, pathFromString(p)) : null;
    if (!node) continue;
    const edits: TextEdit[] = [];
    const old = node.children.find((c) => localName(c.name).split('.')[1] === prop && c.name.includes('.'));
    if (old) edits.push(...removeNode(text, old));
    if (node.attrs.some((a) => a.name === prop)) edits.push(...setAttrs(text, node, { [prop]: null }));
    if (!cx.edit(edits)) return;
    if (!xml) continue;
    const fresh = parseAxaml(cx.text()).root;
    const target = fresh ? nodeAtPath(fresh, pathFromString(p)) : null;
    if (!target) continue;
    const name = target.name + '.' + prop;
    const cur = cx.text();
    const eol = eolOf(cur);
    const inner = xml.split(/\r?\n/).map((l) => indentUnit(cur) + l).join(eol);
    cx.edit(insertChild(cur, target, `<${name}>${eol}${inner}${eol}</${name}>`, 0));
  }
}

export const gradientHandlers: Handlers = {
  setGradient: (cx, m) => setGradient(cx, Array.isArray(m.paths) ? m.paths.map(String) : [], String(m.prop ?? ''), String(m.xml ?? '')),
};
