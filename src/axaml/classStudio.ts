/**
 * What the class editor writes beyond plain setters: transitions that ease a class's changes, the animation a class
 * plays when a control gets it, and light and dark tones for a brush resource. Pure functions over AXAML text.
 */
import { AxamlNode, getAttr, localName, parseAxaml } from './parser';
import { applyEdits, getText, indentUnit, insertChild, removeNode, setAttr, setText } from './edit';
import { addResourceToApp, isBare, removeResource, templatePartsFor } from './resources';

export interface TransitionRow { property: string; ms: number; easing: string }
export interface AnimationInfo { preset: string; ms: number; iter: number }

export const EASINGS = ['LinearEasing', 'CubicEaseOut', 'CubicEaseInOut', 'BackEaseOut'];
/** Properties a class can ease, and the transition each one needs. */
export const TRANSITION_PROPS: Record<string, string> = {
  Background: 'BrushTransition', Foreground: 'BrushTransition', BorderBrush: 'BrushTransition',
  Opacity: 'DoubleTransition', RenderTransform: 'TransformOperationsTransition',
};

type Cue = [number, [string, string][]];
/** The animations a class can play when a control gets it. */
export const PRESETS: Record<string, Cue[]> = {
  pulse: [[0, [['Opacity', '1'], ['RenderTransform', 'scale(1)']]], [50, [['Opacity', '0.85'], ['RenderTransform', 'scale(1.14)']]], [100, [['Opacity', '1'], ['RenderTransform', 'scale(1)']]]],
  shake: [[0, [['RenderTransform', 'translate(0px, 0px)']]], [20, [['RenderTransform', 'translate(-12px, 0px)']]], [40, [['RenderTransform', 'translate(12px, 0px)']]], [60, [['RenderTransform', 'translate(-8px, 0px)']]], [80, [['RenderTransform', 'translate(8px, 0px)']]], [100, [['RenderTransform', 'translate(0px, 0px)']]]],
  fade: [[0, [['Opacity', '0']]], [100, [['Opacity', '1']]]],
  slide: [[0, [['Opacity', '0'], ['RenderTransform', 'translate(0px, 40px)']]], [100, [['Opacity', '1'], ['RenderTransform', 'translate(0px, 0px)']]]],
};

function xmlAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function findStyles(node: AxamlNode | null, selector: string): AxamlNode[] {
  const out: AxamlNode[] = [];
  const walk = (n: AxamlNode) => {
    if (localName(n.name) === 'Style' && getAttr(n, 'Selector')?.value === selector) out.push(n);
    n.children.forEach(walk);
  };
  if (node) walk(node);
  return out;
}

const fmtDuration = (ms: number) => '0:0:' + (ms / 1000).toFixed(2);
function parseDuration(v: string): number {
  const p = v.split(':').map(Number);
  if (p.some((n) => Number.isNaN(n))) return 0;
  while (p.length < 3) p.unshift(0);
  return Math.round(((p[0] * 60 + p[1]) * 60 + p[2]) * 1000);
}

const isSetterFor = (c: AxamlNode, prop: string) => localName(c.name) === 'Setter' && getAttr(c, 'Property')?.value === prop;

/** Rewrites the file with the one Setter Property="Transitions" this rule needs (none when there are no rows). */
export function setRuleTransitions(text: string, selector: string, rows: TransitionRow[]): { text?: string; error?: string } {
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  for (const r of rows) {
    if (!TRANSITION_PROPS[r.property]) return { error: r.property + ' cannot be eased.' };
    if (!EASINGS.includes(r.easing)) return { error: r.easing + ' is not an easing.' };
  }
  let out = text;
  const style = findStyles(root, selector)[0];
  if (!style) {
    if (!rows.length) return { text };
    return { error: 'Set a property on ' + selector + ' first.' };
  }
  const old = style.children.find((c) => isSetterFor(c, 'Transitions'));
  if (old) out = applyEdits(out, removeNode(out, old));
  if (!rows.length) return { text: out };
  const fresh = findStyles(parseAxaml(out).root, selector)[0];
  if (!fresh) return { error: 'Could not find ' + selector + '.' };
  const u = indentUnit(out);
  const lines = ['<Setter Property="Transitions">', u + '<Transitions>'];
  for (const r of rows) lines.push(u + u + '<' + TRANSITION_PROPS[r.property] + ' Property="' + r.property + '" Duration="' + fmtDuration(Math.max(20, Math.round(r.ms))) + '" Easing="' + r.easing + '" />');
  lines.push(u + '</Transitions>', '</Setter>');
  return { text: applyEdits(out, insertChild(out, fresh, lines.join('\n'))) };
}

function cueSignature(cues: Cue[]): string {
  return cues.map(([c, ss]) => c + ':' + ss.map(([p, v]) => p + '=' + v.replace(/\s+/g, '')).sort().join(',')).join('|');
}

/** Writes (or, with null, removes) the animation the class plays when a control gets it. */
export function setRuleAnimation(text: string, selector: string, anim: AnimationInfo | null): { text?: string; error?: string } {
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  const style = findStyles(root, selector)[0];
  if (!style) return anim ? { error: 'Set a property on ' + selector + ' first.' } : { text };
  let out = text;
  const old = style.children.find((c) => localName(c.name) === 'Style.Animations');
  if (old) out = applyEdits(out, removeNode(out, old));
  if (!anim) return { text: out };
  const cues = PRESETS[anim.preset];
  if (!cues) return { error: anim.preset + ' is not an animation preset.' };
  const fresh = findStyles(parseAxaml(out).root, selector)[0];
  if (!fresh) return { error: 'Could not find ' + selector + '.' };
  const u = indentUnit(out);
  const iter = anim.iter <= 0 ? 'Infinite' : String(Math.min(20, Math.round(anim.iter)));
  const lines = ['<Style.Animations>', u + '<Animation Duration="' + fmtDuration(Math.max(100, Math.round(anim.ms))) + '" IterationCount="' + iter + '">'];
  for (const [cue, setters] of cues) {
    lines.push(u + u + '<KeyFrame Cue="' + cue + '%">');
    for (const [p, v] of setters) lines.push(u + u + u + '<Setter Property="' + p + '" Value="' + xmlAttr(v) + '" />');
    lines.push(u + u + '</KeyFrame>');
  }
  lines.push(u + '</Animation>', '</Style.Animations>');
  return { text: applyEdits(out, insertChild(out, fresh, lines.join('\n'))) };
}

/** The transitions and the animation a Style node holds, for the class editor. */
export function readRuleMotion(style: AxamlNode): { transitions?: TransitionRow[]; animation?: AnimationInfo } {
  const out: { transitions?: TransitionRow[]; animation?: AnimationInfo } = {};
  const setter = style.children.find((c) => isSetterFor(c, 'Transitions'));
  const coll = setter?.children.find((c) => localName(c.name) === 'Transitions');
  if (coll) {
    out.transitions = coll.children
      .map((t) => ({ property: getAttr(t, 'Property')?.value ?? '', ms: parseDuration(getAttr(t, 'Duration')?.value ?? ''), easing: getAttr(t, 'Easing')?.value ?? 'LinearEasing' }))
      .filter((t) => TRANSITION_PROPS[t.property]);
  }
  const anims = style.children.find((c) => localName(c.name) === 'Style.Animations');
  const a = anims?.children.find((c) => localName(c.name) === 'Animation');
  if (a) {
    const cues: Cue[] = a.children.filter((k) => localName(k.name) === 'KeyFrame').map((k) => [parseFloat(getAttr(k, 'Cue')?.value ?? '0'), k.children.filter((s) => localName(s.name) === 'Setter').map((s): [string, string] => [getAttr(s, 'Property')?.value ?? '', getAttr(s, 'Value')?.value ?? ''])]);
    const sig = cueSignature(cues);
    const preset = Object.keys(PRESETS).find((k) => cueSignature(PRESETS[k]) === sig) ?? 'custom';
    const it = (getAttr(a, 'IterationCount')?.value ?? '1').trim();
    out.animation = { preset, ms: parseDuration(getAttr(a, 'Duration')?.value ?? ''), iter: /^infinite$/i.test(it) ? 0 : Number(it) || 1 };
  }
  return out;
}

/** True when this selector has no Style rule in the file. */
export function hasRule(text: string, selector: string): boolean {
  return findStyles(parseAxaml(text).root, selector).length > 0;
}

/** The ResourceDictionary of a theme inside a ThemeDictionaries of the file, if any. */
function themeDictionaries(root: AxamlNode, theme: string): AxamlNode[] {
  const out: AxamlNode[] = [];
  const walk = (n: AxamlNode) => {
    if (/\.ThemeDictionaries$/.test(localName(n.name))) for (const d of n.children) if (getAttr(d, 'x:Key')?.value === theme) out.push(d);
    n.children.forEach(walk);
  };
  walk(root);
  return out;
}

function entryIn(dict: AxamlNode, key: string): AxamlNode | undefined {
  return dict.children.find((c) => getAttr(c, 'x:Key')?.value === key);
}

/** The colour of a brush or colour resource element, or undefined. */
function colorOf(n: AxamlNode): string | undefined {
  const tag = localName(n.name);
  if (tag === 'SolidColorBrush') return getAttr(n, 'Color')?.value;
  if (tag === 'Color') return getText(n).trim() || undefined;
  return undefined;
}

/** Sets the colour of a theme variant of a brush, adding the variant when the brush has none for that theme. */
export function setBrushTone(text: string, key: string, theme: 'Light' | 'Dark', value: string): { text?: string; error?: string } {
  if (!/^#[0-9a-fA-F]{6,8}$/.test(value)) return { error: value + ' is not a colour such as #2F6FED.' };
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  for (const dict of themeDictionaries(root, theme)) {
    const el = entryIn(dict, key);
    if (!el) continue;
    if (localName(el.name) === 'SolidColorBrush') return { text: applyEdits(text, setAttr(text, el, 'Color', value)) };
    if (localName(el.name) === 'Color') return { text: applyEdits(text, setText(text, el, value)) };
    return { error: key + ' is not a plain colour, edit it in the file.' };
  }
  // the brush may be one plain entry used by both themes: split it into a Light and a Dark entry first
  let plain: AxamlNode | undefined;
  const find = (n: AxamlNode, parent?: AxamlNode) => {
    const inTheme = !!parent && /\.ThemeDictionaries$/.test(localName(parent.name));
    if (!inTheme && localName(n.name) !== 'Style' && getAttr(n, 'x:Key')?.value === key && !plain) plain = n;
    n.children.forEach((c) => find(c, n));
  };
  find(root);
  const have = plain ? colorOf(plain) : undefined;
  if (plain && !have) return { error: key + ' is not a plain colour, edit it in the file.' };
  let out = text;
  if (plain) {
    const r = removeResource(out, key);
    if (r.text === undefined) return { error: r.error ?? 'Could not change ' + key + '.' };
    out = r.text;
    const other: 'Light' | 'Dark' = theme === 'Light' ? 'Dark' : 'Light';
    const a = addResourceToApp(out, { kind: 'brush', key, value: have!, theme: other });
    if (a.text === undefined) return { error: a.error };
    out = a.text;
  }
  const b = addResourceToApp(out, { kind: 'brush', key, value, theme });
  return b.text === undefined ? { error: b.error } : { text: b.text };
}

/** Element types whose value is their text: <Color>, <x:Double>, <CornerRadius>, <Thickness>, <FontFamily>, <x:String>. */
const TEXT_VALUE = /^(Color|Double|CornerRadius|Thickness|FontFamily|String|Int32|Boolean)$/;

/**
 * Sets the value of an existing resource where it is: one theme of a themed resource (theme given), or the plain
 * entry (no theme). A SolidColorBrush gets its Color; a Color, number, CornerRadius, Thickness or FontFamily its text.
 * A gradient or any other shape is refused, to be edited in the file.
 */
export function setResourceValue(text: string, key: string, value: string, theme?: 'Light' | 'Dark'): { text?: string; error?: string } {
  if (!value) return { error: 'Give it a value.' };
  if (/[<>]/.test(value)) return { error: 'A value cannot contain < or >.' };
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  let entry: AxamlNode | undefined;
  if (theme) {
    for (const dict of themeDictionaries(root, theme)) { entry = entryIn(dict, key); if (entry) break; }
    if (!entry) return { error: key + ' has no ' + theme + ' value in this file.' };
  } else {
    const find = (n: AxamlNode, parent?: AxamlNode) => {
      const inTheme = !!parent && /\.ThemeDictionaries$/.test(localName(parent.name));
      if (inTheme || entry) return;
      if (localName(n.name) !== 'Style' && getAttr(n, 'x:Key')?.value === key) { entry = n; return; }
      n.children.forEach((c) => find(c, n));
    };
    find(root);
    if (!entry) return { error: key + ' is not in this file.' };
  }
  const type = localName(entry.name).replace(/^x:/, '');
  if (type === 'SolidColorBrush') {
    if (!/^(#[0-9a-fA-F]{3,8}|[A-Za-z]+|\{\s*(Dynamic|Static)Resource\s+[A-Za-z_][\w.]*\s*\})$/.test(value)) return { error: value + ' is not a colour such as #2F6FED.' };
    return { text: applyEdits(text, setAttr(text, entry, 'Color', value)) };
  }
  if (TEXT_VALUE.test(type)) {
    if (type === 'Color' && !/^(#[0-9a-fA-F]{3,8}|[A-Za-z]+)$/.test(value)) return { error: value + ' is not a colour such as #2F6FED.' };
    if (type === 'Double' && !/^-?(\d+(\.\d+)?|\.\d+)$/.test(value)) return { error: 'Use a number, such as 14.' };
    if ((type === 'CornerRadius' || type === 'Thickness') && !/^-?[\d.]+([\s,]+-?[\d.]+){0,3}$/.test(value)) return { error: 'Use 1, 2 or 4 numbers, such as 8 or 16,8.' };
    return { text: applyEdits(text, setText(text, entry, value)) };
  }
  return { error: key + ' is a ' + type + '. Edit it in the file.' };
}

/** The Light and Dark colours of a brush resource, when the file holds both. */
export function readBrushTones(text: string, key: string): { light?: string; dark?: string } {
  const root = parseAxaml(text).root;
  const out: { light?: string; dark?: string } = {};
  if (!root) return out;
  for (const [theme, field] of [['Light', 'light'], ['Dark', 'dark']] as const) {
    for (const dict of themeDictionaries(root, theme)) {
      const el = entryIn(dict, key);
      const c = el ? colorOf(el) : undefined;
      if (c) out[field] = c;
    }
  }
  return out;
}


/**
 * Writes the transitions of a class, and the same transitions on the template part the Fluent theme paints a state
 * colour on (Button.primary /template/ ContentPresenter#PART_ContentPresenter): with the theme look kept, a hover
 * Background is set on that part, so only a transition there eases it. A class with the look removed needs none.
 */
export function setClassTransitions(text: string, selector: string, rows: TransitionRow[]): { text?: string; error?: string } {
  const base = setRuleTransitions(text, selector, rows);
  if (base.error !== undefined || base.text === undefined) return base;
  let out = base.text;
  if (/[:\s]/.test(selector.trim()) || isBare(parseAxaml(out).root, selector.trim())) return { text: out };
  // the parts, without the state, and the rows each part takes
  const parts = new Map<string, TransitionRow[]>();
  for (const st of ['pointerover', 'pressed', 'checked', 'selected']) {
    for (const part of templatePartsFor(selector.trim() + ':' + st)) parts.set(part.replace(':' + st + ' /template/', ' /template/'), []);
    for (const r of rows) {
      for (const part of templatePartsFor(selector.trim() + ':' + st, r.property)) {
        const list = parts.get(part.replace(':' + st + ' /template/', ' /template/'));
        if (list && !list.some((x) => x.property === r.property)) list.push(r);
      }
    }
  }
  for (const [part, list] of parts) {
    let root = parseAxaml(out).root;
    if (!root) return { error: 'The file has AXAML errors.' };
    if (!findStyles(root, part).length) {
      if (!list.length) continue;
      const anchor = findStyles(root, selector.trim())[0];
      if (!anchor || !anchor.parent) continue;
      out = applyEdits(out, insertChild(out, anchor.parent, '<Style Selector="' + xmlAttr(part) + '">\n</Style>'));
      root = parseAxaml(out).root;
    }
    const r = setRuleTransitions(out, part, list);
    if (r.text !== undefined) out = r.text;
  }
  return { text: out };
}
