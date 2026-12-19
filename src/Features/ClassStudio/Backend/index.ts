/**
 * The class studio, backend side: style rules of a class and its states (setters, transitions, animations, the bare
 * look), moving a control's values into a class, deleting a class, and new control classes in C#.
 */
import * as path from 'path';
import { setClassTransitions, setRuleAnimation } from '../../../axaml/classStudio';
import { namespaceOf } from '../../../axaml/codeBehind';
import { ensureComponentPrefix } from '../../../axaml/component';
import { CONTROL_BASES, controlClassSource, validateClassName } from '../../../axaml/controlClass';
import { AxamlNode, getAttr, localName, nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import { editStyleRule, removeStyleClass as removeClassRules, removeStyleRule, setBareLook, setListItemsBare, setManySetters } from '../../../axaml/resources';
import { folderNamespace, folderProblem } from '../../../folders';
import type { Ctx } from '../../Common/Backend/context';
import { Handlers, cleanFolder } from '../../Common/Backend/handlers';
import { rootNamespace } from '../../Common/Project/views';
import type { UiToHost } from '../../Common/Protocol/messages';
import { applyOps } from '../../Designer/Backend';
import { addResources, resourcesFor } from '../../Resources/Backend';
import { listFiles } from '../../Common/Project/projectFiles';
import { CLASS_PATTERN, classUsedByOthers, countClassRules, renameClassInAxaml, renameClassInCSharp } from './renameClass';

/**
 * Sets, changes or removes one setter of a style rule (or several, or the whole rule, its transitions, animation or
 * bare look), in the file the rule came from. The selector can be a state rule, such as Button.primary:pointerover.
 */
export function editStyle(cx: Ctx, msg: UiToHost['editStyle']): boolean {
  if (!cx.csproj()) return false;
  const source = String(msg.source ?? 'App.axaml');
  const file = cx.projectFile(source);
  if (!file) { cx.toast('Cannot find ' + source + ' in the project.'); return false; }
  const original = cx.text(file);
  const selector = String(msg.selector ?? '');
  // a component's state rule names the component with its prefix, which must be declared
  const text = ensureComponentPrefix(original, selector);
  const res = msg.itemsBare !== undefined
    ? setListItemsBare(text, selector, !!msg.itemsBare)
    : msg.bare !== undefined
    ? setBareLook(text, selector, !!msg.bare)
    : Array.isArray(msg.transitions)
    ? setClassTransitions(text, selector, msg.transitions.map((r) => ({ property: String(r.property ?? ''), ms: Number(r.ms) || 200, easing: String(r.easing ?? 'CubicEaseOut') })))
    : 'animation' in msg
    ? setRuleAnimation(text, selector, msg.animation ? { preset: String(msg.animation.preset ?? ''), ms: Number(msg.animation.ms) || 600, iter: Number(msg.animation.iter) } : null)
    : msg.remove
    ? removeStyleRule(text, selector)
    : Array.isArray(msg.setters)
    ? setManySetters(text, selector, msg.setters)
    : editStyleRule(text, selector, String(msg.property ?? ''), msg.value === null ? '' : String(msg.value ?? ''));
  if (res.error !== undefined || res.text === undefined) { cx.toast(res.error ?? 'Could not change the style.'); return false; }
  if (res.text === original) return true;
  cx.replace(res.text, file);
  cx.refresh('resources');
  return true;
}

/**
 * Deletes a whole style class: its rule, its state rules and their template part rules, in every project file that
 * holds them (sources, defaulting to App.axaml). With confirm it asks first.
 */
export function removeStyleClass(cx: Ctx, msg: UiToHost['removeStyleClass']): boolean {
  const base = String(msg.base ?? '').trim();
  if (!/^(?:[A-Za-z_][\w]*)?(?:\.[A-Za-z_][\w-]*)?$/.test(base) || !base) { cx.toast('That is not a style class.'); return false; }
  if (!cx.csproj()) { cx.toast('No project found for this view.'); return false; }
  const sources = [...new Set((Array.isArray(msg.sources) && msg.sources.length ? msg.sources : ['App.axaml']).map(String))];
  if (msg.confirm) {
    cx.confirm('Delete the class ' + base + '?', 'Its rule and all its states are removed from ' + sources.join(', ') + '. Controls keep the class name but lose its look.', 'Delete', { type: 'removeStyleClass', base, sources, confirm: false });
    return false;
  }
  let removed = 0;
  for (const source of sources) {
    const file = cx.projectFile(source);
    if (!file) continue;
    const text = cx.text(file);
    const res = removeClassRules(text, base);
    if (res.error !== undefined || res.text === undefined) { cx.toast(source + ': ' + res.error); continue; }
    if (res.text === text) continue;
    cx.replace(res.text, file);
    removed += res.removed ?? 0;
  }
  cx.refresh('resources');
  cx.toast(removed ? 'Deleted ' + base + ' (' + removed + (removed === 1 ? ' rule' : ' rules') + ').' : 'No rules of ' + base + ' were found.');
  return removed > 0;
}

/** Where a control is after a Styles block was added before it: the same path, or one further when it shifted. */
function findMovedNode(root: AxamlNode, was: AxamlNode, wasPath: string): string | null {
  const same = (n: AxamlNode | null) => !!n && n.name === was.name && (getAttr(n, 'Classes')?.value ?? '') === (getAttr(was, 'Classes')?.value ?? '');
  const parts = pathFromString(wasPath);
  if (same(nodeAtPath(root, parts))) return wasPath;
  if (parts.length) {
    const shifted = [parts[0] + 1, ...parts.slice(1)];
    if (same(nodeAtPath(root, shifted))) return shifted.join('.');
  }
  return null;
}

/**
 * Moves values set on one control into the style of one of its classes: each property is set on the class rule
 * (in the file that holds it, else App.axaml) and then removed from the control, so every control with the class
 * gets it.
 */
export function moveToClass(cx: Ctx, msg: UiToHost['moveToClass']): boolean {
  const cls = String(msg.cls ?? '');
  const nodePathStr = String(msg.path ?? '');
  const props = Array.isArray(msg.props) ? msg.props.map(String) : [];
  if (!/^[A-Za-z_][\w-]*$/.test(cls) || !props.length) return false;
  const root = parseAxaml(cx.text()).root;
  const node = root ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
  if (!node) { cx.toast('That control is no longer in the file.'); return false; }
  const selector = localName(node.name) + '.' + cls;
  const values: Record<string, string> = {};
  for (const property of props) {
    const value = getAttr(node, property)?.value;
    if (value !== undefined && value !== '') values[property] = value;
  }
  const names = Object.keys(values);
  if (!names.length) return false;
  // the file the class editor writes to: a component's own class stays in the component, an app class in the file
  // of its rules (App.axaml when it has none)
  const given = typeof msg.source === 'string' && msg.source ? msg.source : '';
  const rule = resourcesFor(cx).find((r) => r.kind === 'style' && r.key === selector && r.source);
  const source = given || rule?.source || 'App.axaml';
  // off the control first: writing the style can add a Styles block to this same file, which moves the paths
  const changes: Record<string, null> = {};
  for (const p of names) changes[p] = null;
  applyOps(cx, [{ type: 'setProps', paths: [nodePathStr], changes }]);
  const moved: string[] = [];
  const failed: Record<string, string> = {};
  for (const property of names) {
    if (editStyle(cx, { source, selector, property, value: values[property] })) moved.push(property);
    else failed[property] = values[property];
  }
  // a value the class could not take goes back on the control
  if (Object.keys(failed).length) {
    const root2 = parseAxaml(cx.text()).root;
    const back = root2 ? findMovedNode(root2, node, nodePathStr) : null;
    if (back) applyOps(cx, [{ type: 'setProps', paths: [back], changes: failed }]);
  }
  if (!moved.length) return false;
  cx.toast('Moved ' + moved.join(', ') + ' into ' + selector + (source === 'App.axaml' ? '' : ' in ' + path.basename(source)) + '.');
  return true;
}

/**
 * Writes a new control class (a .cs file in a folder of the project) that derives from an Avalonia control and
 * raises events for pointer input. Refuses to overwrite an existing file.
 */
export function addControlClass(cx: Ctx, msg: UiToHost['addControlClass']): boolean {
  const name = String(msg.name ?? '').trim();
  const base = String(msg.base ?? '');
  const events = Array.isArray(msg.events) ? msg.events.map(String) : [];
  const problem = validateClassName(name);
  if (problem) { cx.toast(problem); return false; }
  if (!(CONTROL_BASES as readonly string[]).includes(base)) { cx.toast('"' + base + '" is not a base this designer can write.'); return false; }
  const csproj = cx.csproj();
  if (!csproj) { cx.toast('No project found for this view.'); return false; }
  const folder = cleanFolder(msg.folder);
  const fp = folderProblem(folder);
  if (fp) { cx.toast(fp); return false; }
  const file = path.join(path.dirname(csproj), ...(folder ? folder.split('/') : []), name + '.cs');
  if (cx.exists(file)) { cx.toast(name + '.cs already exists in ' + (folder || 'the project folder') + '.'); return false; }
  // the class joins the namespace of the view when it has one, otherwise the project's namespace
  const proj = cx.project();
  const cb = cx.read(cx.codeBehind());
  const ns = folder ? folderNamespace(proj?.name ? rootNamespace(proj) : path.basename(csproj, '.csproj'), folder) : cb !== undefined ? namespaceOf(cb) : path.basename(csproj, '.csproj');
  cx.write(file, controlClassSource(ns, name, base, events, cx.nullable()));
  cx.toast('Created ' + name + '.cs (' + (events.length ? events.length + ' event' + (events.length === 1 ? '' : 's') : 'no events') + ').');
  return true;
}

/**
 * Renames a style class of a control type (Button.primary to Button.accent): its rules, their states and template
 * parts, and the Classes of the controls of that type. A class with a rule in a dictionary (App.axaml, a
 * ResourceDictionary, a Styles file) reaches the whole project; one whose rules all sit in views (a component's
 * own class) only reaches those views. C# that adds or tests the class by name follows when no other type uses it.
 * With no new name it asks for one first.
 */
export function renameClass(cx: Ctx, msg: UiToHost['renameClass']): boolean {
  const type = String(msg.control ?? '');
  const from = String(msg.cls ?? '').trim();
  const label = (c: string) => (type || '') + '.' + c;
  if (!CLASS_PATTERN.test(from) || (type && !/^[A-Za-z_]\w*$/.test(type))) { cx.toast('That is not a style class.'); return false; }
  const csproj = cx.csproj();
  if (!csproj) { cx.toast('No project found for this view.'); return false; }
  const dir = path.dirname(csproj);
  const all = listFiles(dir, (n) => n.toLowerCase().endsWith('.axaml'));
  const texts = new Map<string, string>();
  for (const f of all) { const t = cx.read(f); if (t !== undefined) texts.set(f, t); }
  const ruleFiles = [...texts].filter(([, t]) => countClassRules(t, type, from) > 0).map(([f]) => f);
  if (!ruleFiles.length) { cx.toast('No rules of ' + label(from) + ' were found.'); return false; }
  const isDictionary = (t: string) => { const r = parseAxaml(t).root; return !!r && ['ResourceDictionary', 'Styles', 'Application'].includes(localName(r.name)); };
  const projectWide = ruleFiles.some((f) => isDictionary(texts.get(f)!));
  const scope = projectWide ? [...texts.keys()] : ruleFiles;
  const taken = (c: string) => scope.some((f) => countClassRules(texts.get(f)!, type, c) > 0);
  if (msg.to === undefined) {
    // the names it cannot take: every class of the type that has a rule
    const others = new Set<string>();
    for (const r of resourcesFor(cx)) {
      const m = r.kind === 'style' ? /^([A-Za-z_]\w*)?\.([A-Za-z_][\w-]*)/.exec(r.key) : null;
      if (m && (m[1] ?? '') === type && m[2] !== from) others.add(m[2]);
    }
    cx.prompt({
      title: 'Rename ' + label(from),
      prompt: 'New name for the class. Its rules, their states, and the controls that have it are renamed too.',
      value: from,
      pattern: CLASS_PATTERN.source,
      patternMessage: 'Use letters, digits, hyphens and underscores, such as primary.',
      taken: [...others],
      takenMessage: 'is already a class of ' + (type || 'every control') + '.',
      field: 'to',
      then: { type: 'renameClass', control: type, cls: from },
    });
    return false;
  }
  const to = String(msg.to).trim();
  if (to === from) return false;
  if (!CLASS_PATTERN.test(to)) { cx.toast('"' + to + '" is not a class name. Use letters, digits, hyphens and underscores, such as primary.'); return false; }
  if (taken(to)) { cx.toast(label(to) + ' already exists. Pick another name.'); return false; }

  let rules = 0;
  let controls = 0;
  const files = new Set<string>();
  const shared = scope.some((f) => classUsedByOthers(texts.get(f)!, type, from));
  for (const f of scope) {
    const r = renameClassInAxaml(texts.get(f)!, type, from, to);
    if (r.rules || r.controls) { cx.replace(r.text, f); rules += r.rules; controls += r.controls; files.add(f); }
  }
  // C# that names the class: the project for a shared class, else the code-behind of the views it reaches
  let code = 0;
  if (!shared) {
    const cs = projectWide ? listFiles(dir, (n) => /\.cs$/i.test(n), 8) : scope.map((f) => f + '.cs').filter((f) => cx.exists(f));
    for (const f of cs) {
      const t = cx.read(f);
      if (t === undefined) continue;
      const r = renameClassInCSharp(t, from, to);
      if (r.count) { cx.replace(r.text, f); code += r.count; files.add(f); }
    }
  }
  cx.refresh('resources');
  const parts = [rules + (rules === 1 ? ' rule' : ' rules'), ...(controls ? [controls + (controls === 1 ? ' control' : ' controls')] : []), ...(code ? [code + ' in code'] : [])];
  cx.toast('Renamed ' + label(from) + ' to ' + label(to) + ': ' + parts.join(', ') + (files.size > 1 ? ' in ' + files.size + ' files' : '') + '.' + (shared ? ' Other controls also use ' + from + ', so they and C# keep it.' : ''));
  return true;
}

export const classStudioHandlers: Handlers = {
  renameClass: (cx, m) => { renameClass(cx, m); },
  editStyle: (cx, m) => { editStyle(cx, m); },
  removeStyleClass: (cx, m) => { removeStyleClass(cx, m); },
  moveToClass: (cx, m) => { moveToClass(cx, m); },
  addControlClass: (cx, m) => { addControlClass(cx, m); },

  /**
   * Saves the colour a class property has as a brush resource with a Light and a Dark tone in App.axaml, and points the
   * property at it with {DynamicResource Name}. The resource goes first so the rule never points at a missing key.
   */
  saveColorResource(cx, msg) {
    const name = String(msg.name ?? '').trim();
    if (!/^[A-Za-z_][\w]*$/.test(name)) { cx.toast('Use a name of letters and digits, such as PrimaryBackground.'); return; }
    const light = String(msg.light ?? '').trim();
    const dark = String(msg.dark ?? '').trim();
    if (!addResources(cx, { kind: 'brush', items: [{ name, value: light, theme: 'Light' }, { name, value: dark, theme: 'Dark' }] })) return;
    editStyle(cx, { source: msg.source, selector: msg.selector, property: msg.property, value: '{DynamicResource ' + name + '}' });
  },
};
