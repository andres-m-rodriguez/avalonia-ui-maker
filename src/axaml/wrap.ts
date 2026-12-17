/**
 * Wrapping controls in a container, and taking a container away, as text edits. Wrapping puts one or more sibling
 * controls inside a new element (a Border, a StackPanel, a ScrollViewer...) at the place of the first one; the
 * layout the parent gave them (Grid.Row, DockPanel.Dock, Canvas.Left...) moves to the wrapper. Unwrapping does the
 * reverse. Pure functions over the AXAML text, no VS Code dependency.
 */
import { AxamlNode, contentChildren, encodeAttr, nodePath, parseAxaml, pathToString } from './parser';
import { TextEdit, applyEdits, eolOf, indentOf, indentUnit, nodeSnippet, reindent, removeNode, setAttrs } from './edit';
import { ContainerKind, containerKind } from './catalog';

/** Attributes the parent panel reads, which belong on whatever sits in the panel: the wrapper after wrapping. */
const LAYOUT_ATTR = /^(Grid\.(Row|Column|RowSpan|ColumnSpan)|DockPanel\.Dock|Canvas\.(Left|Top|Right|Bottom)|RelativePanel\.[\w]+|Grid\.IsSharedSizeScope)$/;
const GRID_KEYS = ['Grid.Row', 'Grid.Column', 'Grid.RowSpan', 'Grid.ColumnSpan'];

export interface WrapResult {
  edits: TextEdit[];
  /** Path of the wrapper (or, after unwrapping, of the first freed control) in the new document. */
  selectPath?: string;
  error?: string;
}

function attr(node: AxamlNode, name: string): string | undefined {
  return node.attrs.find((a) => a.name === name)?.value;
}

/** A container that holds one control (Border, ScrollViewer, Button...), so several need a panel inside it. */
function holdsOne(kind: ContainerKind): boolean {
  return kind === 'single';
}

/** The source of a node at column 0, without the given attributes. */
function snippetWithout(text: string, node: AxamlNode, names: string[]): string {
  const snip = nodeSnippet(text, node);
  if (!names.length) return snip;
  const root = parseAxaml(snip).root;
  if (!root) return snip;
  const changes: Record<string, null> = {};
  for (const n of names) changes[n] = null;
  return applyEdits(snip, setAttrs(snip, root, changes));
}

/** An element at column 0 holding the given child snippets, each indented one level. */
function element(tag: string, attrs: Record<string, string>, children: string[], unit: string, eol: string): string {
  const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${encodeAttr(v)}"`).join('');
  if (!children.length) return `<${tag}${a} />`;
  const body = children.map((c) => unit + reindent(c, '', unit, eol)).join(eol);
  return `<${tag}${a}>${eol}${body}${eol}</${tag}>`;
}

/**
 * Wraps the controls at `nodes` (siblings in one parent) in a new `tag` element with `attrs`. A wrapper that holds a
 * single control gets a StackPanel inside it when several controls are wrapped.
 */
export function wrapNodes(text: string, nodes: AxamlNode[], tag: string, attrs: Record<string, string> = {}, inner?: { tag: string; attrs?: Record<string, string> }, childAttrs?: Record<string, string>[]): WrapResult {
  if (!/^[A-Za-z_][\w.:]*$/.test(tag)) return { edits: [], error: '"' + tag + '" is not a control name.' };
  const uniq = nodes.filter((n, i) => nodes.indexOf(n) === i);
  // a control inside another selected control goes along with it
  const top = uniq.filter((n) => !uniq.some((o) => o !== n && isInside(o, n)));
  if (!top.length) return { edits: [], error: 'Select the controls to wrap.' };
  const parent = top[0].parent;
  if (!parent) return { edits: [], error: 'The page itself cannot be wrapped. Select the controls inside it.' };
  if (top.some((n) => n.parent !== parent)) return { edits: [], error: 'Select controls that sit side by side in the same panel.' };
  const kind = containerKind(tag);
  if (kind === 'none') return { edits: [], error: tag + ' cannot hold other controls.' };
  const ordered = top.slice().sort((a, b) => parent.children.indexOf(a) - parent.children.indexOf(b));

  // the layout the parent gave them goes to the wrapper; for a Grid, the cells they cover together
  const wrapperAttrs: Record<string, string> = {};
  const moved = new Set<string>();
  for (const n of ordered) for (const a of n.attrs) if (LAYOUT_ATTR.test(a.name)) moved.add(a.name);
  if (GRID_KEYS.some((k) => moved.has(k))) {
    const num = (n: AxamlNode, k: string, d: number) => { const v = parseInt(attr(n, k) ?? '', 10); return isNaN(v) ? d : v; };
    const r0 = Math.min(...ordered.map((n) => num(n, 'Grid.Row', 0)));
    const c0 = Math.min(...ordered.map((n) => num(n, 'Grid.Column', 0)));
    const r1 = Math.max(...ordered.map((n) => num(n, 'Grid.Row', 0) + num(n, 'Grid.RowSpan', 1)));
    const c1 = Math.max(...ordered.map((n) => num(n, 'Grid.Column', 0) + num(n, 'Grid.ColumnSpan', 1)));
    // row 0, column 0 and a span of 1 are the defaults, so they are left out
    if (r0) wrapperAttrs['Grid.Row'] = String(r0);
    if (c0) wrapperAttrs['Grid.Column'] = String(c0);
    if (r1 - r0 > 1) wrapperAttrs['Grid.RowSpan'] = String(r1 - r0);
    if (c1 - c0 > 1) wrapperAttrs['Grid.ColumnSpan'] = String(c1 - c0);
  }
  for (const k of moved) {
    if (GRID_KEYS.includes(k)) continue;
    const v = ordered.map((n) => attr(n, k)).find((x) => x !== undefined);
    if (v !== undefined) wrapperAttrs[k] = v;
  }
  Object.assign(wrapperAttrs, attrs);

  const eol = eolOf(text);
  const unit = indentUnit(text);
  let kids = ordered.map((n) => snippetWithout(text, n, [...moved]));
  // per control attributes for the new parent, such as Grid.Row for a Grid with one row per control
  if (childAttrs) {
    kids = kids.map((k, i) => {
      const add = childAttrs[i];
      if (!add || !Object.keys(add).length) return k;
      const r = parseAxaml(k).root;
      return r ? applyEdits(k, setAttrs(k, r, add)) : k;
    });
  }
  if (holdsOne(kind) && kids.length > 1) {
    const inTag = inner?.tag ?? 'StackPanel';
    kids = [element(inTag, inner?.attrs ?? { Spacing: '8' }, kids, unit, eol)];
  } else if (inner && kind === 'single') {
    kids = [element(inner.tag, inner.attrs ?? {}, kids, unit, eol)];
  }
  const wrapper = element(tag, wrapperAttrs, kids, unit, eol);
  const first = ordered[0];
  const edits: TextEdit[] = [{ start: first.start, end: first.end, text: reindent(wrapper, '', indentOf(text, first.start), eol) }];
  for (const n of ordered.slice(1)) edits.push(...removeNode(text, n));
  return { edits, selectPath: pathToString(nodePath(first)) };
}

/**
 * Takes the container at `node` away and puts its controls where it was. Its layout in the parent (Grid.Row...)
 * goes to the controls that have none of their own. Refused when the parent holds one control and several come out.
 */
export function unwrapNode(text: string, node: AxamlNode): WrapResult {
  const parent = node.parent;
  if (!parent) return { edits: [], error: 'The page itself cannot be removed.' };
  const kids = contentChildren(node);
  if (!kids.length) return { edits: [], error: 'There is nothing inside ' + node.name + ' to keep.' };
  const parentKind = containerKind(parent.name.replace(/^.*:/, ''));
  const siblings = contentChildren(parent).length - 1;
  if ((parentKind === 'single' || !parent.parent) && kids.length + siblings > 1) {
    return { edits: [], error: 'The ' + parent.name + ' around it holds one control. Wrap its controls in a panel first, or keep ' + node.name + '.' };
  }
  const layout = node.attrs.filter((a) => LAYOUT_ATTR.test(a.name));
  const eol = eolOf(text);
  const ind = indentOf(text, node.start);
  const parts = kids.map((k) => {
    const snip = nodeSnippet(text, k);
    const add: Record<string, string> = {};
    for (const a of layout) if (attr(k, a.name) === undefined) add[a.name] = a.value;
    if (!Object.keys(add).length) return snip;
    const r = parseAxaml(snip).root;
    return r ? applyEdits(snip, setAttrs(snip, r, add)) : snip;
  });
  const body = parts.map((p, i) => (i === 0 ? '' : ind) + reindent(p, '', ind, eol)).join(eol);
  return { edits: [{ start: node.start, end: node.end, text: body }], selectPath: pathToString(nodePath(node)) };
}

function isInside(maybeAncestor: AxamlNode, node: AxamlNode): boolean {
  for (let c = node.parent; c; c = c.parent) if (c === maybeAncestor) return true;
  return false;
}
