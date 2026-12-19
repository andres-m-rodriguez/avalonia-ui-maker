/**
 * Bridges the parsed AXAML tree to the designer webview: serialises the tree
 * to JSON, and turns webview operations (insert, move, set properties, ...)
 * into atomic text edits.
 */
import {
  AxamlNode,
  ParseResult,
  contentChildren,
  directText,
  encodeAttr,
  getAttr,
  isPropertyElement,
  localName,
  nodeAtPath,
  nodePath,
  parseAxaml,
  pathFromString,
  pathToString,
} from './parser';
import { TextEdit, applyEdits, collectNames, duplicateNode, indentUnit, insertChild, moveNode, nodeSnippet, removeAttr, removeNode, setAttr, setAttrs, setText, isAncestor } from './edit';
import { controlDef, snippetFor } from './catalog';
import { nsPrefixFor } from './projectControls';
import { Gradient, gradientOfProperty } from './gradient';
import { unwrapNode, wrapNodes } from './wrap';
import { baseRouting, readSizeRules } from './responsive';

export interface WNode {
  path: string;
  tag: string; // qualified name as written
  local: string; // name without prefix
  attrs: Record<string, string>;
  propElements: string[]; // names of property elements present, e.g. ItemTemplate
  locked: string[]; // attribute names defined through property elements (read-only in the grid)
  text: string;
  children: WNode[]; // control children only (property elements excluded)
  hasPropElements: boolean;
  paneChildren?: WNode[]; // the side slot: SplitView.Pane or DrawerPage.Drawer content
  itemTemplateType?: string; // x:DataType of its ItemTemplate's DataTemplate, without the prefix
  itemTemplate?: WNode; // the first element the ItemTemplate's DataTemplate shows, for drawing sample items
  resourceItems?: { key: string; path: string; items: WNode[] }; // ItemsSource="{StaticResource K}": the items of that list resource in this file
  designData?: DesignObject; // the sample data of its Design.DataContext, used by the designer only
  gradients?: Record<string, Gradient>; // brushes written as property elements, such as <Border.Background>
  tracks?: GridTracks; // a Grid's columns and rows, each with its size and limits
}

/** One column or row of a Grid: its size (Auto, *, 2*, 120) and its MinWidth/MaxWidth (MinHeight/MaxHeight for a row). */
export interface GridTrack { size: string; min?: string; max?: string }
export interface GridTracks { ColumnDefinitions: GridTrack[]; RowDefinitions: GridTrack[] }

/** The columns or rows of a Grid, from the short attribute ("*,Auto") or the <Grid.ColumnDefinitions> element. */
export function gridTracks(node: AxamlNode, prop: 'RowDefinitions' | 'ColumnDefinitions'): GridTrack[] {
  const attr = node.attrs.find((a) => a.name === prop);
  if (attr) return attr.value.split(',').map((x) => x.trim()).filter(Boolean).map((size) => ({ size }));
  const holder = node.children.find((c) => localName(c.name) === `${localName(node.name)}.${prop}`);
  if (!holder) return [];
  const dim = prop === 'RowDefinitions' ? 'Height' : 'Width';
  return holder.children.map((d) => {
    const get = (n: string) => d.attrs.find((a) => a.name === n)?.value;
    const t: GridTrack = { size: get(dim) ?? '*' };
    const min = get('Min' + dim), max = get('Max' + dim);
    if (min !== undefined) t.min = min;
    if (max !== undefined) t.max = max;
    return t;
  });
}

/** A sample object written in XAML: its class, property values, and lists of sample objects. */
export interface DesignObject {
  type: string;
  values: Record<string, string>;
  lists: Record<string, DesignObject[]>;
  /** When Design.DataContext holds several objects: all of them, the first being the data itself. */
  items?: DesignObject[];
}

function designObject(node: AxamlNode): DesignObject {
  const values: Record<string, string> = {};
  for (const a of node.attrs) if (!/^(xmlns|x:|d:|mc:)/.test(a.name)) values[a.name] = a.value;
  const lists: Record<string, DesignObject[]> = {};
  for (const c of node.children) {
    if (!isPropertyElement(c)) continue;
    const prop = localName(c.name).split('.')[1];
    if (!prop) continue;
    if (c.children.length) lists[prop] = c.children.map(designObject);
    else if (directText(c)) values[prop] = directText(c);
  }
  return { type: localName(node.name), values, lists };
}

/** Definitions given through property elements: <Grid.RowDefinitions><RowDefinition Height="Auto"/>. */
function defsFromPropertyElement(node: AxamlNode, prop: 'RowDefinitions' | 'ColumnDefinitions'): string | undefined {
  const holder = node.children.find((c) => localName(c.name) === `${localName(node.name)}.${prop}`);
  if (!holder) return undefined;
  const attr = prop === 'RowDefinitions' ? 'Height' : 'Width';
  return holder.children.map((d) => d.attrs.find((a) => a.name === attr)?.value ?? '*').join(',');
}

/** Controls with a second slot written as a property element beside their content: the property that holds it. */
export const PANE_PROPERTY: Record<string, string> = { SplitView: 'Pane', DrawerPage: 'Drawer' };

const TOP_BAR_RESOURCE = 'NavigationControlNavBarBackground';
const TOP_BAR_PROP = 'TopBarBackground';

function resourceContainer(node: AxamlNode): AxamlNode | undefined {
  const holder = node.children.find((c) => localName(c.name) === `${localName(node.name)}.Resources`);
  if (!holder) return undefined;
  return holder.children.find((c) => localName(c.name) === 'ResourceDictionary') ?? holder;
}

function keyedResource(node: AxamlNode, key: string): AxamlNode | undefined {
  return node.children.find((c) => getAttr(c, 'x:Key')?.value === key);
}

function resourceValue(node: AxamlNode, key: string): string | undefined {
  for (let cur: AxamlNode | null = node; cur; cur = cur.parent) {
    const container = resourceContainer(cur);
    const res = container ? keyedResource(container, key) : undefined;
    if (!res) continue;
    const value = getAttr(res, 'Color')?.value ?? getAttr(res, 'Brush')?.value ?? getAttr(res, 'Value')?.value ?? directText(res);
    return value || localName(res.name);
  }
  return undefined;
}

function topBarBrushSnippet(text: string, value: string): string {
  const decl = /xmlns:x=/.test(text) ? '' : ' xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"';
  return `<SolidColorBrush${decl} x:Key="${TOP_BAR_RESOURCE}" Color="${encodeAttr(value.trim())}" />`;
}

function setTopBarResource(text: string, node: AxamlNode, value: string | null): TextEdit[] {
  const container = resourceContainer(node);
  const existing = container ? keyedResource(container, TOP_BAR_RESOURCE) : undefined;
  if (existing) {
    if (value === null) return removeNode(text, existing);
    return [{ start: existing.start, end: existing.end, text: topBarBrushSnippet(text, value) }];
  }
  if (value === null) return [];
  const item = topBarBrushSnippet(text, value);
  if (container) return insertChild(text, container, item);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const holder = `<${node.name}.Resources>${eol}${indentUnit(text)}${item}${eol}</${node.name}.Resources>`;
  return insertChild(text, node, holder, 0);
}

/** The element with this x:Key in the file of node (a list resource, such as <generic:List x:Key="Items">), outside styles. */
function keyedListIn(node: AxamlNode, key: string): AxamlNode | undefined {
  let root = node;
  while (root.parent) root = root.parent;
  let found: AxamlNode | undefined;
  const walk = (n: AxamlNode) => {
    if (found || localName(n.name) === 'Style') return;
    if (getAttr(n, 'x:Key')?.value === key) { found = n; return; }
    n.children.forEach(walk);
  };
  walk(root);
  return found;
}

export function toWebviewTree(node: AxamlNode): WNode {
  const attrs: Record<string, string> = {};
  for (const a of node.attrs) attrs[a.name] = a.value;
  if (attrs['Name'] === undefined && attrs['x:Name'] !== undefined) attrs['Name'] = attrs['x:Name'];
  if (localName(node.name) === 'DrawerPage') {
    const topBar = resourceValue(node, TOP_BAR_RESOURCE);
    if (topBar !== undefined) attrs[TOP_BAR_PROP] = topBar;
  }
  const locked: string[] = [];
  let tracks: GridTracks | undefined;
  if (localName(node.name) === 'Grid') {
    tracks = { ColumnDefinitions: gridTracks(node, 'ColumnDefinitions'), RowDefinitions: gridTracks(node, 'RowDefinitions') };
    for (const p of ['RowDefinitions', 'ColumnDefinitions'] as const) {
      const v = defsFromPropertyElement(node, p);
      if (v !== undefined && attrs[p] === undefined) {
        attrs[p] = v;
        locked.push(p);
      }
    }
  }
  // inline content written as a property element (e.g. <Button.Content>text</Button.Content>)
  for (const c of node.children) {
    if (!isPropertyElement(c)) continue;
    const prop = localName(c.name).split('.')[1];
    if (prop && c.children.length === 0 && attrs[prop] === undefined && directText(c)) {
      attrs[prop] = directText(c);
      locked.push(prop);
    }
  }
  const out: WNode = {
    path: pathToString(nodePath(node)),
    tag: node.name,
    local: localName(node.name),
    attrs,
    locked,
    text: directText(node),
    children: contentChildren(node).map(toWebviewTree),
    hasPropElements: node.children.some(isPropertyElement),
    propElements: node.children.filter(isPropertyElement).map((c) => localName(c.name).split('.')[1] ?? ''),
  };
  if (tracks && (tracks.ColumnDefinitions.length || tracks.RowDefinitions.length)) out.tracks = tracks;
  for (const c of node.children) {
    if (!isPropertyElement(c)) continue;
    const prop = localName(c.name).split('.')[1];
    const found = prop ? gradientOfProperty(node, prop) : null;
    if (!prop || !found || found.holder !== c || attrs[prop] !== undefined) continue;
    (out.gradients = out.gradients ?? {})[prop] = found.gradient;
    attrs[prop] = found.gradient.kind === 'linear' ? 'LinearGradientBrush' : found.gradient.kind === 'radial' ? 'RadialGradientBrush' : 'ConicGradientBrush';
    locked.push(prop);
  }
  const tplEl = node.children.find((c) => isPropertyElement(c) && /\.ItemTemplate$/.test(c.name));
  const dtEl = tplEl ? tplEl.children.find((c) => localName(c.name) === 'DataTemplate') : undefined;
  const dtType = dtEl ? getAttr(dtEl, 'x:DataType')?.value : undefined;
  if (dtType) out.itemTemplateType = dtType.slice(dtType.indexOf(':') + 1);
  const tplFirst = dtEl ? dtEl.children.find((c) => !isPropertyElement(c)) : undefined;
  if (tplFirst) out.itemTemplate = toWebviewTree(tplFirst);
  const resKey = /^\{\s*StaticResource\s+(?:ResourceKey=)?([\w.-]+)\s*\}$/.exec(attrs.ItemsSource ?? '');
  const resList = resKey ? keyedListIn(node, resKey[1]) : undefined;
  if (resKey && resList) out.resourceItems = { key: resKey[1], path: pathToString(nodePath(resList)), items: resList.children.filter((c) => !isPropertyElement(c)).map(toWebviewTree) };
  const ddEl = node.children.find((c) => isPropertyElement(c) && /^(?:[\w.]+:)?Design\.DataContext$/.test(c.name));
  const ddObjs = ddEl ? ddEl.children.filter((c) => !isPropertyElement(c)) : [];
  if (ddObjs.length) {
    out.designData = designObject(ddObjs[0]);
    if (ddObjs.length > 1) out.designData.items = ddObjs.map(designObject);
  }
  const paneProp = PANE_PROPERTY[localName(node.name)];
  if (paneProp) {
    const pane = node.children.find((c) => isPropertyElement(c) && localName(c.name).split('.')[1] === paneProp);
    if (pane) out.paneChildren = contentChildren(pane).map(toWebviewTree);
  }
  return out;
}

// ------------------------------------------------------------------ operations

export type Op =
  | { type: 'setProps'; paths: string[]; changes: Record<string, string | null> }
  | { type: 'insert'; parent: string; tag: string; index?: number; attrs?: Record<string, string>; snippet?: string; slot?: 'content' | 'pane'; ns?: string }
  | { type: 'move'; path: string; parent: string; index?: number; attrs?: Record<string, string | null> }
  | { type: 'remove'; paths: string[] }
  | { type: 'duplicate'; paths: string[] }
  | { type: 'setText'; path: string; value: string }
  | { type: 'zorder'; path: string; where: 'front' | 'back' | 'forward' | 'backward' }
  | { type: 'wrap'; paths: string[]; tag: string; attrs?: Record<string, string>; inner?: { tag: string; attrs?: Record<string, string> }; childAttrs?: Record<string, string>[] }
  | { type: 'unwrap'; path: string };

export interface OpResult {
  edits: TextEdit[];
  /** Path to select after the edit is applied (computed against the NEW tree by the caller). */
  selectHint?: { kind: 'child-of'; parent: string; index: number } | { kind: 'path'; path: string } | { kind: 'after'; path: string };
  error?: string;
}

function resolve(root: AxamlNode | null, p: string): AxamlNode | null {
  return nodeAtPath(root, pathFromString(p));
}

/** Index in parent.children (all element children) corresponding to the index among control children. */
function rawIndex(parent: AxamlNode, controlIndex: number | undefined): number | undefined {
  if (controlIndex === undefined) return undefined;
  const controls = contentChildren(parent);
  if (controlIndex >= controls.length) return undefined;
  return parent.children.indexOf(controls[controlIndex]);
}

/**
 * The attribute a name is written to. A control that already has Name keeps it; otherwise the name is written as
 * x:Name, the form that makes the compiler generate a field for the control in the code-behind.
 */
function realAttrName(node: AxamlNode, name: string): string {
  if (name !== 'Name') return name;
  if (node.attrs.some((a) => a.name === 'Name')) return 'Name';
  return 'x:Name';
}

export function snippetWithAttrs(snippet: string, attrs: Record<string, string | null> | undefined): string {
  if (!attrs || Object.keys(attrs).length === 0) return snippet;
  const { root } = parseAxaml(snippet);
  if (!root) return snippet;
  return applyEdits(snippet, setAttrs(snippet, root, attrs));
}

export function applyOp(text: string, parsed: ParseResult, op: Op): OpResult {
  const root = parsed.root;
  if (!root) return { edits: [], error: 'The document has no root element.' };

  switch (op.type) {
    case 'setProps': {
      const edits: TextEdit[] = [];
      const rules = readSizeRules(root);
      for (const p of op.paths) {
        const n = resolve(root, p);
        if (!n) continue;
        const own = { ...op.changes };
        if (Object.prototype.hasOwnProperty.call(own, TOP_BAR_PROP) && localName(n.name) === 'DrawerPage') {
          const topBar = own[TOP_BAR_PROP];
          delete own[TOP_BAR_PROP];
          edits.push(...setTopBarResource(text, n, topBar));
        }
        // a property with a size rule keeps its every size value in a base Style
        if (rules.queries.length) edits.push(...baseRouting(text, root, n, own, rules));
        const changes: Record<string, string | null> = {};
        for (const [k, v] of Object.entries(own)) {
          changes[realAttrName(n, k)] = v;
          // a value written on the attribute replaces a gradient written as a property element
          const g = gradientOfProperty(n, k);
          if (g) edits.push(...removeNode(text, g.holder));
        }
        edits.push(...setAttrs(text, n, changes));
      }
      return { edits };
    }
    case 'insert': {
      const parent = resolve(root, op.parent);
      if (!parent) return { edits: [], error: 'Drop target not found.' };
      // a control of the project: its xmlns prefix is written on the root when the page has none for its namespace
      let tag = op.tag;
      const nsEdits: TextEdit[] = [];
      if (op.ns) {
        const r = nsPrefixFor(root, op.ns);
        tag = r.prefix + ':' + op.tag;
        if (Object.keys(r.changes).length) nsEdits.push(...setAttrs(text, root, r.changes));
      }
      const snippet = snippetWithAttrs(op.snippet ?? defaultSnippet(tag), op.attrs);
      const paneProp = PANE_PROPERTY[localName(parent.name)];
      if (op.slot === 'pane' && paneProp) {
        const propName = localName(parent.name) + '.' + paneProp;
        const pane = parent.children.find(c => isPropertyElement(c) && localName(c.name).split('.')[1] === paneProp);
        if (!pane) {
          const edits = insertChild(text, parent, `<${propName}>\n${snippet}\n</${propName}>`, 0);
          return { edits };
        }
        const ctrls = contentChildren(pane);
        const idx = op.index === undefined ? ctrls.length : op.index;
        const edits = insertChild(text, pane, snippet, rawIndex(pane, op.index));
        return { edits, selectHint: { kind: 'child-of', parent: pathToString(nodePath(pane)), index: Math.min(idx, ctrls.length) } };
      }
      const ctrls = contentChildren(parent);
      const idx = op.index === undefined ? ctrls.length : op.index;
      const edits = [...nsEdits, ...insertChild(text, parent, snippet, rawIndex(parent, op.index))];
      return { edits, selectHint: { kind: 'child-of', parent: op.parent, index: Math.min(idx, ctrls.length) } };
    }
    case 'move': {
      const node = resolve(root, op.path);
      const parent = resolve(root, op.parent);
      if (!node || !parent || !node.parent) return { edits: [], error: 'Move target not found.' };
      if (isAncestor(node, parent)) return { edits: [], error: 'A control cannot be moved into itself.' };
      const hasAttrChanges = op.attrs && Object.keys(op.attrs).length > 0;
      const sameSpot = node.parent === parent && sameIndex(node, parent, op.index);
      if (sameSpot) {
        // pure attribute change in place (e.g. Margin)
        if (!hasAttrChanges) return { edits: [] };
        const changes: Record<string, string | null> = {};
        for (const [k, v] of Object.entries(op.attrs!)) changes[realAttrName(node, k)] = v;
        return { edits: setAttrs(text, node, changes), selectHint: { kind: 'path', path: op.path } };
      }
      let edits: TextEdit[];
      if (hasAttrChanges) {
        const changes: Record<string, string | null> = {};
        for (const [k, v] of Object.entries(op.attrs!)) changes[realAttrName(node, k)] = v;
        const patched = snippetWithAttrs(nodeSnippet(text, node), changes);
        edits = moveNode(text, node, parent, rawIndex(parent, op.index), patched);
      } else {
        edits = moveNode(text, node, parent, rawIndex(parent, op.index));
      }
      const ctrls = contentChildren(parent);
      let idx = op.index === undefined ? ctrls.length : op.index;
      if (node.parent === parent) {
        const cur = ctrls.indexOf(node);
        if (cur >= 0 && cur < idx) idx -= 1;
      }
      return { edits, selectHint: { kind: 'child-of', parent: op.parent, index: Math.max(0, Math.min(idx, ctrls.length)) } };
    }
    case 'remove': {
      const nodes = op.paths.map((p) => resolve(root, p)).filter((n): n is AxamlNode => !!n && !!n.parent);
      const top = nodes.filter((n) => !nodes.some((o) => o !== n && isAncestor(o, n)));
      const edits: TextEdit[] = [];
      for (const n of top) edits.push(...removeNode(text, n));
      return { edits };
    }
    case 'duplicate': {
      const used = collectNames(root);
      const edits: TextEdit[] = [];
      const nodes = op.paths.map((p) => resolve(root, p)).filter((n): n is AxamlNode => !!n && !!n.parent);
      for (const n of nodes) edits.push(...duplicateNode(text, n, used).edits);
      const last = nodes[nodes.length - 1];
      return { edits, selectHint: last ? { kind: 'after', path: pathToString(nodePath(last)) } : undefined };
    }
    case 'setText': {
      const node = resolve(root, op.path);
      if (!node) return { edits: [] };
      return { edits: setText(text, node, op.value) };
    }
    case 'zorder': {
      const node = resolve(root, op.path);
      if (!node || !node.parent) return { edits: [] };
      const parent = node.parent;
      const ctrls = contentChildren(parent);
      const cur = ctrls.indexOf(node);
      let target: number;
      if (op.where === 'front') target = ctrls.length;
      else if (op.where === 'back') target = 0;
      else if (op.where === 'forward') target = cur + 2;
      else target = cur - 1;
      target = Math.max(0, Math.min(ctrls.length, target));
      if (target === cur || target === cur + 1) return { edits: [] };
      const edits = moveNode(text, node, parent, rawIndex(parent, target));
      let finalIdx = target > cur ? target - 1 : target;
      finalIdx = Math.max(0, Math.min(ctrls.length - 1, finalIdx));
      return { edits, selectHint: { kind: 'child-of', parent: pathToString(nodePath(parent)), index: finalIdx } };
    }
    case 'wrap': {
      const nodes = op.paths.map((p) => resolve(root, p)).filter((n): n is AxamlNode => !!n);
      const r = wrapNodes(text, nodes, op.tag, op.attrs ?? {}, op.inner, op.childAttrs);
      return { edits: r.edits, error: r.error, selectHint: r.selectPath ? { kind: 'path', path: r.selectPath } : undefined };
    }
    case 'unwrap': {
      const node = resolve(root, op.path);
      if (!node) return { edits: [], error: 'That control is no longer in the file.' };
      const r = unwrapNode(text, node);
      return { edits: r.edits, error: r.error, selectHint: r.selectPath ? { kind: 'path', path: r.selectPath } : undefined };
    }
    default:
      return { edits: [], error: 'Unknown operation.' };
  }
}

function sameIndex(node: AxamlNode, parent: AxamlNode, index: number | undefined): boolean {
  if (index === undefined) return false;
  const ctrls = contentChildren(parent);
  const cur = ctrls.indexOf(node);
  return index === cur || index === cur + 1;
}

export function defaultSnippet(tag: string): string {
  return snippetFor(tag) ?? `<${tag} />`;
}

/** Locate the node a selection hint refers to in the NEW document. */
export function resolveHint(root: AxamlNode | null, hint: OpResult['selectHint']): string | null {
  if (!root || !hint) return null;
  if (hint.kind === 'path') return nodeAtPath(root, pathFromString(hint.path)) ? hint.path : null;
  if (hint.kind === 'child-of') {
    const parent = resolve(root, hint.parent);
    if (!parent) return null;
    const ctrls = contentChildren(parent);
    const child = ctrls[Math.min(hint.index, ctrls.length - 1)];
    return child ? pathToString(nodePath(child)) : null;
  }
  // after: the sibling following the original path
  const parts = pathFromString(hint.path);
  parts[parts.length - 1] += 1;
  return nodeAtPath(root, parts) ? pathToString(parts) : null;
}

export { removeAttr, setAttr, insertChild };
