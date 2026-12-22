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
import { done, rejected } from '../../../protocols/common';
import type { ApiEffect, Done, NeedsConfirm, Rejected } from '../../../protocols/common';
import type { RenameResourceResult } from '../../../protocols/resources';
import type { UiToHost } from '../../Common/Protocol/messages';
import { removeStyleClass, styleEdit } from '../../ClassStudio/Backend';
import type { Ctx } from '../../Common/Backend/context';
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
/** The effects of this request so far, as a finished result. */
const finish = (cx: Ctx): Done => done(...(cx.out as ApiEffect[]));

/** A file of the project named relative to it, or a rejection saying it is missing. */
function sourceFile(cx: Ctx, source: string): string | Rejected {
  return cx.projectFile(source) ?? rejected('Cannot find ' + source + ' in the project.');
}

/** App.axaml of the project, or a rejection saying why there is none. */
function appFile(cx: Ctx): string | Rejected {
  if (!cx.csproj()) return rejected('No project found for this view.');
  return cx.projectFile('App.axaml') ?? rejected('This project has no App.axaml to add resources to.');
}

/**
 * Adds a list of colours, brushes or fonts to App.axaml in one edit, for one theme or for always. A name that is taken
 * or a value that is not a colour is skipped and reported, the rest are still added.
 */
export function addResources(cx: Ctx, msg: UiToHost['addResources']): Done | Rejected {
  const kind = msg.kind === 'color' ? 'color' : msg.kind === 'brush' ? 'brush' : msg.kind === 'font' ? 'font' : '';
  const theme = msg.theme === 'Light' || msg.theme === 'Dark' ? msg.theme : undefined;
  const items = Array.isArray(msg.items) ? msg.items.slice(0, 300) : [];
  if (!kind || !items.length) return done();
  const app = cx.csproj() ? cx.projectFile('App.axaml') : undefined;
  if (!app) return rejected('This project has no App.axaml to add resources to.');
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
  return finish(cx);
}

/**
 * Saves the colour a class property has as a brush resource with a Light and a Dark tone in App.axaml, and points the
 * property at it with {DynamicResource Name}. The resource goes first so the rule never points at a missing key.
 */
export function saveColorResource(cx: Ctx, msg: UiToHost['saveColorResource']): Done | Rejected {
  const name = String(msg.name ?? '').trim();
  if (!/^[A-Za-z_][\w]*$/.test(name)) return rejected('Use a name of letters and digits, such as PrimaryBackground.');
  const light = String(msg.light ?? '').trim();
  const dark = String(msg.dark ?? '').trim();
  const added = addResources(cx, { kind: 'brush', items: [{ name, value: light, theme: 'Light' }, { name, value: dark, theme: 'Dark' }] });
  // the colours were skipped (nothing added): the toast is already in the effects, and the rule is left alone
  if (added.kind === 'rejected') return added;
  if (!cx.out.some((e) => e.kind === 'edit')) return finish(cx);
  const r = styleEdit(cx, { source: msg.source, selector: msg.selector, property: msg.property, value: '{DynamicResource ' + name + '}' });
  if (r?.message) cx.toast(r.message);
  return finish(cx);
}

/**
 * Adds a resource (colour, brush, corner radius, thickness, number) to App.axaml, the view or one control, or sets a
 * property of a style (control or class), in the file of its rule.
 */
export function addResource(cx: Ctx, msg: UiToHost['addResource']): Done | Rejected {
  const kind = String(msg.kind ?? '');
  if (!(RESOURCE_KINDS as readonly string[]).includes(kind)) return rejected('Unknown resource kind "' + kind + '".');
  const spec = (kind === 'styleClass' || kind === 'styleType'
    ? { kind, control: String(msg.control ?? 'Button').trim(), cls: String(msg.name ?? '').trim(), property: String(msg.property ?? ''), value: String(msg.value ?? '') }
    : { kind, key: String(msg.name ?? '').trim(), value: String(msg.value ?? '') }) as ResourceSpec;
  if (spec.kind === 'styleClass' || spec.kind === 'styleType') {
    const problem = validateSpec(spec);
    if (problem) return rejected(problem);
    // the class already has a rule somewhere in the project: the property goes on that rule, in its file
    const selector = styleSelector(spec);
    const rule = resourcesFor(cx).find((r) => r.kind === 'style' && r.key === selector && r.source);
    const source = rule?.source ?? 'App.axaml';
    if (source === 'App.axaml') {
      const app = appFile(cx);
      if (typeof app !== 'string') return app;
    }
    const r = styleEdit(cx, { source, selector, property: spec.property, value: spec.value });
    if (r) return r.message ? rejected(r.message) : finish(cx);
    cx.toast('Set ' + spec.property + ' on ' + selector + (source === 'App.axaml' ? '' : ' in ' + source) + '.');
    return finish(cx);
  }
  // where the resource lives: App.axaml (the whole app), this view (<Root.Resources>) or one control
  const scope = String(msg.scope ?? 'app');
  const key = (spec as { key: string }).key;
  // a value for one theme variant lives in the ThemeDictionaries of App.axaml
  const theme = msg.theme === 'Light' || msg.theme === 'Dark' ? msg.theme : undefined;
  if (theme) {
    if (scope !== 'app') return rejected('A Light or Dark value goes to App.axaml.');
    spec.theme = theme;
  }
  const applyTo = msg.applyTo ?? null;
  const applyPaths = applyTo && Array.isArray(applyTo.paths) ? applyTo.paths.map(String) : [];
  const applyProp = applyTo ? String(applyTo.prop ?? '') : '';
  const appliedNote = applyPaths.length && applyProp ? ' and set ' + applyProp + ' to use it' : '';
  if (scope === 'page' || scope === 'control') {
    const elementPath = scope === 'page' ? [] : pathFromString(String(msg.targetPath ?? ''));
    const res = addResourceToElement(cx.text(), elementPath, spec, applyPaths.length && applyProp ? { paths: applyPaths.map(pathFromString), prop: applyProp } : undefined);
    if (res.error !== undefined || res.text === undefined) return rejected(res.error ?? 'Could not add the resource.');
    cx.replace(res.text);
    cx.refresh('resources');
    cx.toast('Added ' + key + (scope === 'page' ? ' to this page' : ' to the control') + appliedNote + '.');
    return finish(cx);
  }
  const app = appFile(cx);
  if (typeof app !== 'string') return app;
  const res = addResourceToApp(cx.text(app), spec);
  if (res.error !== undefined || res.text === undefined) return rejected(res.error ?? 'Could not add the resource.');
  cx.replace(res.text, app);
  // the property edit is attributes only, so the paths the webview sent are still right
  if (applyPaths.length && /^[A-Za-z_][\w.]*$/.test(applyProp)) applyOps(cx, [{ type: 'setProps', paths: applyPaths, changes: { [applyProp]: '{DynamicResource ' + key + '}' } }]);
  cx.refresh('resources');
  cx.toast('Added ' + key + ' to App.axaml' + appliedNote + '.');
  return finish(cx);
}

/**
 * Renames a resource: its definition (every theme variant) and every use the rename can reach. A resource of a
 * dictionary (App.axaml, a ResourceDictionary, a Styles file) reaches the whole project, except files that define
 * their own resource with that key; a resource of a view only reaches that view and its code-behind.
 * With no new name it asks for one first.
 */
export function renameResource(cx: Ctx, msg: UiToHost['renameResource']): RenameResourceResult {
  const from = String(msg.key ?? '').trim();
  const source = String(msg.source ?? '');
  if (!from || !source || source === 'Fluent theme') return { kind: 'notOwn', message: 'Only your own resources can be renamed. Make your own with another key instead.' };
  const csproj = cx.csproj();
  if (!csproj) return { kind: 'noProject', message: 'No project found for this view.' };
  const file = cx.projectFile(source);
  if (!file) return { kind: 'noSource', message: source + ' was not found.' };
  const taken = resourcesFor(cx).filter((r) => r.kind !== 'style' && r.source !== 'Fluent theme').map((r) => r.key).filter((k) => k !== from);
  if (msg.to === undefined) {
    return {
      kind: 'needsInput',
      title: 'Rename ' + from,
      prompt: 'New key for ' + from + '. Every {DynamicResource ' + from + '} and {StaticResource ' + from + '} it reaches is renamed too.',
      value: from,
      pattern: KEY_PATTERN.source,
      patternMessage: 'Use letters, digits and underscores, such as PrimaryBackground.',
      taken,
      takenMessage: 'is already a resource in this project.',
      field: 'to',
    };
  }
  const to = String(msg.to).trim();
  if (to === from) return { kind: 'unchanged' };
  if (!KEY_PATTERN.test(to)) return { kind: 'invalidKey', message: '"' + to + '" is not a key. Use letters, digits and underscores, such as PrimaryBackground.' };
  if (taken.includes(to)) return { kind: 'taken', message: to + ' is already a resource in this project.' };

  const own = renameKeyDefinitions(cx.text(file), from, to);
  if (!own.count) return { kind: 'notFound', message: from + ' was not found in ' + source + '.' };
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
  return { kind: 'renamed', effects: cx.out as ApiEffect[] };
}

/** Changes the value of an existing resource (one theme of it, when theme is given), in the file that holds it. */
export function setResourceValueIn(cx: Ctx, msg: UiToHost['setResourceValue']): Done | Rejected {
  if (!cx.csproj()) return done();
  const source = String(msg.source ?? 'App.axaml');
  if (source === 'Fluent theme') return rejected('That resource is part of the Fluent theme. Make your own with the same key to change it.');
  const file = sourceFile(cx, source);
  if (typeof file !== 'string') return file;
  const theme = msg.theme === 'Dark' ? 'Dark' : msg.theme === 'Light' ? 'Light' : undefined;
  const text = cx.text(file);
  const res = setResourceValue(text, String(msg.key ?? ''), String(msg.value ?? '').trim(), theme);
  if (res.error !== undefined || res.text === undefined) return rejected(res.error ?? 'Could not change the value.');
  if (res.text === text) return done();
  cx.replace(res.text, file);
  cx.refresh('resources');
  return finish(cx);
}

/** Changes the Light or Dark colour of a brush resource, in the file that holds it. */
export function setBrushToneIn(cx: Ctx, msg: UiToHost['setBrushTone']): Done | Rejected {
  if (!cx.csproj()) return done();
  const file = sourceFile(cx, String(msg.source ?? 'App.axaml'));
  if (typeof file !== 'string') return file;
  const text = cx.text(file);
  const res = setBrushTone(text, String(msg.key ?? ''), msg.theme === 'Dark' ? 'Dark' : 'Light', String(msg.value ?? '').trim());
  if (res.error !== undefined || res.text === undefined) return rejected(res.error ?? 'Could not change the colour.');
  if (res.text === text) return done();
  cx.replace(res.text, file);
  cx.refresh('resources');
  return finish(cx);
}

/**
 * Deletes a resource, a style class or a style rule from the file that holds it, after asking. The question says
 * where the project still uses the key, since those uses stop resolving once it is gone.
 */
export function deleteResource(cx: Ctx, msg: UiToHost['deleteResource']): Done | Rejected | NeedsConfirm {
  const what = String(msg.what ?? 'resource');
  const key = String(msg.key ?? '').trim();
  const source = String(msg.source ?? '');
  if (!key || !source || source === 'Fluent theme') return rejected('Only your own resources can be deleted.');
  const csproj = cx.csproj();
  if (!csproj) return rejected('No project found for this view.');
  const file = cx.projectFile(source);
  if (!file) return rejected(source + ' was not found.');
  if (what === 'class') {
    // the class question is the one removeStyleClass asks; once agreed it deletes without asking again
    const r = removeStyleClass(cx, { base: key, sources: [source], confirm: !msg.confirmed });
    return r.kind === 'needsConfirm' ? { ...r, resend: { confirmed: true } } : r;
  }
  const label = what === 'style' ? 'the style ' + key : key;
  if (!msg.confirmed) {
    // where the key is still used: {DynamicResource Key} or {StaticResource Key} in the project's AXAML files
    let uses = 0;
    if (what === 'resource') {
      const ref = new RegExp('\\{\\s*(?:Dynamic|Static)Resource\\s+(?:ResourceKey=)?' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\}', 'g');
      for (const f of listFiles(path.dirname(csproj), (n) => n.toLowerCase().endsWith('.axaml'))) uses += (cx.read(f)?.match(ref) ?? []).length;
    }
    const detail = uses ? 'It is used ' + uses + (uses === 1 ? ' time' : ' times') + ' in this project. Those uses will no longer find it.' : 'This edits ' + source + '. Undo there brings it back.';
    return { kind: 'needsConfirm', message: 'Delete ' + label + ' from ' + source + '?', detail, button: 'Delete', resend: { confirmed: true } };
  }
  const text = cx.text(file);
  const res = what === 'style' ? removeStyleRule(text, key) : removeResource(text, key);
  if (res.error !== undefined || res.text === undefined) return rejected(source + ': ' + res.error);
  if (res.text === text) return rejected(key + ' was not found in ' + source + '.');
  cx.replace(res.text, file);
  cx.refresh('resources');
  cx.toast('Deleted ' + label + ' from ' + source + '.');
  return finish(cx);
}

