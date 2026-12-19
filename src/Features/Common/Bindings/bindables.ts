/**
 * What a view's bindings can reach, read from the project's C# files: the class of its data, that class's members,
 * the item classes of its lists, and the project's enums and model classes. Shared by every feature that binds.
 */
import * as fs from 'fs';
import * as path from 'path';
import { MemberInfo, MethodInfo, classifyType, enumValues, maskCSharp, namespaceOf, publicMethods, publicProperties, shortClassName, shortTypeName, unusedMembers } from '../../../axaml/codeBehind';
import { ModelInfo, findModels } from '../../../axaml/formGen';
import { AxamlNode, getAttr, localName, nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import { nsPrefixFor } from '../../../axaml/projectControls';
import type { Ctx } from '../Backend/context';
import { listFiles } from '../Project/projectFiles';
import type { BindInfo, EnumRef } from '../Protocol/types';

/** C# files that are the project's own classes (not generated code). */
export const OWN_CS = (n: string) => /\.cs$/i.test(n) && !/\.(axaml|designer|g|g\.i)\.cs$/i.test(n);

/** The namespace of the class declared with this name anywhere in the project (any folder), or undefined. */
export function classNamespaceInProject(cx: Ctx, short: string): string | undefined {
  const decl = new RegExp('\\b(?:class|record|struct)\\s+' + short + '\\b');
  for (const text of cx.csTexts()) if (decl.test(maskCSharp(text))) return namespaceOf(text);
  return undefined;
}

/**
 * The class whose members can be bound: the x:DataType of the root when present, otherwise the view's own
 * code-behind class.
 */
export function bindables(cx: Ctx): BindInfo | null {
  const root = parseAxaml(cx.text()).root;
  if (!root) return null;
  const dataType = getAttr(root, 'x:DataType')?.value;
  const xClass = getAttr(root, 'x:Class')?.value;
  let className: string | undefined;
  let source = '';
  if (dataType) {
    const t = dataType.replace(/^\{x:Type\s+/, '').replace(/\}$/, '').trim();
    className = shortClassName(t.includes(':') ? t.slice(t.indexOf(':') + 1) : t);
    source = 'x:DataType';
  } else if (xClass) {
    className = shortClassName(xClass);
    source = 'code-behind';
  }
  if (!className || !/^[A-Za-z_]\w*$/.test(className)) return null;
  const info = bindInfoFor(cx, className, source);
  const ownClass = !!xClass && shortClassName(xClass) === className;
  const unused = ownClass ? unusedFor(cx, className) : [];
  return { ...info, ownClass, unused };
}

/** Members of a class (and of the item types of its collections) read from the project's C# files. */
export function bindInfoFor(cx: Ctx, className: string, source: string): BindInfo {
  const texts = cx.csTexts();
  const membersOf = (name: string): MemberInfo[] => {
    const seen = new Map<string, MemberInfo>();
    for (const t of texts) {
      if (!t.includes(name)) continue;
      for (const m of publicProperties(t, name)) if (!seen.has(m.name)) seen.set(m.name, m);
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  };
  const members = membersOf(className);
  const methods: MethodInfo[] = [];
  for (const t of texts) {
    if (!t.includes(className)) continue;
    for (const m of publicMethods(t, className)) if (!methods.some((x) => x.name === m.name)) methods.push(m);
  }
  methods.sort((a, b) => a.name.localeCompare(b.name));
  // members of the item type of every collection, one level deep, with the namespace to import
  const types: Record<string, { ns: string; members: MemberInfo[] }> = {};
  for (const m of members) {
    if (m.kind !== 'collection' || !m.itemType) continue;
    const short = shortTypeName(m.itemType);
    if (types[short] || classifyType(m.itemType).kind !== 'other') continue;
    const decl = new RegExp('\\b(?:class|record|struct)\\s+(?:class\\s+|struct\\s+)?' + short + '\\b');
    const file = texts.find((t) => decl.test(t));
    if (file) types[short] = { ns: namespaceOf(file), members: membersOf(short) };
  }
  return { className, source, props: members.filter((m) => m.kind === 'string').map((m) => m.name), members, types, methods };
}

/** Public members of the view's class that no code or binding in the view refers to. */
export function unusedFor(cx: Ctx, className: string): string[] {
  const src = cx.read(cx.codeBehind());
  if (src === undefined) return [];
  const names = publicProperties(src, className).map((m) => m.name);
  return unusedMembers(src, className, cx.text(), names);
}

/** The enums of the project with their values, for "Choose from enum values". */
export function projectEnums(cx: Ctx): EnumRef[] {
  const out: EnumRef[] = [];
  for (const t of cx.csTexts()) {
    if (!t.includes('enum ')) continue;
    const ns = namespaceOf(t);
    for (const m of t.matchAll(/\benum\s+([A-Za-z_]\w*)/g)) {
      const values = enumValues(t, m[1]);
      if (values && ns && !out.some((x) => x.name === m[1])) out.push({ name: m[1], ns, values });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The classes of the project a form (or an item type) can be made from, read from its .cs files. */
export function projectModels(cx: Ctx): ModelInfo[] {
  const csproj = cx.csproj();
  if (!csproj) return [];
  const dir = path.dirname(csproj);
  const sources: Array<{ file: string; text: string }> = [];
  for (const f of listFiles(dir, OWN_CS, 8).slice(0, 800)) {
    try {
      if (fs.statSync(f).size > 400_000) continue;
    } catch {
      continue;
    }
    const text = cx.read(f);
    if (text !== undefined) sources.push({ file: path.relative(dir, f), text });
  }
  return findModels(sources);
}

/** The DataTemplate inside <List.ItemTemplate> of the control at listPath, or null. */
export function findTemplateNode(root: AxamlNode, listPath: string): AxamlNode | null {
  const list = nodeAtPath(root, pathFromString(listPath));
  if (!list) return null;
  const holder = list.children.find((c) => /\.ItemTemplate$/.test(c.name));
  return holder?.children.find((c) => localName(c.name) === 'DataTemplate') ?? null;
}

/** Binding context of an ItemTemplate: the class named by the DataTemplate's x:DataType. */
export function bindablesForTemplate(cx: Ctx, listPath: string): BindInfo | null {
  const root = parseAxaml(cx.text()).root;
  const dt = root ? findTemplateNode(root, listPath) : null;
  const raw = dt ? getAttr(dt, 'x:DataType')?.value : undefined;
  if (!raw) return null;
  const t = raw.replace(/^\{x:Type\s+/, '').replace(/\}$/, '').trim();
  const className = shortClassName(t.includes(':') ? t.slice(t.indexOf(':') + 1) : t);
  if (!/^[A-Za-z_]\w*$/.test(className)) return null;
  const info = bindInfoFor(cx, className, 'DataTemplate x:DataType');
  const outer = root ? outerScope(cx, root) : undefined;
  return outer ? { ...info, outer } : info;
}

/** The bindables of the session: its item template's class in a template tab, else the view's. */
export function sessionBindables(cx: Ctx): BindInfo | null {
  return cx.session.template ? bindablesForTemplate(cx, cx.session.template.listPath) : bindables(cx);
}

/**
 * The page around an item template, as a binding inside the item reaches it: $parent[prefix:View] finds the view
 * control, and when the view's data is a view model (x:DataType) its DataContext is cast to that type.
 * Undefined when the view's namespace has no xmlns prefix to name it with.
 */
function outerScope(cx: Ctx, root: AxamlNode): BindInfo['outer'] {
  const page = bindables(cx);
  const xClass = getAttr(root, 'x:Class')?.value;
  if (!page || !xClass || !xClass.includes('.')) return undefined;
  const ns = xClass.slice(0, xClass.lastIndexOf('.'));
  const pref = root.attrs.find((a) => a.name.startsWith('xmlns:') && (a.value === 'using:' + ns || new RegExp('^clr-namespace:' + ns.replace(/\./g, '\\.') + '(;|$)').test(a.value)));
  if (!pref) return undefined;
  const view = pref.name.slice(6) + ':' + shortClassName(xClass);
  const dataType = getAttr(root, 'x:DataType')?.value;
  const isView = page.source === 'code-behind' || (dataType !== undefined && shortClassName(dataType.replace(/^.*:/, '')) === shortClassName(xClass));
  const p = isView || !dataType ? '$parent[' + view + ']' : '$parent[' + view + '].((' + dataType + ')DataContext)';
  return { className: page.className, path: p, members: page.members, methods: page.methods ?? [] };
}

const PRIMITIVE_X: Record<string, string> = { string: 'x:String', String: 'x:String', int: 'x:Int32', Int32: 'x:Int32', long: 'x:Int64', Int64: 'x:Int64', short: 'x:Int16', byte: 'x:Byte', double: 'x:Double', Double: 'x:Double', float: 'x:Single', decimal: 'x:Decimal', bool: 'x:Boolean', Boolean: 'x:Boolean' };

/** The x:DataType text for an item type (x:String, local:TodoTask) plus any xmlns it needs, or an error to show. */
export function resolveItemDataType(cx: Ctx, root: AxamlNode, itemType: string): { dataType?: string; nsChanges: Record<string, string>; members?: MemberInfo[]; error?: string } {
  const short = shortTypeName(itemType);
  if (classifyType(itemType).kind !== 'other') return { dataType: PRIMITIVE_X[itemType.replace(/\?$/, '')], nsChanges: {} };
  let t: { ns: string; members: MemberInfo[] } | undefined = bindables(cx)?.types[short];
  if (!t) {
    // a class the page does not reference itself, picked as the item type: look in the whole project
    const found = projectModels(cx).find((m) => m.name === short);
    if (found) t = { ns: found.ns, members: bindInfoFor(cx, short, 'x:DataType').members };
  }
  if (!t) {
    // a class with no property a form can edit yet, or one the page does not reference: look at every declaration
    const ns = classNamespaceInProject(cx, short);
    if (ns !== undefined) t = { ns, members: bindInfoFor(cx, short, 'x:DataType').members };
  }
  if (!t) return { nsChanges: {}, error: 'Could not find the class ' + short + ' in the project (looked in every folder). Create it from Code-behind, Create class.' };
  if (!t.ns) return { nsChanges: {}, error: short + ' is in the global namespace, so x:DataType cannot be written for it.' };
  const r = nsPrefixFor(root, t.ns);
  return { dataType: r.prefix + ':' + short, nsChanges: r.changes, members: t.members };
}

/** The item type of the list's ItemsSource binding, when it binds to a collection property of the view. */
export function expectedItemType(cx: Ctx, root: AxamlNode, listPath: string): string | undefined {
  const list = nodeAtPath(root, pathFromString(listPath));
  const src = list ? getAttr(list, 'ItemsSource')?.value : undefined;
  const m = src ? /^\{\s*(?:Reflection)?Binding\s+(?:Path=)?([A-Za-z_]\w*)\s*[,}]/.exec(src) : null;
  if (!m) return undefined;
  const mem = bindables(cx)?.members.find((x) => x.name === m[1]);
  return mem && mem.kind === 'collection' ? mem.itemType : undefined;
}

/** Describes a template whose x:DataType no longer matches the list's item type, or null when it is current. */
export function staleTemplate(cx: Ctx, root: AxamlNode, listPath: string): { expected: string; current: string } | null {
  const dt = findTemplateNode(root, listPath);
  const itemType = expectedItemType(cx, root, listPath);
  if (!dt || !itemType) return null;
  const r = resolveItemDataType(cx, root, itemType);
  const current = getAttr(dt, 'x:DataType')?.value ?? '';
  if (!r.dataType || r.error || r.dataType === current) return null;
  return { expected: shortTypeName(itemType), current: current.includes(':') ? current.slice(current.indexOf(':') + 1) : current || 'none' };
}

/** Changes when the class the bindings reach changes: the root's x:DataType and x:Class, or the template's x:DataType. */
export function dataTypeKey(cx: Ctx): string {
  const root = parseAxaml(cx.text()).root;
  if (!root) return '';
  const tpl = cx.session.template;
  if (tpl) return getAttr(findTemplateNode(root, tpl.listPath) ?? root, 'x:DataType')?.value ?? '';
  return (getAttr(root, 'x:DataType')?.value ?? '') + '|' + (getAttr(root, 'x:Class')?.value ?? '');
}
