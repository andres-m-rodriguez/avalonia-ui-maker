/**
 * Renaming a style class in text. A class belongs to a control type here (Button.primary), as the class studio
 * edits it: the rename changes the selectors that put the class on that type (its states and template parts
 * included) and the Classes of the controls of that type. A bare class (.primary) is renamed where it stands alone.
 */
import type { TextEdit } from '../../../axaml/edit';
import { AxamlNode, localName, parseAxaml } from '../../../axaml/parser';

/** What a class may be renamed to. */
export const CLASS_PATTERN = /^[A-Za-z_][\w-]*$/;

/**
 * One compound of a selector: an optional ns| prefix and type, then classes, pseudo-classes and names. It follows
 * the start or a combinator (space, >, comma, an opening parenthesis, ^ of a nested style).
 */
const COMPOUND = /(^|[\s>,(~+^])((?:[A-Za-z_][\w]*\|)?)([A-Za-z_][\w]*)?((?:\.[A-Za-z_][\w-]*|:[\w-]+(?:\([^)]*\))?|#[\w-]+)+)/g;

/** The selector with the class renamed in each compound of the type (type '' for compounds with no type). Counts them. */
export function renameClassInSelector(selector: string, type: string, from: string, to: string): { text: string; count: number } {
  let count = 0;
  const cls = new RegExp('\\.' + from.replace(/[-]/g, '\\-') + '(?![\\w-])', 'g');
  const text = selector.replace(COMPOUND, (all, lead: string, ns: string, t: string | undefined, rest: string) => {
    if ((t ?? '') !== type || !cls.test(rest)) return all;
    cls.lastIndex = 0;
    count++;
    return lead + ns + (t ?? '') + rest.replace(cls, '.' + to);
  });
  return { text, count };
}

/** True when a selector in the text puts the class on another type than the given one (or alone, for a type). */
export function classUsedByOthers(text: string, type: string, cls: string): boolean {
  const root = parseAxaml(text).root;
  if (!root) return false;
  const re = new RegExp('\\.' + cls.replace(/[-]/g, '\\-') + '(?![\\w-])');
  let other = false;
  walk(root, (n) => {
    const sel = localName(n.name) === 'Style' ? n.attrs.find((a) => a.name === 'Selector') : undefined;
    if (sel) for (const m of sel.value.matchAll(COMPOUND)) if ((m[3] ?? '') !== type && re.test(m[4])) other = true;
    // a control of another type that wears the class
    if (type && localName(n.name) !== type && classTokens(n).includes(cls)) other = true;
  });
  return other;
}

function walk(n: AxamlNode, fn: (n: AxamlNode) => void): void {
  fn(n);
  n.children.forEach((c) => walk(c, fn));
}

function classTokens(n: AxamlNode): string[] {
  const a = n.attrs.find((x) => x.name === 'Classes');
  const own = a && !a.value.includes('{') ? a.value.split(/[\s,]+/).filter(Boolean) : [];
  return [...own, ...n.attrs.filter((x) => x.name.startsWith('Classes.')).map((x) => x.name.slice(8))];
}

/** How many style rules of the text put the class on the type. */
export function countClassRules(text: string, type: string, cls: string): number {
  const root = parseAxaml(text).root;
  let n = 0;
  if (root) walk(root, (node) => {
    const sel = localName(node.name) === 'Style' ? node.attrs.find((a) => a.name === 'Selector') : undefined;
    if (sel && renameClassInSelector(sel.value, type, cls, cls).count) n++;
  });
  return n;
}

/**
 * Renames the class in the text: in the selectors of its style rules, and in Classes="..." and Classes.name="..."
 * of the controls of the type (every control, for a bare class). Counts rules and controls.
 */
export function renameClassInAxaml(text: string, type: string, from: string, to: string): { text: string; rules: number; controls: number } {
  const root = parseAxaml(text).root;
  if (!root) return { text, rules: 0, controls: 0 };
  const edits: TextEdit[] = [];
  let rules = 0;
  let controls = 0;
  walk(root, (n) => {
    const local = localName(n.name);
    if (local === 'Style') {
      const sel = n.attrs.find((a) => a.name === 'Selector');
      if (sel) {
        const r = renameClassInSelector(text.slice(sel.valueStart, sel.valueEnd), type, from, to);
        if (r.count) { edits.push({ start: sel.valueStart, end: sel.valueEnd, text: r.text }); rules++; }
      }
      return;
    }
    if (type && local !== type) return;
    let hit = false;
    for (const a of n.attrs) {
      if (a.name === 'Classes' && !a.value.includes('{')) {
        const raw = text.slice(a.valueStart, a.valueEnd);
        const next = raw.replace(new RegExp('(^|[\\s,])' + from.replace(/[-]/g, '\\-') + '(?=$|[\\s,])', 'g'), '$1' + to);
        if (next !== raw) { edits.push({ start: a.valueStart, end: a.valueEnd, text: next }); hit = true; }
      } else if (a.name === 'Classes.' + from) {
        edits.push({ start: a.start, end: a.start + a.name.length, text: 'Classes.' + to });
        hit = true;
      }
    }
    if (hit) controls++;
  });
  edits.sort((a, b) => b.start - a.start);
  let out = text;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return { text: out, rules, controls };
}

/** Renames the class where C# adds, removes, sets or tests it by name (Classes.Add("primary") and the like). */
export function renameClassInCSharp(text: string, from: string, to: string): { text: string; count: number } {
  let count = 0;
  const re = new RegExp('(\\bClasses\\s*\\.\\s*(?:Add|Remove|Contains|Set|Toggle)\\s*\\(\\s*")' + from.replace(/[-]/g, '\\-') + '(")', 'g');
  const out = text.replace(re, (_m, a: string, b: string) => { count++; return a + to + b; });
  return { text: out, count };
}
