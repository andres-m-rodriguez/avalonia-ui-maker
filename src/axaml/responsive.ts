/**
 * Size rules: property values that differ by the width of the page, written as Avalonia container queries in the
 * root element's own Styles. The root is the container (Container.Name and Container.Sizing="Width"), and each rule
 * finds its control by type and name, as in `StackPanel#cards`.
 *
 * A value written on the control itself beats every style, container queries included, so a control that gets a size
 * rule has that property's value moved into a base Style with the same selector. Edits made for every size then go
 * to that base Style (see baseRouting), and when the last size rule for a property is reset the value moves back onto
 * the control.
 */
import { AxamlNode, getAttr, localName, nodeAtPath, parseAxaml, pathFromString, pathToString, nodePath } from './parser';
import { TextEdit, applyEdits, collectNames, indentUnit, insertChild, removeAttr, removeNode, setAttr, uniqueName } from './edit';

/**
 * The ranges the designer edits. Desktop is the base: the values written for every size. Tablet values apply under
 * 1000 px and Phone values under 600 px; Phone's query is written after Tablet's, so where both set a property Phone
 * wins, and a Tablet value shows on Phone too unless Phone sets its own.
 *
 * Each range is one max-width: in Avalonia 12.2.1 a query joined with "and" acts on its last condition only, so a
 * range with two ends cannot be written as one query.
 */
export const SIZE_RANGES: Record<string, { label: string; query: string; min?: number; max?: number }> = {
  phone: { label: 'Phone', query: 'max-width:599', max: 599 },
  tablet: { label: 'Tablet', query: 'max-width:999', max: 999 },
};

const CONTAINER_NAME = 'page';

export interface SizeQuery {
  query: string;
  min?: number;
  max?: number;
  /** The range this query is, when it is one the designer edits. */
  range?: string;
  /** Values by selector (`Type#Name`), then by property. */
  props: Record<string, Record<string, string>>;
}

export interface SizeRules {
  container: string | null;
  base: Record<string, Record<string, string>>;
  queries: SizeQuery[];
}

/**
 * The widths a query holds for: `max-width:599` or `min-width:1000`. Null for anything else, joined queries
 * included, since Avalonia does not read those as written (see SIZE_RANGES).
 */
export function parseQuery(q: string): { min?: number; max?: number } | null {
  const m = /^\s*(min|max)-width\s*:\s*(\d+(?:\.\d+)?)\s*$/i.exec(q);
  if (!m) return null;
  return m[1].toLowerCase() === 'min' ? { min: parseFloat(m[2]) } : { max: parseFloat(m[2]) };
}

function rangeOf(min: number | undefined, max: number | undefined): string | undefined {
  for (const [k, r] of Object.entries(SIZE_RANGES)) if (r.min === min && r.max === max) return k;
  return undefined;
}

const SELECTOR = /^\s*((?:[\w]+\|)?[A-Za-z_][\w]*)#([A-Za-z_]\w*)\s*$/;

/** `Type#Name` with the type's prefix taken off, or null for a selector the designer does not read. */
function selectorKey(sel: string): string | null {
  const m = SELECTOR.exec(sel);
  if (!m) return null;
  const type = m[1].includes('|') ? m[1].slice(m[1].indexOf('|') + 1) : m[1];
  return type + '#' + m[2];
}

function stylesOf(root: AxamlNode): AxamlNode | undefined {
  return root.children.find((c) => c.name === root.name + '.Styles');
}

function settersOf(style: AxamlNode): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of style.children) {
    if (s.name !== 'Setter') continue;
    const p = getAttr(s, 'Property')?.value;
    const v = getAttr(s, 'Value')?.value;
    if (p && v !== undefined) out[p] = v;
  }
  return out;
}

function addProps(into: Record<string, Record<string, string>>, style: AxamlNode): void {
  if (style.name !== 'Style') return;
  const key = selectorKey(getAttr(style, 'Selector')?.value ?? '');
  if (!key) return;
  into[key] = Object.assign(into[key] ?? {}, settersOf(style));
}

/** The size rules of a document: its base Styles by name and its container queries on widths. */
export function readSizeRules(root: AxamlNode | null): SizeRules {
  const rules: SizeRules = { container: null, base: {}, queries: [] };
  if (!root) return rules;
  rules.container = getAttr(root, 'Container.Name')?.value ?? null;
  const styles = stylesOf(root);
  if (!styles) return rules;
  for (const c of styles.children) {
    if (c.name === 'Style') addProps(rules.base, c);
    else if (c.name === 'ContainerQuery') {
      const name = getAttr(c, 'Name')?.value;
      const query = getAttr(c, 'Query')?.value ?? '';
      const w = parseQuery(query);
      if (!w || !name || name !== rules.container) continue;
      const q: SizeQuery = { query, min: w.min, max: w.max, range: rangeOf(w.min, w.max), props: {} };
      for (const s of c.children) addProps(q.props, s);
      rules.queries.push(q);
    }
  }
  return rules;
}

/** The selector key of a control: its type and name. Null when it has no name. */
export function keyOf(node: AxamlNode): string | null {
  const name = (getAttr(node, 'x:Name') ?? getAttr(node, 'Name'))?.value;
  return name ? localName(node.name) + '#' + name : null;
}

function findByKey(root: AxamlNode, key: string): AxamlNode | null {
  if (keyOf(root) === key) return root;
  for (const c of root.children) {
    const f = findByKey(c, key);
    if (f) return f;
  }
  return null;
}

function xmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function setterXml(prop: string, value: string): string {
  return `<Setter Property="${prop}" Value="${xmlAttr(value)}" />`;
}

/** A Style with one Setter per line, indented with the file's own unit. */
function styleXml(key: string, setters: string[], unit: string): string {
  return `<Style Selector="${key}">\n${setters.map((s) => unit + s).join('\n')}\n</Style>`;
}

function queryXml(container: string, query: string, style: string, unit: string): string {
  return `<ContainerQuery Name="${container}" Query="${query}">\n${style.split('\n').map((l) => unit + l).join('\n')}\n</ContainerQuery>`;
}

/**
 * Properties of these controls that are plain .NET properties in Avalonia 12.2.1, not Avalonia properties, so no
 * Setter can set them: a style that tries fails the build with AVLN3000. Found by reflection over every property the
 * designer's catalog offers.
 */
export const NOT_STYLED: Record<string, string[]> = {
  Grid: ['RowDefinitions', 'ColumnDefinitions'],
  DatePicker: ['Header'],
  TimePicker: ['Header'],
};

/** Properties a style can set; with the control's type, those of NOT_STYLED are left out too. */
export function isStylable(prop: string, type?: string): boolean {
  if (/^(Name|Classes|Styles|Resources)$/.test(prop) || prop.includes(':')) return false;
  return !(type && NOT_STYLED[type] && NOT_STYLED[type].includes(prop));
}

/** Why a property cannot differ by size, and what to do instead. */
export function notStyledMessage(prop: string, type: string): string {
  if (type === 'Grid' && (prop === 'RowDefinitions' || prop === 'ColumnDefinitions')) {
    const what = prop === 'RowDefinitions' ? 'rows' : 'columns';
    return `Grid ${prop} cannot differ by size: Avalonia styles cannot set it. Use Auto ${what} instead and show or hide the controls in them per size, or change their Grid.${prop === 'RowDefinitions' ? 'Row' : 'Column'} per size.`;
  }
  return `${type} ${prop} cannot differ by size: Avalonia styles cannot set it.`;
}

function styleIn(parent: AxamlNode, key: string): AxamlNode | undefined {
  return parent.children.find((c) => c.name === 'Style' && selectorKey(getAttr(c, 'Selector')?.value ?? '') === key);
}

function setterIn(style: AxamlNode, prop: string): AxamlNode | undefined {
  return style.children.find((c) => c.name === 'Setter' && getAttr(c, 'Property')?.value === prop);
}

function queryFor(styles: AxamlNode, container: string, range: string): AxamlNode | undefined {
  const r = SIZE_RANGES[range];
  return styles.children.find((c) => {
    if (c.name !== 'ContainerQuery' || getAttr(c, 'Name')?.value !== container) return false;
    const w = parseQuery(getAttr(c, 'Query')?.value ?? '');
    return !!w && w.min === r.min && w.max === r.max;
  });
}

/** Where a new base Style goes: before the first container query, so the file reads base first. */
function baseIndex(styles: AxamlNode): number | undefined {
  const i = styles.children.findIndex((c) => c.name === 'ContainerQuery');
  return i < 0 ? undefined : i;
}

export interface SizeEditResult {
  text?: string;
  /** The new paths of the edited controls, in the order given. */
  paths?: string[];
  error?: string;
}

/**
 * Sets values that apply only at one range (`phone` or `tablet`) on the controls at `paths`. A null value resets
 * that property at that range. Controls without a name are named first, so the rule can find them.
 */
export function setSizeProps(text: string, paths: string[], range: string, changes: Record<string, string | null>): SizeEditResult {
  const r = SIZE_RANGES[range];
  if (!r) return { error: 'Unknown size: ' + range + '.' };
  let parsed = parseAxaml(text);
  if (!parsed.root) return { error: 'Fix the AXAML errors before editing in the designer.' };
  // a reset (null) is allowed for any property, so a rule that cannot work can still be removed
  const props = Object.entries(changes).filter(([k, v]) => v === null || isStylable(k));
  const unit = indentUnit(text);
  if (!props.length) return { error: 'That property cannot differ by size.' };

  // 1. a name for every control, so a selector can find it
  const used = collectNames(parsed.root);
  const nameEdits: TextEdit[] = [];
  const keys: string[] = [];
  for (const p of paths) {
    const n = nodeAtPath(parsed.root, pathFromString(p));
    if (!n) continue;
    if (n === parsed.root) return { error: 'The page itself is what is measured, so its own values are the same at every size.' };
    const bad = props.find(([k, v]) => v !== null && !isStylable(k, localName(n.name)));
    if (bad) return { error: notStyledMessage(bad[0], localName(n.name)) };
    let key = keyOf(n);
    if (!key) {
      const name = uniqueName(localName(n.name).charAt(0).toLowerCase() + localName(n.name).slice(1), used);
      nameEdits.push(...setAttr(text, n, 'x:Name', name));
      key = localName(n.name) + '#' + name;
    }
    keys.push(key);
  }
  if (!keys.length) return { error: 'Select a control first.' };
  let t = applyEdits(text, nameEdits);
  const root = () => parseAxaml(t).root!;
  const apply = (edits: TextEdit[]) => { t = applyEdits(t, edits); };

  for (const key of keys) {
    for (const [prop, value] of props) {
      if (value !== null) {
        // 2. the root measures its width and is named, once
        let rt = root();
        const container = getAttr(rt, 'Container.Name')?.value ?? CONTAINER_NAME;
        if (!getAttr(rt, 'Container.Name')) apply(setAttr(t, rt, 'Container.Name', container));
        rt = root();
        if (!getAttr(rt, 'Container.Sizing')) apply(setAttr(t, rt, 'Container.Sizing', 'Width'));
        // 3. the root's Styles
        if (!stylesOf(root())) apply(insertChild(t, root(), `<${root().name}.Styles />`, 0));
        // 4. a value on the control would beat the rule: move it into the base Style
        const node = findByKey(root(), key)!;
        const local = getAttr(node, prop);
        if (local) {
          const v = local.value;
          apply(removeAttr(t, node, prop));
          const styles = stylesOf(root())!;
          const base = styleIn(styles, key);
          const bs = base && setterIn(base, prop);
          if (bs) apply(setAttr(t, bs, 'Value', v));
          else if (base) apply(insertChild(t, base, setterXml(prop, v)));
          else apply(insertChild(t, styles, styleXml(key, [setterXml(prop, v)], unit), baseIndex(styles)));
        }
        // 5. the rule
        const styles = stylesOf(root())!;
        const q = queryFor(styles, container, range);
        if (!q) {
          // wider ranges first, so the narrower one, written later, wins where both apply
          const narrower = styles.children.findIndex((c) => {
            if (c.name !== 'ContainerQuery') return false;
            const w = parseQuery(getAttr(c, 'Query')?.value ?? '');
            return !!w && w.max !== undefined && r.max !== undefined && w.max < r.max;
          });
          apply(insertChild(t, styles, queryXml(container, r.query, styleXml(key, [setterXml(prop, value)], unit), unit), narrower < 0 ? undefined : narrower));
          continue;
        }
        const st = styleIn(q, key);
        const s = st && setterIn(st, prop);
        if (s) apply(setAttr(t, s, 'Value', value));
        else if (st) apply(insertChild(t, st, setterXml(prop, value)));
        else apply(insertChild(t, q, styleXml(key, [setterXml(prop, value)], unit)));
      } else {
        resetOne(key, prop);
      }
    }
  }

  function resetOne(key: string, prop: string): void {
    const rt = root();
    const styles = stylesOf(rt);
    const container = getAttr(rt, 'Container.Name')?.value;
    if (!styles || !container) return;
    const q = queryFor(styles, container, range);
    const st = q && styleIn(q, key);
    const s = st && setterIn(st, prop);
    if (!s) return;
    apply(removeNode(t, s));
    let st2 = styleIn(queryFor(stylesOf(root())!, container, range)!, key);
    if (st2 && !st2.children.length) apply(removeNode(t, st2));
    const q2 = queryFor(stylesOf(root())!, container, range);
    if (q2 && !q2.children.length) apply(removeNode(t, q2));
    // no other range sets it: the base value goes back onto the control
    const left = readSizeRules(root());
    if (left.queries.some((qq) => qq.props[key] && qq.props[key][prop] !== undefined)) return;
    const base = styleIn(stylesOf(root())!, key);
    const bs = base && setterIn(base, prop);
    if (!bs) return;
    const v = getAttr(bs, 'Value')?.value ?? '';
    apply(removeNode(t, bs));
    st2 = styleIn(stylesOf(root())!, key);
    if (st2 && !st2.children.length) apply(removeNode(t, st2));
    const node = findByKey(root(), key);
    if (node) apply(setAttr(t, node, prop, v));
    const styles2 = stylesOf(root());
    if (styles2 && !styles2.children.length) apply(removeNode(t, styles2));
  }

  const after = root();
  const newPaths = keys.map((k) => findByKey(after, k)).filter((n): n is AxamlNode => !!n).map((n) => pathToString(nodePath(n)));
  return { text: t, paths: newPaths };
}

/**
 * For an edit made for every size: the changes that must go to the base Style instead of the control, with the text
 * edits that make them. A property with a size rule keeps its every size value in the base Style, since a value on
 * the control would beat the rule. `changes` is left with only what still goes on the control.
 */
export function baseRouting(text: string, root: AxamlNode, node: AxamlNode, changes: Record<string, string | null>, rules?: SizeRules): TextEdit[] {
  const key = keyOf(node);
  if (!key || node === root) return [];
  const r = rules ?? readSizeRules(root);
  const styles = stylesOf(root);
  if (!styles || !r.queries.length) return [];
  const ruled = (prop: string) => r.queries.some((q) => q.props[key] && q.props[key][prop] !== undefined);
  const base = styleIn(styles, key);
  const edits: TextEdit[] = [];
  const added: string[] = [];
  for (const [prop, value] of Object.entries(changes)) {
    if (!isStylable(prop)) continue;
    const bs = base && setterIn(base, prop);
    if (!isStylable(prop, localName(node.name))) {
      // a Setter for it fails the build: drop it, and the value goes on the control
      if (bs) edits.push(...removeNode(text, bs));
      continue;
    }
    if (bs) {
      edits.push(...(value === null ? removeNode(text, bs) : setAttr(text, bs, 'Value', value)));
      delete changes[prop];
    } else if (value !== null && ruled(prop)) {
      added.push(setterXml(prop, value));
      delete changes[prop];
    }
  }
  if (added.length) {
    if (base) edits.push(...insertChild(text, base, added.join('\n')));
    else edits.push(...insertChild(text, styles, styleXml(key, added, indentUnit(text)), baseIndex(styles)));
  }
  return edits;
}
