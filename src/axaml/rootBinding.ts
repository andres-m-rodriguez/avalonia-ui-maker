/**
 * Binds to a property of the view itself. A UserControl that registers a StyledProperty (SearchValue) is read by
 * its own controls through the view's name, {Binding #Root.SearchValue}, because their DataContext is whatever the
 * page that uses the control passes down, not the control.
 */

import { applyEdits, setAttr } from './edit';
import { getAttr, nodeAtPath, parseAxaml, pathFromString } from './parser';

/** The name the view's root has, or null. */
export function rootName(text: string): string | null {
  const root = parseAxaml(text).root;
  return root ? getAttr(root, 'x:Name')?.value ?? getAttr(root, 'Name')?.value ?? null : null;
}

/**
 * Exposes a property of an inner control: the attribute at this path becomes {Binding #Root.Name}, and the root is
 * named when it has no name. Null when the path is not an element below the root.
 */
export function exposeAttribute(text: string, nodePath: string, prop: string, name: string): string | null {
  const parsed = parseAxaml(text);
  if (!parsed.root || !nodePath) return null;
  const node = nodeAtPath(parsed.root, pathFromString(nodePath));
  if (!node || node === parsed.root) return null;
  const el = rootName(text) ?? 'Root';
  let out = applyEdits(text, setAttr(text, node, prop, '{Binding #' + el + '.' + name + '}'));
  if (!rootName(out)) {
    const again = parseAxaml(out).root;
    if (!again) return null;
    out = applyEdits(out, setAttr(out, again, 'x:Name', el));
  }
  return out;
}

/**
 * Points every {Binding Name...} at the view: names the root (x:Name="Root", or the name it has) and writes
 * {Binding #Root.Name...}. Bindings that already name an element are left alone. Null when the file cannot be read.
 */
export function bindToRootName(text: string, name: string): string | null {
  const parsed = parseAxaml(text);
  if (!parsed.root) return null;
  let out = text;
  let el = rootName(text);
  if (!el) {
    el = 'Root';
    out = applyEdits(out, setAttr(out, parsed.root, 'x:Name', el));
  }
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return out.replace(new RegExp('\\{Binding(\\s+)(?:Path=)?' + esc + '(?=[\\s,}])', 'g'), '{Binding$1#' + el + '.' + name);
}
