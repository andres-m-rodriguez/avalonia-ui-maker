/**
 * Changes the order of the setters of one style rule. The setters swap places: each slot of the rule keeps its
 * indentation, comments and blank lines, and gets the text of the setter that now belongs there.
 */
import { TextEdit } from './edit';
import { AxamlNode, getAttr, localName, parseAxaml } from './parser';

function firstStyle(node: AxamlNode, selector: string): AxamlNode | null {
  if (localName(node.name) === 'Style' && getAttr(node, 'Selector')?.value === selector) return node;
  for (const c of node.children) {
    const hit = firstStyle(c, selector);
    if (hit) return hit;
  }
  return null;
}

/**
 * Edits that put the setters of the rule `selector` in the order of `order` (property names). Setters not named keep
 * their relative order after the named ones; a property set twice keeps its setters together in their order.
 * Null when the file has errors or holds no such rule; no edits when the order is already right.
 */
export function reorderSetters(text: string, selector: string, order: string[]): TextEdit[] | null {
  const root = parseAxaml(text).root;
  const style = root ? firstStyle(root, selector) : null;
  if (!style) return null;
  const slots = style.children.filter((c) => localName(c.name) === 'Setter');
  const rank = new Map<string, number>();
  order.forEach((p, i) => { if (!rank.has(p)) rank.set(p, i); });
  const key = (s: AxamlNode) => rank.get(getAttr(s, 'Property')?.value ?? '') ?? Infinity;
  const sorted = slots.map((s, i) => ({ s, i })).sort((a, b) => key(a.s) - key(b.s) || a.i - b.i).map((x) => x.s);
  const edits: TextEdit[] = [];
  slots.forEach((slot, i) => {
    if (sorted[i] !== slot) edits.push({ start: slot.start, end: slot.end, text: text.slice(sorted[i].start, sorted[i].end) });
  });
  return edits;
}
