// A list's items as a shared resource: <generic:List x:Key="K" x:TypeArguments="p:Item"> in the view's Resources,
// that several lists show with ItemsSource="{StaticResource K}".
import { AxamlNode, getAttr, isPropertyElement, localName, nodeAtPath, parseAxaml, pathFromString } from './parser';
import { applyEdits, eolOf, indentUnit, insertChild, nodeSnippet, removeNode, setAttr, setAttrs } from './edit';
import { nsPrefixFor } from './projectControls';

export const GENERIC_NS = 'clr-namespace:System.Collections.Generic;assembly=System.Collections';

/** The x:DataType of a list's ItemTemplate as written (local:NavItem), when it names a class. */
function templateType(list: AxamlNode): string | undefined {
  const holder = list.children.find((c) => /\.ItemTemplate$/.test(c.name));
  const dt = holder?.children.find((c) => localName(c.name) === 'DataTemplate');
  const raw = dt ? getAttr(dt, 'x:DataType')?.value : undefined;
  return raw && /^[\w]+:[A-Za-z_]\w*$/.test(raw) && !raw.startsWith('x:') ? raw : undefined;
}

/** The keys of the list resources of the file: generic:List elements with an x:Key, and their item type. */
export function listResources(text: string): { key: string; itemType: string }[] {
  const root = parseAxaml(text).root;
  const out: { key: string; itemType: string }[] = [];
  const prefixes = new Set((root?.attrs ?? []).filter((a) => a.value === GENERIC_NS && a.name.startsWith('xmlns:')).map((a) => a.name.slice(6)));
  const walk = (n: AxamlNode) => {
    const [pre, local] = n.name.includes(':') ? n.name.split(':') : ['', n.name];
    const key = getAttr(n, 'x:Key')?.value;
    if (key && local === 'List' && prefixes.has(pre)) out.push({ key, itemType: getAttr(n, 'x:TypeArguments')?.value ?? '' });
    n.children.forEach(walk);
  };
  if (root) walk(root);
  return out;
}

/**
 * Moves the items written in a list into a new list resource of the view and points the list at it: the root gets the
 * xmlns of System.Collections.Generic when it has none, and <Root.Resources> is made when missing.
 */
export function shareListItems(text: string, listPath: string, key: string): { text?: string; error?: string } {
  if (!/^[A-Za-z_]\w*$/.test(key)) return { error: 'Use a key of letters and digits, such as TodoItems.' };
  if (new RegExp('x:Key="' + key + '"').test(text)) return { error: key + ' is already a resource in this file.' };
  let root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  const path = pathFromString(listPath);
  const list = nodeAtPath(root, path);
  if (!list) return { error: 'That list is no longer in the file.' };
  if (getAttr(list, 'ItemsSource')) return { error: 'This list already takes its items from ItemsSource.' };
  const itemType = templateType(list);
  if (!itemType) return { error: 'Give the list an item template for a class first (Item template, then pick the class), so the resource knows what its items are.' };
  const unit = indentUnit(text);
  const eol = eolOf(text);
  const items = list.children.filter((c) => !isPropertyElement(c));
  const body = items.map((c) => nodeSnippet(text, c).split(/\r?\n/).map((l) => unit + l).join(eol)).join(eol);
  // 1. the items leave the list, which now names the resource
  const edits = [...items.flatMap((c) => removeNode(text, c)), ...setAttr(text, list, 'ItemsSource', '{StaticResource ' + key + '}')];
  text = applyEdits(text, edits);
  root = parseAxaml(text).root!;
  // 2. the xmlns of the generic list on the root
  let prefix = root.attrs.find((a) => a.name.startsWith('xmlns:') && a.value === GENERIC_NS)?.name.slice(6);
  if (!prefix) {
    prefix = 'generic';
    for (let i = 2; root.attrs.some((a) => a.name === 'xmlns:' + prefix); i++) prefix = 'generic' + i;
    text = applyEdits(text, setAttr(text, root, 'xmlns:' + prefix, GENERIC_NS));
    root = parseAxaml(text).root!;
  }
  // 3. the resource, in the root's Resources (or the dictionary inside it)
  const resName = root.name + '.Resources';
  if (!root.children.some((c) => c.name === resName)) {
    text = applyEdits(text, insertChild(text, root, '<' + resName + ' />', 0));
    root = parseAxaml(text).root!;
  }
  const res = root.children.find((c) => c.name === resName)!;
  const host = res.children.length === 1 && localName(res.children[0].name) === 'ResourceDictionary' ? res.children[0] : res;
  const open = '<' + prefix + ':List x:Key="' + key + '" x:TypeArguments="' + itemType + '"';
  const snippet = items.length ? open + '>' + eol + body + eol + '</' + prefix + ':List>' : open + ' />';
  text = applyEdits(text, insertChild(text, host, snippet));
  return { text };
}

/** Points a list at an existing list resource of the file, removing the items written in it. */
export function useListResource(text: string, listPath: string, key: string): { text?: string; error?: string } {
  if (!listResources(text).some((r) => r.key === key)) return { error: key + ' is not a list resource of this file.' };
  const root = parseAxaml(text).root;
  const list = root ? nodeAtPath(root, pathFromString(listPath)) : null;
  if (!list) return { error: 'That list is no longer in the file.' };
  const items = list.children.filter((c) => !isPropertyElement(c));
  return { text: applyEdits(text, [...items.flatMap((c) => removeNode(text, c)), ...setAttr(text, list, 'ItemsSource', '{StaticResource ' + key + '}')]) };
}

/**
 * Fills a ComboBox or ListBox with the values of an enum, one <p:Enum>Value</p:Enum> item each, replacing the items it
 * had; the root gets an xmlns for the enum's namespace when it has none.
 */
export function fillWithEnum(text: string, listPath: string, e: { name: string; ns: string; values: string[] }, bindTo?: string): { text?: string; error?: string } {
  if (!e.values.length) return { error: e.name + ' has no values.' };
  let root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  if (!nodeAtPath(root, pathFromString(listPath))) return { error: 'That list is no longer in the file.' };
  const r = nsPrefixFor(root, e.ns);
  if (Object.keys(r.changes).length) { text = applyEdits(text, setAttrs(text, root, r.changes)); root = parseAxaml(text).root!; }
  let list = nodeAtPath(root, pathFromString(listPath))!;
  if (bindTo !== undefined && !/^[A-Za-z_][\w.]*$/.test(bindTo)) return { error: bindTo + ' is not a property name.' };
  if (bindTo) {
    // the choice is the property: SelectedItem binds it; a binding written as ItemsSource and a fixed index go
    text = applyEdits(text, setAttrs(text, list, { ItemsSource: null, SelectedIndex: null, SelectedItem: '{Binding ' + bindTo + ', Mode=TwoWay}' }));
    list = nodeAtPath(parseAxaml(text).root, pathFromString(listPath))!;
  } else if (getAttr(list, 'ItemsSource')) return { error: 'This list takes its items from ItemsSource. Clear it first.' };
  const old = list.children.filter((c) => !isPropertyElement(c));
  if (old.length) { text = applyEdits(text, old.flatMap((c) => removeNode(text, c))); list = nodeAtPath(parseAxaml(text).root, pathFromString(listPath))!; }
  const tag = r.prefix + ':' + e.name;
  for (const v of e.values) {
    text = applyEdits(text, insertChild(text, list, '<' + tag + '>' + v + '</' + tag + '>'));
    list = nodeAtPath(parseAxaml(text).root, pathFromString(listPath))!;
  }
  return { text };
}
