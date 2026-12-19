/**
 * The view's code-behind, backend side: properties, styled and attached properties, commands, renaming and removing
 * members, event handlers, and the plumbing that makes a binding live. Also the project's classes, and new model
 * classes in a folder of the project.
 */
import * as path from 'path';
import { eventsFor } from '../../../axaml/catalog';
import { addAvaloniaPropertyMember, addCommandMember, addHandlerStub, ensureUsing, findClassBody, findMethod, maskCSharp, namespaceOf, publicProperties, relayCommandSource, removeMemberFromCode, renameInBindings, renameMemberInCode, shortClassName, shortTypeName, splitTypeName, uniqueMethodName } from '../../../axaml/codeBehind';
import { ControlProp, PROP_TYPES, modelCs, validIdentifier } from '../../../axaml/controlGen';
import { eolOf, indentUnit, setAttr, setAttrs } from '../../../axaml/edit';
import { getAttr, localName, nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import { nsPrefixFor, readControlProperties } from '../../../axaml/projectControls';
import { makeReactive } from '../../../axaml/reactive';
import { bindToRootName, exposeAttribute } from '../../../axaml/rootBinding';
import { folderNamespace, folderProblem } from '../../../folders';
import type { Ctx } from '../../Common/Backend/context';
import { Handlers, cleanFolder } from '../../Common/Backend/handlers';
import { OWN_CS, bindables, classNamespaceInProject, sessionBindables } from '../../Common/Bindings/bindables';
import { listFiles } from '../../Common/Project/projectFiles';
import { rootNamespace } from '../../Common/Project/views';
import type { ProjectClass } from '../../Common/Protocol/types';

/** Types in the System namespace that the designer can add as a property type. */
const SYSTEM_TYPES = new Set(['DateTime', 'DateOnly', 'TimeOnly', 'TimeSpan', 'DateTimeOffset', 'Guid', 'Uri']);

/** Value types that need no initializer when a non-nullable property is added. */
const VALUE_TYPES = new Set(['bool', 'int', 'long', 'short', 'byte', 'sbyte', 'uint', 'ulong', 'ushort', 'double', 'float', 'decimal', 'char', 'DateTime', 'DateOnly', 'TimeOnly', 'TimeSpan', 'DateTimeOffset', 'Guid']);

/** Types offered for a new property. A name such as TodoTask also works when it is in the code-behind's namespace. */
export const PROPERTY_TYPES = ['string', 'string?', 'bool', 'int', 'double', 'decimal', 'DateTime'];

/** The view's x:Class and its code-behind file, or a toast saying it has none. */
function viewClass(cx: Ctx): { cls: string; xClass: string; cs: string } | undefined {
  const root = parseAxaml(cx.text()).root;
  const xClass = root ? getAttr(root, 'x:Class')?.value : undefined;
  const cs = cx.codeBehind();
  if (!root || !xClass || !cx.exists(cs)) {
    cx.toast('This view has no x:Class code-behind (expected ' + path.basename(cs) + ').');
    return undefined;
  }
  return { cls: shortClassName(xClass), xClass, cs };
}

/**
 * Adds a public property with INotifyPropertyChanged to the view's code-behind class, so it can be bound from
 * the Binding tab. Uses the same generator as the binding action, so the result matches what binding writes.
 */
export function addProperty(cx: Ctx, name: string, valueType: string): boolean {
  const v = viewClass(cx);
  if (!v) return false;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !validIdentifier(name)) {
    cx.toast('"' + name + '" is not a valid C# property name.');
    return false;
  }
  // a plain type, or a generic collection of one (ObservableCollection<NavItem>)
  const collection = /^(?:[A-Za-z_][\w.]*\.)?(ObservableCollection|List|BindingList|AvaloniaList)<\s*[A-Za-z_][\w.]*\??\s*>$/.test(valueType);
  if (!collection && !/^[A-Za-z_][\w.]*\??$/.test(valueType)) {
    cx.toast('"' + valueType + '" is not a type name this designer can write.');
    return false;
  }
  const { cls, cs } = v;
  const src = cx.text(cs);
  const body = findClassBody(src, cls);
  if (!body) {
    cx.toast('Could not find class ' + cls + ' in ' + path.basename(cs) + '.');
    return false;
  }
  const classText = maskCSharp(src).slice(body.open + 1, body.close);
  // a declaration of the same name: a property, field, method or nested type
  if (new RegExp('[\\w>\\]?]\\s+' + name + '\\s*(\\{|=>|;|=|\\()').test(classText)) {
    cx.toast(cls + ' already has a member called ' + name + '.');
    return false;
  }
  const nullable = cx.nullable();
  const eol = eolOf(src);
  const unit = indentUnit(src);
  const ls = src.lastIndexOf('\n', body.classStart - 1) + 1;
  const ind = /^[ \t]*/.exec(src.slice(ls))![0] + unit;
  // a non-nullable string or reference type needs an initializer, or the compiler warns (CS8618)
  // the initializer is written here so the INPC generator can move it onto the backing field
  // a collection is created once and only filled: a read-only property that starts empty, so a bound list is never null
  const init = collection ? ' = new();' : valueType === 'string' ? ' = "";' : nullable && !valueType.endsWith('?') && !VALUE_TYPES.has(valueType) ? ' = default!;' : '';
  const decl = `${ind}public ${valueType} ${name} { get; ${collection ? '' : 'set; '}}${init}`;
  // insert before the closing brace of the class, on its own line
  const closeLine = src.lastIndexOf('\n', body.close - 1) + 1;
  // a blank line separates the new property from the member above it, unless the class has just opened
  const before = src.slice(0, closeLine);
  const lead = /(\n[ \t]*\n|\{[ \t]*\r?\n)$/.test(before) || before.length === 0 ? '' : eol;
  const withProp = before + lead + decl + eol + eol + src.slice(closeLine);
  const res = collection ? { text: withProp, notes: [] as string[] } : makeReactive(withProp, cls, name, { setDataContext: false, nullable, notify: true });
  if (!res) {
    cx.toast('Could not add ' + name + ' to ' + cls + '.');
    return false;
  }
  // the BCL types used by the property types offered here need their namespace (the project may not use implicit usings)
  let text = SYSTEM_TYPES.has(valueType.replace(/\?$/, '')) ? ensureUsing(res.text, 'System') : res.text;
  if (/^ObservableCollection</.test(valueType)) text = ensureUsing(text, 'System.Collections.ObjectModel');
  else if (/^(List|BindingList)</.test(valueType)) text = ensureUsing(text, /^List</.test(valueType) ? 'System.Collections.Generic' : 'System.ComponentModel');
  // a type that lives in another folder (and namespace) of the project: the code-behind needs its using
  const inner = /<\s*([A-Za-z_][\w.]*)/.exec(valueType)?.[1] ?? valueType.replace(/\?$/, '');
  const declNs = classNamespaceInProject(cx, shortTypeName(inner));
  if (declNs && declNs !== namespaceOf(text)) text = ensureUsing(text, declNs);
  cx.replace(text, cs);
  cx.refresh('bindables');
  cx.toast('Added ' + valueType + ' ' + name + ' to ' + cls + '.' + (res.notes.length ? ' ' + res.notes.join(' ') : ''));
  return true;
}

/**
 * Adds a styled property (usable in XAML and animations) or an attached property (set on child elements with
 * local:View.Name) to the view's code-behind class.
 */
export function addAvaloniaProperty(cx: Ctx, name: string, valueType: string, kind: 'styled' | 'attached', twoWay = false, initial?: string): boolean {
  const v = viewClass(cx);
  if (!v) return false;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !validIdentifier(name)) {
    cx.toast('"' + name + '" is not a valid C# name.');
    return false;
  }
  if (!/^[A-Za-z_][\w.]*\??$/.test(valueType)) {
    cx.toast('"' + valueType + '" is not a type name this designer can write.');
    return false;
  }
  const { cls, cs } = v;
  const text0 = addAvaloniaPropertyMember(cx.text(cs), cls, name, valueType, kind, cx.nullable(), twoWay, initial);
  if (text0 === null) {
    cx.toast('Could not add ' + name + ' to ' + cls + ': the class is missing or already has that member.');
    return false;
  }
  cx.replace(SYSTEM_TYPES.has(valueType.replace(/\?$/, '')) ? ensureUsing(text0, 'System') : text0, cs);
  cx.refresh('bindables');
  const usage = kind === 'styled' ? 'Bind a control to it with its Bind list, or set it where the control is used.' : 'Set it on a child with local:' + cls + '.' + name + '="...".';
  cx.toast('Added ' + (kind === 'styled' ? 'styled' : 'attached') + ' property ' + name + ' to ' + cls + '. ' + usage);
  return true;
}

/**
 * Exposes a property of a control inside the view as a property of the view: adds the StyledProperty to the
 * code-behind (starting with the value the control has now, when it is a plain value) and binds the control's
 * property to it through the view's name, so a page that uses the view can set it.
 */
export function exposeProperty(cx: Ctx, nodePathStr: string, prop: string, name: string, valueType: string, twoWay: boolean): boolean {
  const root = parseAxaml(cx.text()).root;
  const node = root && nodePathStr ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
  if (!root || !node || node === root) { cx.toast('Select a control inside the view to expose one of its properties.'); return false; }
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prop)) return false;
  const current = getAttr(node, prop)?.value;
  if (current !== undefined && /^\{\s*(?:Reflection)?Binding\b/.test(current)) { cx.toast(prop + ' is already bound. Clear its binding first.'); return false; }
  const initial = current !== undefined && !current.startsWith('{') ? current : undefined;
  if (!addAvaloniaProperty(cx, name, valueType, 'styled', twoWay, initial)) return false;
  const out = exposeAttribute(cx.text(), nodePathStr, prop, name);
  if (out === null) return false;
  cx.replace(out);
  cx.toast('Exposed ' + prop + ' of ' + (node.name.split(':').pop() ?? 'the control') + ' as ' + name + '. Set it where the view is used: ' + name + '="...".');
  return true;
}

/**
 * For a property the view registers as a StyledProperty: the binding {Binding Name} the designer wrote is changed to
 * {Binding #Root.Name} and the root gets x:Name="Root" (or keeps its own name). A styled property already raises
 * its own change notification, so nothing is added to the code-behind. False when Name is not such a property.
 */
export function bindStyledProperty(cx: Ctx, name: string): boolean {
  const root = parseAxaml(cx.text()).root;
  const xClass = root ? getAttr(root, 'x:Class')?.value : undefined;
  const src = cx.read(cx.codeBehind());
  if (!root || !xClass || src === undefined) return false;
  if (!readControlProperties(src, shortClassName(xClass)).some((p) => p.name === name)) return false;
  const text = cx.text();
  const out = bindToRootName(text, name);
  if (out !== null && out !== text) cx.replace(out);
  return true;
}

/**
 * After {Binding Name} is written: make the data class raise PropertyChanged for Name, and for a view bound
 * to its own code-behind set DataContext and (with compiled bindings) x:DataType, so the binding is live.
 */
export function makeBindingWork(cx: Ctx, prop: string): void {
  const tpl = cx.session.template;
  const info = sessionBindables(cx);
  const root = parseAxaml(cx.text()).root;
  if (!info || !root) return;
  const xClass = getAttr(root, 'x:Class')?.value;
  const viewCls = xClass ? shortClassName(xClass) : undefined;
  // inside an ItemTemplate the context is the item class, never the view itself
  const isView = !tpl && info.className === viewCls;
  const proj = cx.project();
  const nullable = cx.nullable();
  const cb = cx.codeBehind();

  // candidate source files: the code-behind first, then every project file declaring the class
  const files: string[] = [];
  if (isView && cx.exists(cb)) files.push(cb);
  for (const f of listFiles(proj ? proj.dir : path.dirname(cx.file), (n) => n.endsWith('.cs'))) {
    if (!files.some((x) => path.normalize(x).toLowerCase() === path.normalize(f).toLowerCase())) files.push(f);
  }
  const messages: string[] = [];
  for (const f of files) {
    const text = cx.read(f);
    if (text === undefined) continue;
    if (!new RegExp('\\bclass\\s+' + info.className + '\\b').test(text)) continue;
    if (!publicProperties(text, info.className).some((m) => m.name === prop)) continue;
    // collections notify through their own change events, so only DataContext is needed
    const member = info.members.find((m) => m.name === prop);
    const res = makeReactive(text, info.className, prop, { setDataContext: isView, nullable, notify: member?.kind !== 'collection' });
    if (!res) continue;
    if (res.changed) {
      cx.replace(res.text, f);
      messages.push('Made ' + prop + ' notify changes in ' + path.basename(f) + (isView ? ' and set DataContext' : '') + (cx.config.autoSave ? '.' : '. Save the file to keep it.'));
    }
    messages.push(...res.notes);
    break;
  }

  // compiled bindings need x:DataType on the root; a view bound to itself uses its own class
  if (isView && !getAttr(root, 'x:DataType') && xClass && xClass.includes('.') && proj && /<AvaloniaUseCompiledBindingsByDefault>\s*true\s*</i.test(cx.text(proj.csproj))) {
    const ns = xClass.slice(0, xClass.lastIndexOf('.'));
    const { prefix, changes } = nsPrefixFor(root, ns);
    changes['x:DataType'] = prefix + ':' + (viewCls as string);
    cx.edit(setAttrs(cx.text(), root, changes));
    messages.push('Added x:DataType so the compiled binding builds.');
  }
  if (messages.length) cx.toast(messages.join(' '));
}

/**
 * Adds a command to the view's code-behind: `public ICommand {Name}Command` backed by a RelayCommand, and an
 * empty `{Name}()` method that runs when the command executes. RelayCommand.cs is written beside the code-behind
 * when it does not exist yet, and the code-behind gets a using for its namespace when they differ.
 */
export function addCommand(cx: Ctx, name: string): boolean {
  const v = viewClass(cx);
  if (!v) return false;
  // "Save" and "SaveCommand" both give SaveCommand with a Save() method
  const base = name.replace(/Command$/, '');
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(base) || !validIdentifier(base)) {
    cx.toast('"' + name + '" is not a valid C# name for a command.');
    return false;
  }
  const { cls, cs } = v;
  const src = cx.text(cs);
  const nullable = cx.nullable();
  const withMember = addCommandMember(src, cls, base, nullable);
  if (withMember === null) {
    cx.toast(cls + ' already has a member called ' + base + 'Command or ' + base + '.');
    return false;
  }
  const eol = eolOf(src);
  const relayPath = path.join(path.dirname(cs), 'RelayCommand.cs');
  let text = withMember;
  const relay = cx.read(relayPath);
  if (relay === undefined) {
    cx.write(relayPath, relayCommandSource(namespaceOf(src), nullable, eol, indentUnit(src)) + eol);
  } else {
    const relayNs = namespaceOf(relay);
    if (relayNs && relayNs !== namespaceOf(src)) text = ensureUsing(text, relayNs);
  }
  cx.replace(text, cs);
  cx.refresh('bindables');
  cx.toast('Added ' + base + 'Command to ' + cls + '. Bind a button with Command="{Binding ' + base + 'Command}".');
  return true;
}

/** Renames a view's own member: the declaration and uses in the code-behind, and the binding paths in the AXAML. */
export function renameMember(cx: Ctx, from: string, to: string): boolean {
  const info = bindables(cx);
  if (!info || !info.ownClass) { cx.toast('Only members of this view\'s own code-behind class can be renamed here.'); return false; }
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(to) || !validIdentifier(to)) { cx.toast('"' + to + '" is not a valid C# name.'); return false; }
  const cs = cx.codeBehind();
  const cls = info.className;
  const newSrc = renameMemberInCode(cx.text(cs), cls, from, to);
  if (newSrc === null) { cx.toast('Could not rename ' + from + ': ' + to + ' is taken or ' + from + ' is not declared in ' + cls + '.'); return false; }
  const axaml = cx.text();
  const newAxaml = renameInBindings(axaml, from, to);
  cx.replace(newSrc, cs);
  if (newAxaml !== axaml) cx.replace(newAxaml);
  cx.refresh('bindables');
  cx.toast('Renamed ' + from + ' to ' + to + '.');
  return true;
}

/** Removes an unused member of the view's own code-behind class, with its backing field. */
export function removeMember(cx: Ctx, name: string): boolean {
  const info = bindables(cx);
  if (!info || !info.ownClass) return false;
  if (!(info.unused ?? []).includes(name)) { cx.toast(name + ' is still used, so it was not removed.'); return false; }
  const cs = cx.codeBehind();
  const out = removeMemberFromCode(cx.text(cs), info.className, name);
  if (out === null) return false;
  cx.replace(out, cs);
  cx.refresh('bindables');
  cx.toast('Removed ' + name + ' from ' + info.className + '.');
  return true;
}

/** Writes the event attribute and a handler stub in the code-behind, then shows the handler. */
export function wireEvent(cx: Ctx, nodePathStr: string, eventName: string, requested?: string): void {
  const parsed = parseAxaml(cx.text());
  const node = parsed.root ? nodeAtPath(parsed.root, pathFromString(nodePathStr)) : null;
  if (!parsed.root || !node) return;
  const xClass = getAttr(parsed.root, 'x:Class')?.value;
  const cs = cx.codeBehind();
  if (!xClass || !cx.exists(cs)) {
    cx.toast('This file has no x:Class code-behind (expected ' + path.basename(cs) + ').');
    return;
  }
  const local = localName(node.name);
  const evDef = eventsFor(local).find((e) => e.name === eventName);
  const args = splitTypeName(evDef?.args ?? 'Avalonia.Interactivity.RoutedEventArgs');
  const csText = cx.text(cs);
  const existingAttr = getAttr(node, eventName)?.value;
  const base = (getAttr(node, 'Name') ?? getAttr(node, 'x:Name'))?.value ?? local;
  let handler = (requested && requested.trim()) || existingAttr || '';
  if (!handler) handler = uniqueMethodName(csText, `${base}_${eventName}`);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(handler) || !validIdentifier(handler)) {
    cx.toast(`"${handler}" is not a valid C# method name.`);
    return;
  }
  // a new handler uses the short args type name, with the namespace it needs as a using directive
  let csNew = csText;
  if (!findMethod(csText, handler) && args.ns) csNew = ensureUsing(csNew, args.ns);
  const stub = addHandlerStub(csNew, shortClassName(xClass), handler, args.name, cx.nullable());
  if (!stub) {
    cx.toast(`Could not find class "${shortClassName(xClass)}" in ${path.basename(cs)}.`);
    return;
  }
  if (existingAttr !== handler) cx.edit(setAttr(cx.text(), node, eventName, handler));
  if (stub.added || csNew !== csText) cx.replace(stub.text, cs);
  cx.openText(cs, stub.line + (stub.added ? 2 : 0), 8);
}

/** The classes declared in the project's .cs files (any folder), with where they are, for the Code-behind list. */
export function projectClassList(cx: Ctx): ProjectClass[] {
  const csproj = cx.csproj();
  if (!csproj) return [];
  const dir = path.dirname(csproj);
  const out: ProjectClass[] = [];
  for (const f of listFiles(dir, OWN_CS, 8).slice(0, 800)) {
    const text = cx.read(f);
    if (text === undefined || text.length > 400_000) continue;
    const masked = maskCSharp(text);
    const ns = namespaceOf(text);
    const rel = path.relative(dir, f).split(path.sep).join('/');
    const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const re = /\bpublic\s+(?:sealed\s+|abstract\s+|partial\s+)*(?:class|record|struct)\s+([A-Za-z_]\w*)\b(?!\s*<)/g;
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      let props = 0;
      try { props = publicProperties(text, m[1]).length; } catch { /* none */ }
      out.push({ name: m[1], ns, folder, file: rel, props });
    }
  }
  return out.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
}

/**
 * Writes a plain model class (an item type, such as NavItem) in a folder of the project, in the namespace .NET gives
 * that folder, with the properties asked for ("Title:string, Icon:string"). Refuses to overwrite a file or a class.
 */
export function addModelClass(cx: Ctx, msg: { name: string; folder?: string; props: { name: string; type?: string }[] | string; observable?: boolean }): boolean {
  const name = String(msg.name ?? '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !validIdentifier(name)) { cx.toast('"' + name + '" is not a valid C# class name.'); return false; }
  const csproj = cx.csproj();
  const proj = cx.project();
  if (!csproj || !proj) { cx.toast('No project found for this view.'); return false; }
  const folder = cleanFolder(msg.folder);
  const fp = folderProblem(folder);
  if (fp) { cx.toast(fp); return false; }
  if (classNamespaceInProject(cx, name) !== undefined) { cx.toast('A class named ' + name + ' already exists in the project.'); return false; }
  const types = PROP_TYPES as readonly string[];
  const props: ControlProp[] = [];
  const asked: Array<{ name: string; type?: string }> = Array.isArray(msg.props)
    ? msg.props.map((r) => ({ name: String(r.name ?? '').trim(), type: String(r.type ?? 'string') }))
    : String(msg.props ?? '').split(',').map((part) => { const [n, t] = part.split(':').map((x) => x.trim()); return { name: n, type: t }; });
  const seen = new Set<string>();
  for (const { name: n, type: t } of asked) {
    if (n && seen.has(n)) { cx.toast('The property ' + n + ' is on the list twice.'); return false; }
    seen.add(n);
    if (!n) continue;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) || !validIdentifier(n)) { cx.toast('"' + n + '" is not a valid property name.'); return false; }
    props.push({ name: n, type: t && types.includes(t) ? t : 'string' });
  }
  const dir = path.join(proj.dir, ...(folder ? folder.split('/') : []));
  const file = path.join(dir, name + '.cs');
  if (cx.exists(file)) { cx.toast(name + '.cs already exists in ' + (folder || 'the project folder') + '.'); return false; }
  const ns = folderNamespace(rootNamespace(proj), folder);
  cx.write(file, modelCs({ name, ns, model: { mode: 'new', name, ns, observable: msg.observable === true, props } }));
  cx.toast('Created ' + (folder ? folder + '/' : '') + name + '.cs (namespace ' + ns + ').');
  cx.refresh('bindables', 'folders', 'classes');
  return true;
}

export const codeBehindHandlers: Handlers = {
  addProperty: (cx, m) => { addProperty(cx, String(m.name ?? ''), String(m.valueType ?? '')); },
  addStyledProperty: (cx, m) => { addAvaloniaProperty(cx, String(m.name ?? ''), String(m.valueType ?? ''), 'styled', m.twoWay !== false); },
  addAttachedProperty: (cx, m) => { addAvaloniaProperty(cx, String(m.name ?? ''), String(m.valueType ?? ''), 'attached'); },
  exposeProperty: (cx, m) => { exposeProperty(cx, String(m.path ?? ''), String(m.prop ?? ''), String(m.name ?? ''), String(m.valueType ?? ''), m.twoWay !== false); },
  addCommand: (cx, m) => { addCommand(cx, String(m.name ?? '')); },
  renameMember: (cx, m) => { renameMember(cx, String(m.from ?? ''), String(m.to ?? '')); },
  removeMember: (cx, m) => { removeMember(cx, String(m.name ?? '')); },
  wireEvent: (cx, m) => wireEvent(cx, String(m.path ?? ''), String(m.event ?? ''), m.handler),
  createModelClass: (cx, m) => { addModelClass(cx, m); },
};
