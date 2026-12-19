/**
 * Resources, backend side: the resources and styles a view can use (its own, the project's dictionaries, the Fluent
 * theme), and adding, changing and deleting them.
 */
import * as path from 'path';
import { windowsAccent } from '../../../accent';
import { readRuleMotion, setBrushTone, setResourceValue } from '../../../axaml/classStudio';
import { FONT_VALUE } from '../../../axaml/fontFile';
import { parseGradient } from '../../../axaml/gradient';
import { AxamlNode, getAttr, localName, parseAxaml, pathFromString } from '../../../axaml/parser';
import { RESOURCE_KINDS, ResourceSpec, addResourceToApp, addResourceToElement, removeResource, removeStyleRule, styleSelector, validateSpec } from '../../../axaml/resources';
import { editStyle, removeStyleClass } from '../../ClassStudio/Backend';
import type { Ctx } from '../../Common/Backend/context';
import type { Handlers } from '../../Common/Backend/handlers';
import { listFiles } from '../../Common/Project/projectFiles';
import type { ResourceInfo } from '../../Common/Protocol/types';
import { applyOps } from '../../Designer/Backend';
import { KEY_PATTERN, definesKey, renameKeyDefinitions, renameKeyInCSharp, renameKeyReferences } from './rename';

/**
 * Fluent theme keys. Only names confirmed to exist in Avalonia.Themes.Fluent 12.2 are listed here, so picking one
 * from the dropdown always resolves at runtime. The values are the light theme's, used to preview the key on the
 * canvas; the accent ones are replaced by the Windows accent colour when it can be read (see fluentResources).
 */
export const FLUENT_RESOURCES: ResourceInfo[] = [
  { key: 'SystemAccentColor', kind: 'color', value: '#0078D7', source: 'Fluent theme' },
  { key: 'SystemControlForegroundBaseHighBrush', kind: 'brush', value: '#000000', source: 'Fluent theme' },
  { key: 'SystemControlHighlightAccentBrush', kind: 'brush', value: '#0078D7', source: 'Fluent theme' },
  { key: 'SystemControlBackgroundChromeMediumLowBrush', kind: 'brush', value: '#F2F2F2', source: 'Fluent theme' },
  { key: 'SystemControlBackgroundChromeMediumBrush', kind: 'brush', value: '#E6E6E6', source: 'Fluent theme' },
  { key: 'SystemControlBackgroundAltHighBrush', kind: 'brush', value: '#FFFFFF', source: 'Fluent theme' },
  { key: 'ControlCornerRadius', kind: 'corner', value: '3', source: 'Fluent theme' },
];

let accentCache: string | null | undefined;
/** The Fluent keys with their preview values, the accent ones taking the system accent colour as Avalonia does. */
export function fluentResources(accent: () => string | undefined = windowsAccent): ResourceInfo[] {
  if (accentCache === undefined) accentCache = accent() ?? null;
  const a = accentCache ? accentCache.toUpperCase() : null;
  return FLUENT_RESOURCES.map((r) => (a && (r.key === 'SystemAccentColor' || r.key === 'SystemControlHighlightAccentBrush') ? { ...r, value: a } : { ...r }));
}

/**
 * Resources defined in the project's AXAML dictionaries (App.axaml and any ResourceDictionary or Styles file) and the
 * open view's own, then the Fluent theme keys. Unsaved editor content is used where a file is open.
 */
export function resourcesFor(cx: Ctx): ResourceInfo[] {
  const csproj = cx.csproj();
  if (!csproj) return fluentResources();
  const dir = path.dirname(csproj);
  const out: ResourceInfo[] = [];
  const seen = new Set<string>();
  const kindOf = (local: string): ResourceInfo['kind'] => {
    if (local.endsWith('Brush')) return 'brush';
    const map: Record<string, ResourceInfo['kind']> = { Color: 'color', CornerRadius: 'corner', Thickness: 'thickness', Double: 'number', FontFamily: 'font' };
    return map[local] ?? 'other';
  };
  // this view first: its own resources are the nearest, so they win over a project key with the same name
  const self = path.normalize(cx.file).toLowerCase();
  const files = listFiles(dir, (n) => n.toLowerCase().endsWith('.axaml'));
  files.sort((a, b) => (path.normalize(a).toLowerCase() === self ? -1 : path.normalize(b).toLowerCase() === self ? 1 : 0));
  for (const f of files) {
    const text = cx.read(f);
    if (text === undefined) continue;
    const root = parseAxaml(text).root;
    if (!root) continue;
    const isDictionary = ['ResourceDictionary', 'Styles', 'Application'].includes(localName(root.name));
    // a view's resources only reach that view, so only the open view's <X.Resources> and <X.Styles> are listed
    if (!isDictionary && path.normalize(f).toLowerCase() !== self) continue;
    const rel = path.relative(dir, f);
    const visit = (n: AxamlNode, theme?: string) => {
      // <ResourceDictionary.ThemeDictionaries>: each keyed dictionary inside holds the values of one variant
      if (/\.ThemeDictionaries$/.test(localName(n.name))) {
        for (const d of n.children) {
          const variant = getAttr(d, 'x:Key')?.value;
          d.children.forEach((c) => visit(c, variant));
        }
        return;
      }
      // a style (such as Button.primary) is listed by its selector, with what it sets
      const selector = localName(n.name) === 'Style' ? getAttr(n, 'Selector')?.value : undefined;
      if (selector) {
        // a Setter holding an element (a Template) has no Value: it is marked, not offered as text
        const setters = n.children.filter((c) => localName(c.name) === 'Setter').map((c) => ({ property: getAttr(c, 'Property')?.value ?? '', value: getAttr(c, 'Value')?.value ?? '', ...(c.children.length ? { element: true } : {}) }));
        out.push({ key: selector, kind: 'style', value: setters.filter((x) => !x.element).map((x) => x.property + ': ' + x.value).join(', '), source: rel, setters, ...readRuleMotion(n) });
      }
      const key = getAttr(n, 'x:Key')?.value;
      if (key && theme) {
        const own = n.texts.map((t) => t.value).join('').trim();
        const g = parseGradient(n) ?? undefined;
        const tv = { value: g ? localName(n.name) : (getAttr(n, 'Color')?.value ?? getAttr(n, 'Brush')?.value ?? getAttr(n, 'Value')?.value ?? own), ...(g ? { gradient: g } : {}) };
        const have = out.find((r) => r.key === key && r.kind !== 'style');
        if (have) (have.themes = have.themes ?? {})[theme] = tv;
        else {
          seen.add(key);
          out.push({ key, kind: kindOf(localName(n.name)), value: tv.value, source: rel, themes: { [theme]: tv }, ...(g ? { gradient: g } : {}) });
        }
      } else if (key && !seen.has(key)) {
        seen.add(key);
        const t = n.texts.map((x) => x.value).join('').trim();
        const value = getAttr(n, 'Color')?.value ?? getAttr(n, 'Brush')?.value ?? getAttr(n, 'Value')?.value ?? t;
        const gradient = parseGradient(n) ?? undefined;
        out.push({ key, kind: kindOf(localName(n.name)), value: gradient ? localName(n.name) : value, source: rel, ...(gradient ? { gradient } : {}) });
      }
      n.children.forEach((c) => visit(c, theme));
    };
    if (isDictionary) visit(root);
    else {
      const holders = (n: AxamlNode) => {
        if (/\.(Resources|Styles)$/.test(localName(n.name))) visit(n);
        else n.children.forEach(holders);
      };
      holders(root);
    }
  }
  return [...out, ...fluentResources().filter((r) => !seen.has(r.key))];
}

/** A file of the project named by a resource's source, or a toast saying it is not there. */
function sourceFile(cx: Ctx, source: string): string | undefined {
  const file = cx.projectFile(source);
  if (!file) cx.toast('Cannot find ' + source + ' in the project.');
  return file;
}

/** App.axaml of the project, or a toast saying why there is none. */
function appFile(cx: Ctx): string | undefined {
  if (!cx.csproj()) { cx.toast('No project found for this view.'); return undefined; }
  const p = cx.projectFile('App.axaml');
  if (!p) cx.toast('This project has no App.axaml to add resources to.');
  return p;
}

/**
 * Adds a list of colours, brushes or fonts to App.axaml in one edit, for one theme or for always. A name that is taken
 * or a value that is not a colour is skipped and reported, the rest are still added.
 */
export function addResources(cx: Ctx, msg: { kind: string; theme?: string; items: { name: string; value: string; theme?: string }[] }): boolean {
  const kind = msg.kind === 'color' ? 'color' : msg.kind === 'brush' ? 'brush' : msg.kind === 'font' ? 'font' : '';
  const theme = msg.theme === 'Light' || msg.theme === 'Dark' ? msg.theme : undefined;
  const items = Array.isArray(msg.items) ? msg.items.slice(0, 300) : [];
  if (!kind || !items.length) return false;
  const app = cx.csproj() ? cx.projectFile('App.axaml') : undefined;
  if (!app) { cx.toast('This project has no App.axaml to add resources to.'); return false; }
  let text = cx.text(app);
  let added = 0;
  const skipped: string[] = [];
  for (const it of items) {
    const o = it ?? ({} as { name?: unknown; value?: unknown; theme?: unknown });
    const own = o.theme === 'Light' || o.theme === 'Dark' ? o.theme : theme;
    const key = String(o.name ?? '').trim();
    const value = String(o.value ?? '').trim();
    if (kind === 'font' ? !FONT_VALUE.test(value) : !/^#[0-9a-fA-F]{3,8}$/.test(value) && !/^[A-Za-z]+$/.test(value)) { skipped.push(key || value); continue; }
    const res = addResourceToApp(text, own ? { kind, key, value, theme: own } : { kind, key, value });
    if (res.text === undefined) { skipped.push(key); continue; }
    text = res.text;
    added++;
  }
  if (added) {
    cx.replace(text, app);
    cx.refresh('resources');
  }
  const where = theme ? ' to the ' + theme + ' theme in App.axaml' : ' to App.axaml';
  const pairs = items.filter((i) => i?.theme === 'Light' || i?.theme === 'Dark').length;
  const noun = kind === 'brush' ? (added === 1 ? ' brush' : ' brushes') : kind === 'font' ? (added === 1 ? ' font' : ' fonts') : (added === 1 ? ' colour' : ' colours');
  cx.toast(added ? 'Added ' + added + noun + where + (pairs ? ', ' + pairs + ' of them for one theme' : '') + (skipped.length ? ', skipped ' + skipped.join(', ') : '') + '.' : 'Nothing was added' + (skipped.length ? ': skipped ' + skipped.join(', ') : '') + '.');
  return added > 0;
}

/**
 * Adds a resource (colour, brush, corner radius, thickness, number) to App.axaml, the view or one control, or sets a
 * property of a style (control or class), in the file of its rule.
 */
export function addResource(cx: Ctx, msg: { kind: string; name: string; value: string; control?: string; property?: string; scope?: string; theme?: string; targetPath?: string; applyTo?: { paths: string[]; prop: string } | null }): boolean {
  const kind = String(msg.kind ?? '');
  if (!(RESOURCE_KINDS as readonly string[]).includes(kind)) { cx.toast('Unknown resource kind "' + kind + '".'); return false; }
  const spec = (kind === 'styleClass' || kind === 'styleType'
    ? { kind, control: String(msg.control ?? 'Button').trim(), cls: String(msg.name ?? '').trim(), property: String(msg.property ?? ''), value: String(msg.value ?? '') }
    : { kind, key: String(msg.name ?? '').trim(), value: String(msg.value ?? '') }) as ResourceSpec;
  if (spec.kind === 'styleClass' || spec.kind === 'styleType') {
    const problem = validateSpec(spec);
    if (problem) { cx.toast(problem); return false; }
    // the class already has a rule somewhere in the project: the property goes on that rule, in its file
    const selector = styleSelector(spec);
    const rule = resourcesFor(cx).find((r) => r.kind === 'style' && r.key === selector && r.source);
    const source = rule?.source ?? 'App.axaml';
    if (source === 'App.axaml' && !appFile(cx)) return false;
    const ok = editStyle(cx, { source, selector, property: spec.property, value: spec.value });
    if (ok) cx.toast('Set ' + spec.property + ' on ' + selector + (source === 'App.axaml' ? '' : ' in ' + source) + '.');
    return ok;
  }
  // where the resource lives: App.axaml (the whole app), this view (<Root.Resources>) or one control
  const scope = String(msg.scope ?? 'app');
  const key = (spec as { key: string }).key;
  // a value for one theme variant lives in the ThemeDictionaries of App.axaml
  const theme = msg.theme === 'Light' || msg.theme === 'Dark' ? msg.theme : undefined;
  if (theme) {
    if (scope !== 'app') { cx.toast('A Light or Dark value goes to App.axaml.'); return false; }
    spec.theme = theme;
  }
  const applyTo = msg.applyTo ?? null;
  const applyPaths = applyTo && Array.isArray(applyTo.paths) ? applyTo.paths.map(String) : [];
  const applyProp = applyTo ? String(applyTo.prop ?? '') : '';
  const appliedNote = applyPaths.length && applyProp ? ' and set ' + applyProp + ' to use it' : '';
  if (scope === 'page' || scope === 'control') {
    const elementPath = scope === 'page' ? [] : pathFromString(String(msg.targetPath ?? ''));
    const res = addResourceToElement(cx.text(), elementPath, spec, applyPaths.length && applyProp ? { paths: applyPaths.map(pathFromString), prop: applyProp } : undefined);
    if (res.error !== undefined || res.text === undefined) { cx.toast(res.error ?? 'Could not add the resource.'); return false; }
    cx.replace(res.text);
    cx.refresh('resources');
    cx.toast('Added ' + key + (scope === 'page' ? ' to this page' : ' to the control') + appliedNote + '.');
    return true;
  }
  const app = appFile(cx);
  if (!app) return false;
  const res = addResourceToApp(cx.text(app), spec);
  if (res.error !== undefined || res.text === undefined) { cx.toast(res.error ?? 'Could not add the resource.'); return false; }
  cx.replace(res.text, app);
  // the property edit is attributes only, so the paths the webview sent are still right
  if (applyPaths.length && /^[A-Za-z_][\w.]*$/.test(applyProp)) applyOps(cx, [{ type: 'setProps', paths: applyPaths, changes: { [applyProp]: '{DynamicResource ' + key + '}' } }]);
  cx.refresh('resources');
  cx.toast('Added ' + key + ' to App.axaml' + appliedNote + '.');
  return true;
}

/**
 * Renames a resource: its definition (every theme variant) and every use the rename can reach. A resource of a
 * dictionary (App.axaml, a ResourceDictionary, a Styles file) reaches the whole project, except files that define
 * their own resource with that key; a resource of a view only reaches that view and its code-behind.
 * With no new name it asks for one first.
 */
export function renameResource(cx: Ctx, msg: { key: string; source: string; to?: string }): boolean {
  const from = String(msg.key ?? '').trim();
  const source = String(msg.source ?? '');
  if (!from || !source || source === 'Fluent theme') { cx.toast('Only your own resources can be renamed. Make your own with another key instead.'); return false; }
  const csproj = cx.csproj();
  if (!csproj) { cx.toast('No project found for this view.'); return false; }
  const file = cx.projectFile(source);
  if (!file) { cx.toast(source + ' was not found.'); return false; }
  const taken = resourcesFor(cx).filter((r) => r.kind !== 'style' && r.source !== 'Fluent theme').map((r) => r.key).filter((k) => k !== from);
  if (msg.to === undefined) {
    cx.prompt({
      title: 'Rename ' + from,
      prompt: 'New key for ' + from + '. Every {DynamicResource ' + from + '} and {StaticResource ' + from + '} it reaches is renamed too.',
      value: from,
      pattern: KEY_PATTERN.source,
      patternMessage: 'Use letters, digits and underscores, such as PrimaryBackground.',
      taken,
      takenMessage: 'is already a resource in this project.',
      field: 'to',
      then: { type: 'renameResource', key: from, source },
    });
    return false;
  }
  const to = String(msg.to).trim();
  if (to === from) return false;
  if (!KEY_PATTERN.test(to)) { cx.toast('"' + to + '" is not a key. Use letters, digits and underscores, such as PrimaryBackground.'); return false; }
  if (taken.includes(to)) { cx.toast(to + ' is already a resource in this project.'); return false; }

  const own = renameKeyDefinitions(cx.text(file), from, to);
  if (!own.count) { cx.toast(from + ' was not found in ' + source + '.'); return false; }
  const root = parseAxaml(cx.text(file)).root;
  const projectWide = !!root && ['ResourceDictionary', 'Styles', 'Application'].includes(localName(root.name));
  const dir = path.dirname(csproj);
  // the AXAML files the resource reaches, its own file first
  const axaml = projectWide ? [file, ...listFiles(dir, (n) => n.toLowerCase().endsWith('.axaml')).filter((f) => path.normalize(f).toLowerCase() !== path.normalize(file).toLowerCase())] : [file];
  let uses = 0;
  const files = new Set<string>();
  const shadowed: string[] = [];
  const reached: string[] = [];
  for (const f of axaml) {
    const text = f === file ? own.text : cx.read(f);
    if (text === undefined) continue;
    if (f !== file && definesKey(text, from)) { shadowed.push(path.relative(dir, f)); continue; }
    const r = renameKeyReferences(text, from, to);
    if (f === file) cx.replace(r.text, f);
    else if (r.count) cx.replace(r.text, f);
    if (r.count) { uses += r.count; files.add(f); }
    reached.push(f);
  }
  // C# that looks the key up by name: the whole project for a dictionary, else the view's code-behind
  const cs = projectWide ? listFiles(dir, (n) => /\.cs$/i.test(n), 8) : reached.map((f) => f + '.cs').filter((f) => cx.exists(f));
  for (const f of cs) {
    const text = cx.read(f);
    if (text === undefined) continue;
    const r = renameKeyInCSharp(text, from, to);
    if (r.count) { cx.replace(r.text, f); uses += r.count; files.add(f); }
  }
  cx.refresh('resources');
  const where = files.size > 1 ? ' in ' + files.size + ' files' : '';
  cx.toast('Renamed ' + from + ' to ' + to + (uses ? ' and ' + uses + (uses === 1 ? ' use' : ' uses') + where : '') + '.' + (shadowed.length ? ' ' + shadowed.join(', ') + ' keep their own ' + from + '.' : ''));
  return true;
}

export const resourceHandlers: Handlers = {
  renameResource: (cx, m) => { renameResource(cx, m); },
  addResource: (cx, m) => { addResource(cx, m); },
  addResources: (cx, m) => { addResources(cx, m); },

  /** Changes the value of an existing resource (one theme of it, when theme is given), in the file that holds it. */
  setResourceValue(cx, msg) {
    if (!cx.csproj()) return;
    const source = String(msg.source ?? 'App.axaml');
    if (source === 'Fluent theme') { cx.toast('That resource is part of the Fluent theme. Make your own with the same key to change it.'); return; }
    const file = sourceFile(cx, source);
    if (!file) return;
    const theme = msg.theme === 'Dark' ? 'Dark' : msg.theme === 'Light' ? 'Light' : undefined;
    const text = cx.text(file);
    const res = setResourceValue(text, String(msg.key ?? ''), String(msg.value ?? '').trim(), theme);
    if (res.error !== undefined || res.text === undefined) { cx.toast(res.error ?? 'Could not change the value.'); return; }
    if (res.text === text) return;
    cx.replace(res.text, file);
    cx.refresh('resources');
  },

  /** Changes the Light or Dark colour of a brush resource, in the file that holds it. */
  setBrushTone(cx, msg) {
    if (!cx.csproj()) return;
    const file = sourceFile(cx, String(msg.source ?? 'App.axaml'));
    if (!file) return;
    const text = cx.text(file);
    const res = setBrushTone(text, String(msg.key ?? ''), msg.theme === 'Dark' ? 'Dark' : 'Light', String(msg.value ?? '').trim());
    if (res.error !== undefined || res.text === undefined) { cx.toast(res.error ?? 'Could not change the colour.'); return; }
    if (res.text === text) return;
    cx.replace(res.text, file);
    cx.refresh('resources');
  },

  /**
   * Deletes a resource, a style class or a style rule from the file that holds it, after asking. The question says
   * where the project still uses the key, since those uses stop resolving once it is gone.
   */
  deleteResource(cx, msg) {
    const what = String(msg.what ?? 'resource');
    const key = String(msg.key ?? '').trim();
    const source = String(msg.source ?? '');
    if (!key || !source || source === 'Fluent theme') { cx.toast('Only your own resources can be deleted.'); return; }
    const csproj = cx.csproj();
    if (!csproj) { cx.toast('No project found for this view.'); return; }
    const file = cx.projectFile(source);
    if (!file) { cx.toast(source + ' was not found.'); return; }
    if (what === 'class') { removeStyleClass(cx, { base: key, sources: [source], confirm: true }); return; }
    const label = what === 'style' ? 'the style ' + key : key;
    if (!msg.confirmed) {
      // where the key is still used: {DynamicResource Key} or {StaticResource Key} in the project's AXAML files
      let uses = 0;
      if (what === 'resource') {
        const ref = new RegExp('\\{\\s*(?:Dynamic|Static)Resource\\s+(?:ResourceKey=)?' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\}', 'g');
        for (const f of listFiles(path.dirname(csproj), (n) => n.toLowerCase().endsWith('.axaml'))) uses += (cx.read(f)?.match(ref) ?? []).length;
      }
      const detail = uses ? 'It is used ' + uses + (uses === 1 ? ' time' : ' times') + ' in this project. Those uses will no longer find it.' : 'This edits ' + source + '. Undo there brings it back.';
      cx.confirm('Delete ' + label + ' from ' + source + '?', detail, 'Delete', { ...msg, type: 'deleteResource', confirmed: true });
      return;
    }
    const text = cx.text(file);
    const res = what === 'style' ? removeStyleRule(text, key) : removeResource(text, key);
    if (res.error !== undefined || res.text === undefined) { cx.toast(source + ': ' + res.error); return; }
    if (res.text === text) { cx.toast(key + ' was not found in ' + source + '.'); return; }
    cx.replace(res.text, file);
    cx.refresh('resources');
    cx.toast('Deleted ' + label + ' from ' + source + '.');
  },
};
