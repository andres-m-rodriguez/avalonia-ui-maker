/**
 * Create component (work in progress): a component is a UserControl the designer opens in its component section.
 * Its parts get style classes that live in the component's own `<UserControl.Styles>`, so they only reach inside it,
 * and its states are recorded as styles on the component itself:
 *
 *   <Style Selector="local|SearchBar:loading #searchBox">      a part while the component is loading
 *   <Style Selector="local|SearchBar:pointerover">             the component itself while the pointer is over it
 *
 * A state of its own (Loading) is a bool styled property (IsLoading) that turns on a pseudo-class (:loading) in the
 * code-behind. Pure functions over AXAML and C# text, no VS Code dependency.
 */
import { AxamlNode, getAttr, localName, nodeAtPath, parseAxaml, pathFromString, pathToString } from './parser';
import { applyEdits, eolOf, indentUnit, insertChild, removeAttr, removeNode, setAttr } from './edit';
import { FLUENT_STATE_PARTS } from './fluentParts';
import { addAvaloniaPropertyMember, ensureUsing, findClassBody, maskCSharp, removeMemberFromCode } from './codeBehind';

/** The line that marks a file as a component. It sits above the root element, where Avalonia ignores it. */
export const COMPONENT_MARK = '<!-- Component made with Avalonia UI Maker (Create component, work in progress). Keep this line so the designer opens it as a component. -->';

export function isComponentText(text: string): boolean {
  return /<!--\s*Component made with Avalonia UI Maker\b/.test(text);
}

/** The component's AXAML: the mark, an empty Styles for its classes and states, and a panel to drop parts into. */
export function componentAxaml(ns: string, name: string): string {
  return `${COMPONENT_MARK}
<UserControl xmlns="https://github.com/avaloniaui"
             xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
             xmlns:d="http://schemas.microsoft.com/expression/blend/2008"
             xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
             xmlns:local="using:${ns}"
             mc:Ignorable="d" d:DesignWidth="360" d:DesignHeight="120"
             x:Class="${ns}.${name}">
    <UserControl.Styles>
    </UserControl.Styles>
    <StackPanel Spacing="8">
    </StackPanel>
</UserControl>
`;
}

/** The component's code-behind: OnPropertyChanged is where each state property turns its pseudo-class on and off. */
export function componentCs(ns: string, name: string): string {
  return `using Avalonia;
using Avalonia.Controls;

namespace ${ns};

/// <summary>
/// A component made with Create component. Each Is property turns on a state (a pseudo-class)
/// that the styles in ${name}.axaml use.
/// </summary>
public partial class ${name} : UserControl
{
    public ${name}()
    {
        InitializeComponent();
    }

    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)
    {
        base.OnPropertyChanged(change);
    }
}
`;
}

// ---------------------------------------------------------------- states

export interface ComponentState {
  /** As the designer shows it: Loading. */
  label: string;
  /** The pseudo-class without the colon: loading. */
  pc: string;
  /** The bool property that turns it on: IsLoading. */
  prop: string;
}

/** The states the component itself has without code: the pointer over it, focus inside it, disabled. */
export const BUILT_IN_STATES: ComponentState[] = [
  { label: 'Hover', pc: 'pointerover', prop: '' },
  { label: 'Focused', pc: 'focus-within', prop: '' },
  { label: 'Disabled', pc: 'disabled', prop: '' },
];

/** Pseudo-classes Avalonia or the Fluent theme set themselves: a state of its own cannot use them. */
const RESERVED = new Set(['pointerover', 'pressed', 'focus', 'focus-within', 'focus-visible', 'disabled', 'selected', 'checked', 'unchecked', 'indeterminate', 'empty', 'error', 'expanded', 'open', 'dropdownopen', 'flyout-open', 'inactive', 'normal', 'invalid', 'nth-child', 'not', 'is']);

const PROP_RE = /PseudoClasses\.Set\(\s*":([A-Za-z][\w-]*)"\s*,\s*([A-Za-z_]\w*)\s*\)/g;

/** IsLoading becomes Loading, HasError becomes Has error. */
export function stateLabel(prop: string): string {
  const core = /^Is[A-Z]/.test(prop) ? prop.slice(2) : prop;
  const words = core.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ');
  return words.map((w, i) => (i === 0 ? w : w.toLowerCase())).join(' ');
}

/** The states of its own a component's code-behind turns on, in the order they are written. */
export function componentStates(cs: string): ComponentState[] {
  const out: ComponentState[] = [];
  for (const m of maskCSharpKeepStrings(cs).matchAll(PROP_RE)) {
    if (!out.some((s) => s.pc === m[1])) out.push({ label: stateLabel(m[2]), pc: m[1], prop: m[2] });
  }
  return out;
}

/** Comments are blanked so a commented out line does not count; strings are kept, the pseudo-class is one. */
function maskCSharpKeepStrings(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
}

/**
 * The names a new state gets from what the user typed: Loading gives IsLoading and :loading, "has error" gives
 * HasError and :has-error. Null when nothing usable was typed.
 */
export function stateNames(typed: string): ComponentState | null {
  const words = String(typed).trim().replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!words.length || !/^[A-Za-z]/.test(words[0])) return null;
  const pascal = words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
  const lead = /^(Is|Has|Can)[A-Z]/.test(pascal);
  const prop = lead ? pascal : 'Is' + pascal;
  const pcWords = (words[0].toLowerCase() === 'is' && words.length > 1 ? words.slice(1) : words).map((w) => w.toLowerCase());
  return { label: stateLabel(prop), pc: pcWords.join('-'), prop };
}

/** Why a typed state cannot be added, or null. */
export function stateProblem(names: ComponentState | null, have: ComponentState[]): string | null {
  if (!names) return 'Name the state first, such as Loading.';
  if (RESERVED.has(names.pc)) return ':' + names.pc + ' is a state Avalonia sets itself. Pick another name.';
  if (have.some((s) => s.pc === names.pc)) return ':' + names.pc + ' is already a state of this component.';
  if (have.some((s) => s.prop === names.prop)) return names.prop + ' already exists.';
  return null;
}

/** Finds the OnPropertyChanged override: where its body opens and closes, and the name of its argument. */
function onPropertyChanged(src: string, className: string): { open: number; close: number; arg: string } | null {
  const body = findClassBody(src, className);
  if (!body) return null;
  const masked = maskCSharp(src);
  const m = /override\s+void\s+OnPropertyChanged\s*\(\s*AvaloniaPropertyChangedEventArgs\s+(\w+)\s*\)\s*\{/.exec(masked.slice(body.open, body.close));
  if (!m) return null;
  const open = body.open + m.index + m[0].length - 1;
  let depth = 0;
  for (let i = open; i < body.close; i++) {
    if (masked[i] === '{') depth++;
    else if (masked[i] === '}' && --depth === 0) return { open, close: i, arg: m[1] };
  }
  return null;
}

/**
 * Adds a state of its own to the component's code-behind: the bool styled property, and the line in
 * OnPropertyChanged that turns the pseudo-class on while it is true (the override is added when it is missing).
 */
export function addComponentState(cs: string, className: string, typed: string): { text?: string; state?: ComponentState; error?: string } {
  const names = stateNames(typed);
  const problem = stateProblem(names, componentStates(cs));
  if (problem || !names) return { error: problem ?? 'Name the state first.' };
  const withProp = addAvaloniaPropertyMember(cs, className, names.prop, 'bool', 'styled', false);
  if (withProp === null) return { error: className + ' already has a member named ' + names.prop + ', or the class is missing.' };
  let text = withProp;
  const eol = eolOf(text);
  const unit = indentUnit(text);
  const hook = onPropertyChanged(text, className);
  const line = (arg: string) => `if (${arg}.Property == ${names.prop}Property) PseudoClasses.Set(":${names.pc}", ${names.prop});`;
  if (hook) {
    const closeLineStart = text.lastIndexOf('\n', hook.close - 1) + 1;
    const ind = /^[ \t]*/.exec(text.slice(closeLineStart))![0] + unit;
    text = text.slice(0, closeLineStart) + ind + line(hook.arg) + eol + text.slice(closeLineStart);
  } else {
    const body = findClassBody(text, className)!;
    const ls = text.lastIndexOf('\n', body.classStart - 1) + 1;
    const ind = /^[ \t]*/.exec(text.slice(ls))![0] + unit;
    const method = ['', '', `${ind}protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs change)`, `${ind}{`, `${ind}${unit}base.OnPropertyChanged(change);`, `${ind}${unit}${line('change')}`, `${ind}}`].join(eol);
    const closeLine = text.lastIndexOf('\n', body.close - 1) + 1;
    text = text.slice(0, closeLine).replace(/(\r?\n)?$/, '') + method + eol + text.slice(closeLine);
  }
  return { text: ensureUsing(text, 'Avalonia'), state: names };
}

/** Removes a state of its own from the code-behind: its line in OnPropertyChanged and its property. */
export function removeComponentState(cs: string, className: string, pc: string): { text?: string; prop?: string; error?: string } {
  const state = componentStates(cs).find((s) => s.pc === pc);
  if (!state) return { error: ':' + pc + ' is not a state of ' + className + '.' };
  const masked = maskCSharpKeepStrings(cs);
  const re = new RegExp('^[ \\t]*if\\s*\\([^\\n]*PseudoClasses\\.Set\\(\\s*":' + pc.replace(/[-]/g, '\\-') + '"[^\\n]*\\n?', 'm');
  const m = re.exec(masked);
  let text = m ? cs.slice(0, m.index) + cs.slice(m.index + m[0].length) : cs;
  for (const member of [state.prop, state.prop + 'Property']) {
    const next = removeMemberFromCode(text, className, member);
    if (next !== null) text = next;
  }
  // the blank lines the removed members stood between
  text = text.replace(/(\r?\n)[ \t]*\r?\n([ \t]*\r?\n)+/g, '$1$1').replace(/(\r?\n)[ \t]*\r?\n([ \t]*\})/g, '$1$2');
  return { text, prop: state.prop };
}

// ---------------------------------------------------------------- the AXAML side

export interface ComponentInfo {
  /** The class: SearchBar. */
  name: string;
  ns: string;
  /** The xmlns prefix that maps the component's namespace, used in its selectors (local|SearchBar). */
  prefix: string | null;
}

export function componentInfo(root: AxamlNode | null): ComponentInfo | null {
  const xClass = root ? getAttr(root, 'x:Class')?.value : undefined;
  if (!root || !xClass) return null;
  const dot = xClass.lastIndexOf('.');
  const ns = dot > 0 ? xClass.slice(0, dot) : '';
  const name = xClass.slice(dot + 1);
  let prefix: string | null = null;
  for (const a of root.attrs) {
    const m = /^xmlns:(\w+)$/.exec(a.name);
    if (!m) continue;
    const v = a.value.trim();
    const target = v.startsWith('using:') ? v.slice(6) : /^clr-namespace:/.test(v) ? v.slice(14).split(';')[0] : null;
    if (target === ns) { prefix = m[1]; break; }
  }
  return { name, ns, prefix };
}

function xmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
const reEsc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Properties a style cannot set, or that name the element rather than describe it. */
const NOT_RECORDABLE = new Set(['Name', 'x:Name', 'Classes', 'Styles', 'Resources', 'x:Class', 'x:DataType', 'DataContext']);
export function isRecordable(property: string): boolean {
  return /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)?$/.test(property) && !NOT_RECORDABLE.has(property);
}

/** A rule that writes a state of the component (local|SearchBar:loading ...): they come last, so they win. */
const isStateRule = (sel: string) => /^\w+\|\w+:/.test(sel);
/** A rule for one element (TextBox#searchBox) or for the component itself (local|SearchBar): the look a state starts from. */
const isBaseRule = (sel: string) => /^(?:[A-Za-z]\w*)?#\w+(?:\.[\w-]+)*$/.test(sel.trim()) || /^\w+\|\w+$/.test(sel.trim());

/** Where the component's own Styles are, made when missing. The path of a changed element is kept up to date. */
interface Work {
  text: string;
  /** Path of the element being changed, as a list of child indexes. */
  path: number[];
}

function rootOf(w: Work): AxamlNode {
  const root = parseAxaml(w.text).root;
  if (!root) throw new Error('The file has AXAML errors.');
  return root;
}
function targetOf(w: Work): AxamlNode {
  const n = nodeAtPath(rootOf(w), w.path);
  if (!n) throw new Error('That control is no longer in the file.');
  return n;
}
function stylesOf(w: Work): AxamlNode {
  let root = rootOf(w);
  const holder = root.name + '.Styles';
  let s = root.children.find((c) => c.name === holder);
  if (!s) {
    w.text = applyEdits(w.text, insertChild(w.text, root, `<${holder} />`, 0));
    if (w.path.length) w.path = [w.path[0] + 1, ...w.path.slice(1)];
    root = rootOf(w);
    s = root.children.find((c) => c.name === holder)!;
  }
  return s;
}
/** The component's prefix, adding xmlns:local (or another free name) when its namespace has none. */
function prefixOf(w: Work): { info: ComponentInfo; prefix: string } {
  const root = rootOf(w);
  const info = componentInfo(root);
  if (!info) throw new Error('A component needs x:Class on its root.');
  if (info.prefix) return { info, prefix: info.prefix };
  let p = 'local';
  for (let i = 2; root.attrs.some((a) => a.name === 'xmlns:' + p); i++) p = 'local' + i;
  w.text = applyEdits(w.text, setAttr(w.text, root, 'xmlns:' + p, 'using:' + info.ns));
  return { info, prefix: p };
}

/** The element's name, giving it one (textBox, button2...) when it has none. */
function nameOf(w: Work): string {
  const n = targetOf(w);
  const have = getAttr(n, 'x:Name')?.value || getAttr(n, 'Name')?.value;
  if (have) return have;
  const used = new Set<string>();
  const walk = (x: AxamlNode) => { const v = getAttr(x, 'x:Name')?.value || getAttr(x, 'Name')?.value; if (v) used.add(v); x.children.forEach(walk); };
  walk(rootOf(w));
  const local = localName(n.name).replace(/^\w+:/, '');
  const base = local[0].toLowerCase() + local.slice(1);
  let name = base;
  for (let i = 2; used.has(name); i++) name = base + i;
  w.text = applyEdits(w.text, setAttr(w.text, n, 'x:Name', name));
  return name;
}

function ruleIn(styles: AxamlNode, selector: string): AxamlNode | undefined {
  return styles.children.find((c) => localName(c.name) === 'Style' && getAttr(c, 'Selector')?.value === selector);
}

/**
 * Sets (or with an empty value removes) one setter of the rule with this selector in the component's Styles. A new
 * rule goes where its kind belongs: class rules first, then the looks states start from, then the states.
 */
function upsert(w: Work, selector: string, property: string, value: string): void {
  let styles = stylesOf(w);
  const v = value.trim();
  const rule = ruleIn(styles, selector);
  if (!rule) {
    if (!v) return;
    const snippet = `<Style Selector="${xmlAttr(selector)}">\n${indentUnit(w.text)}<Setter Property="${property}" Value="${xmlAttr(v)}" />\n</Style>`;
    const rules = styles.children.filter((c) => localName(c.name) === 'Style');
    const sel = (c: AxamlNode) => getAttr(c, 'Selector')?.value ?? '';
    const before = isStateRule(selector) ? undefined : isBaseRule(selector) ? rules.find((c) => isStateRule(sel(c))) : rules.find((c) => isStateRule(sel(c)) || isBaseRule(sel(c)));
    const at = before ? styles.children.indexOf(before) : undefined;
    w.text = applyEdits(w.text, insertChild(w.text, styles, snippet, at));
    return;
  }
  const setter = rule.children.find((c) => localName(c.name) === 'Setter' && getAttr(c, 'Property')?.value === property);
  if (!v) {
    if (!setter) return;
    w.text = applyEdits(w.text, removeNode(w.text, setter));
    styles = stylesOf(w);
    const left = ruleIn(styles, selector);
    if (left && !left.children.some((c) => localName(c.name) === 'Setter')) w.text = applyEdits(w.text, removeNode(w.text, left));
    return;
  }
  if (setter) w.text = applyEdits(w.text, setAttr(w.text, setter, 'Value', v));
  else w.text = applyEdits(w.text, insertChild(w.text, rule, `<Setter Property="${property}" Value="${xmlAttr(v)}" />`));
}

/**
 * The parts of a control's template the Fluent theme paints this property on in any of its own states. A state of
 * the component sets the colour there too, so the control's own hover or focus cannot paint over the recorded one.
 */
export function partsFor(type: string, property: string): string[] {
  const out: string[] = [];
  for (const rules of Object.values(FLUENT_STATE_PARTS[type] ?? {})) {
    for (const [part, props] of rules) if (!part.startsWith('@') && !part.includes(':') && props.includes(property) && !out.includes(part)) out.push(part);
  }
  return out;
}

/**
 * The template parts to mirror a setter onto, for a rule written by a component state (local|SearchBar:loading
 * TextBox#searchBox or local|SearchBar:loading TextBox.input). Empty for any other selector.
 */
export function componentStateParts(selector: string, property: string, typeOfName?: (name: string) => string | undefined): string[] {
  const m = /^\w+\|\w+:[\w-]+\s+(?:([A-Za-z]\w*)(?:#\w+)?(?:\.[\w-]+)*|#(\w+))$/.exec(selector.trim());
  if (!m) return [];
  const type = m[1] ?? (m[2] && typeOfName ? typeOfName(m[2]) : undefined);
  return type ? partsFor(type, property).map((p) => selector.trim() + ' /template/ ' + p) : [];
}

/**
 * The selector of an element of the component: its type and name (TextBox#searchBox). The XAML compiler needs the
 * type to know what the setters set; a selector that ends in a bare #name does not build (AVLN2200).
 */
function partSelector(target: AxamlNode, name: string): string {
  return localName(target.name) + '#' + name;
}

/** The selector of the look a state starts from: the component itself, or the element by name (and its classes). */
function baseSelector(prefix: string, cls: string, target: AxamlNode, isRoot: boolean, name: string): string {
  if (isRoot) return prefix + '|' + cls;
  // with its classes, the rule beats the class rules (a class makes a style a trigger in Avalonia), as the value it
  // replaces did when it was set on the element
  const classes = (getAttr(target, 'Classes')?.value ?? '').split(/\s+/).filter(Boolean);
  return partSelector(target, name) + classes.map((c) => '.' + c).join('');
}

export interface RecordItem {
  path: string;
  property: string;
  /** Empty removes the property from the state. */
  value: string;
}

/**
 * Records changes into a state of the component. pc is the pseudo-class (loading, pointerover, focus-within,
 * disabled), or '' for the look the states start from.
 *
 * A value set on the element itself beats every style, so a state could never change it: such a value is moved into
 * the element's base rule (TextBox#name) first. A part that has no name gets one, since a state finds it by name.
 */
export function recordState(text: string, pc: string, items: RecordItem[]): { text?: string; error?: string; selectPath?: string } {
  if (pc && !/^[A-Za-z][\w-]*$/.test(pc)) return { error: 'That is not a state name.' };
  try {
    let lastPath: number[] | null = null;
    let out = text;
    for (const it of items) {
      if (!isRecordable(it.property)) return { error: it.property + ' cannot change by state.' };
      const w: Work = { text: out, path: pathFromString(it.path) };
      targetOf(w);
      const { info, prefix } = prefixOf(w);
      stylesOf(w);
      const isRoot = w.path.length === 0;
      const name = isRoot ? '' : nameOf(w);
      const target = targetOf(w);
      const base = baseSelector(prefix, info.name, target, isRoot, name);
      // a base rule written before the element's classes changed is renamed to its classes now
      if (!isRoot) {
        const styles = stylesOf(w);
        const old = styles.children.find((c) => { const s = getAttr(c, 'Selector')?.value ?? ''; return localName(c.name) === 'Style' && s !== base && new RegExp('^(?:[A-Za-z]\\w*)?#' + reEsc(name) + '(\\.[\\w-]+)*$').test(s); });
        if (old && !ruleIn(styles, base)) w.text = applyEdits(w.text, setAttr(w.text, old, 'Selector', base));
      }
      const local = getAttr(targetOf(w), it.property);
      if (local !== undefined) {
        // the base rule takes the element's own value: as a state's start, or because it is replaced right after
        if (pc) upsert(w, base, it.property, local.value);
        w.text = applyEdits(w.text, removeAttr(w.text, targetOf(w), it.property));
      }
      const selector = pc ? prefix + '|' + info.name + ':' + pc + (isRoot ? '' : ' ' + partSelector(target, name)) : base;
      upsert(w, selector, it.property, it.value);
      if (pc && !isRoot) for (const part of partsFor(localName(target.name), it.property)) upsert(w, selector + ' /template/ ' + part, it.property, it.value);
      out = w.text;
      lastPath = w.path;
    }
    return { text: out, selectPath: lastPath ? pathToString(lastPath) : undefined };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Removes every rule a state of the component wrote (for a state that is removed). */
export function removeStateRules(text: string, pc: string): { text?: string; error?: string } {
  const root = parseAxaml(text).root;
  const info = componentInfo(root);
  if (!root || !info) return { error: 'The file has AXAML errors.' };
  const re = new RegExp('^\\w+\\|' + reEsc(info.name) + ':' + reEsc(pc) + '(\\s|$)');
  const found: AxamlNode[] = [];
  const walk = (n: AxamlNode) => { if (localName(n.name) === 'Style' && re.test(getAttr(n, 'Selector')?.value ?? '')) { found.push(n); return; } n.children.forEach(walk); };
  walk(root);
  if (!found.length) return { text };
  return { text: applyEdits(text, found.reverse().flatMap((n) => removeNode(text, n))) };
}

/** The class a part gets first, by its control: a TextBox becomes TextBox.input. */
const CLASS_FOR: Record<string, string> = {
  TextBox: 'input', Button: 'action', ToggleButton: 'toggle', TextBlock: 'label', SelectableTextBlock: 'label', Border: 'frame',
  Image: 'image', PathIcon: 'icon', ProgressBar: 'progress', CheckBox: 'check', RadioButton: 'option', ToggleSwitch: 'switch',
  ComboBox: 'picker', Slider: 'slider', ListBox: 'list', StackPanel: 'row', Grid: 'layout', NumericUpDown: 'number', Label: 'label',
};

/** The look of a part that moves into its new class: what it looks like, not what it shows or where it sits. */
const LOOK_PROPS = new Set(['Background', 'Foreground', 'BorderBrush', 'BorderThickness', 'CornerRadius', 'Padding', 'FontSize', 'FontWeight', 'FontStyle', 'FontFamily', 'Opacity', 'MinHeight', 'MinWidth', 'HorizontalContentAlignment', 'VerticalContentAlignment', 'TextAlignment', 'PlaceholderForeground', 'LetterSpacing', 'LineHeight', 'BoxShadow', 'Cursor']);

/**
 * "Design this TextBox": gives the part a class of its own (TextBox.input) written in the component's Styles, so it
 * only reaches inside the component, and moves the part's look into it, so it starts from the look it had. When the
 * part already has a class of the component, that one is returned.
 */
export function createComponentClass(text: string, pathStr: string): { text?: string; type?: string; cls?: string; existed?: boolean; moved?: string[]; selectPath?: string; error?: string } {
  try {
    const w: Work = { text, path: pathFromString(pathStr) };
    if (!w.path.length) return { error: 'The component itself is styled with its states and properties.' };
    const first = targetOf(w);
    if (first.name.includes(':')) return { error: 'Only Avalonia controls get a class of the component for now.' };
    const type = localName(first.name);
    const styles0 = stylesOf(w);
    const own = (getAttr(targetOf(w), 'Classes')?.value ?? '').split(/\s+/).filter(Boolean);
    const sel = (c: AxamlNode) => getAttr(c, 'Selector')?.value ?? '';
    const existing = own.find((c) => !!ruleIn(styles0, type + '.' + c));
    if (existing) return { text: w.text, type, cls: existing, existed: true, moved: [], selectPath: pathToString(w.path) };
    const taken = new Set(styles0.children.map(sel).map((s) => (/^\w+\.([\w-]+)/.exec(s) ?? [])[1]).filter(Boolean));
    const stem = CLASS_FOR[type] ?? type.toLowerCase();
    let cls = stem;
    for (let i = 2; taken.has(cls) || own.includes(cls); i++) cls = stem + i;
    const t0 = targetOf(w);
    const moved = t0.attrs.filter((a) => LOOK_PROPS.has(a.name) && !/^\{\s*(Compiled|Reflection)?Binding\b/.test(a.value.trim()));
    // the element: its class added, its look taken off
    w.text = applyEdits(w.text, setAttr(w.text, t0, 'Classes', own.concat([cls]).join(' ')));
    for (const a of moved) w.text = applyEdits(w.text, removeAttr(w.text, targetOf(w), a.name));
    // the rule, before the rules a state starts from and the states, so those still win
    const styles = stylesOf(w);
    const unit = indentUnit(w.text);
    const setters = moved.map((a) => `${unit}<Setter Property="${a.name}" Value="${xmlAttr(a.value)}" />`);
    const snippet = setters.length ? `<Style Selector="${type}.${cls}">\n${setters.join('\n')}\n</Style>` : `<Style Selector="${type}.${cls}" />`;
    const before = styles.children.find((c) => localName(c.name) === 'Style' && (isStateRule(sel(c)) || isBaseRule(sel(c))));
    w.text = applyEdits(w.text, insertChild(w.text, styles, snippet, before ? styles.children.indexOf(before) : undefined));
    return { text: w.text, type, cls, existed: false, moved: moved.map((a) => a.name), selectPath: pathToString(w.path) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * A selector written into a component that names it with a prefix (local|SearchBar...) needs that prefix declared;
 * the component's namespace gets it when the root has no such xmlns.
 */
export function ensureComponentPrefix(text: string, selector: string): string {
  const m = /^(\w+)\|/.exec(selector.trim());
  if (!m || !isComponentText(text)) return text;
  const root = parseAxaml(text).root;
  const info = componentInfo(root);
  if (!root || !info || root.attrs.some((a) => a.name === 'xmlns:' + m[1])) return text;
  return applyEdits(text, setAttr(text, root, 'xmlns:' + m[1], 'using:' + info.ns));
}

/** Where a new rule goes in a component's Styles when the class editor makes one: classes first, states last. */
export function componentRuleIndex(styles: AxamlNode, selector: string): number | undefined {
  const rules = styles.children.filter((c) => localName(c.name) === 'Style');
  const sel = (c: AxamlNode) => getAttr(c, 'Selector')?.value ?? '';
  if (isStateRule(selector)) return undefined;
  const before = rules.find((c) => isStateRule(sel(c)) || (!isBaseRule(selector) && isBaseRule(sel(c))));
  return before ? styles.children.indexOf(before) : undefined;
}
