import { ensureUsing, findClassBody, maskCSharp } from './codeBehind';
import { TextEdit, applyEdits, eolOf, indentUnit } from './edit';

export interface ReactiveOptions {
  /** Add `DataContext = this;` after InitializeComponent() (code-behind binding). */
  setDataContext: boolean;
  nullable: boolean;
  /** False for properties that never need to raise PropertyChanged (collections): only DataContext is set. */
  notify?: boolean;
}

export interface ReactiveResult {
  text: string;
  changed: boolean;
  /** Human readable remarks for the user, for example things that could not be changed. */
  notes: string[];
}

const FRAMEWORK_BASES = new Set(['Window', 'UserControl', 'ContentControl', 'Control', 'TemplatedControl', 'Object', 'object', 'Page', 'ContentPage', 'NavigationPage', 'TabbedPage', 'CarouselPage', 'DrawerPage', 'MultiPage', 'SelectingMultiPage']);
/** Avalonia types derive from AvaloniaObject, which already declares a PropertyChanged event. */
const AVALONIA_OBJECT_BASES = new Set(['Window', 'UserControl', 'ContentControl', 'Control', 'TemplatedControl', 'Page', 'ContentPage', 'NavigationPage', 'TabbedPage', 'CarouselPage', 'DrawerPage', 'MultiPage', 'SelectingMultiPage']);
const TOOLKIT_BASES = new Set(['ObservableObject', 'ObservableRecipient', 'ObservableValidator', 'BindableBase']);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lowerFirst(s: string): string {
  return s ? s[0].toLowerCase() + s.slice(1) : s;
}

/**
 * Makes a `{ get; set; }` string property of a class raise change notifications, so that bindings update
 * when the code assigns it. For a view (Window or UserControl) the class also implements
 * INotifyPropertyChanged, and `DataContext = this;` is added so that `{Binding Prop}` resolves.
 * Nothing is changed for classes that derive from an unknown base class: those are reported in `notes`.
 */
export function makeReactive(src: string, className: string, prop: string, opts: ReactiveOptions): ReactiveResult | null {
  const body = findClassBody(src, className);
  if (!body) return null;
  const masked = maskCSharp(src);
  const eol = eolOf(src);
  const unit = indentUnit(src);
  const notes: string[] = [];
  const edits: TextEdit[] = [];
  let needsPlumbing = false;

  const headerEnd = body.open;
  const header = masked.slice(body.classStart, headerEnd).replace(/\bwhere\b[\s\S]*$/, '');
  const baseMatch = /:\s*([\s\S]*)$/.exec(header);
  const bases = baseMatch
    ? baseMatch[1]
        .split(',')
        .map((b) => b.trim().replace(/<[\s\S]*$/, '').split('.').pop() as string)
        .filter(Boolean)
    : [];
  const classText = masked.slice(body.open + 1, body.close);
  const hasInpc = bases.includes('INotifyPropertyChanged') || /\bevent\s+[\w.]*PropertyChangedEventHandler\b/.test(classText);
  const toolkit = bases.some((b) => TOOLKIT_BASES.has(b));
  const unknownBase = bases.find((b) => !FRAMEWORK_BASES.has(b) && !TOOLKIT_BASES.has(b) && b !== 'INotifyPropertyChanged' && !/^I[A-Z]/.test(b));
  // a property that already raises PropertyChanged for itself (for example one added by the designer)
  const alreadyNotifying = hasInpc && new RegExp(`nameof\\(\\s*${escapeRe(prop)}\\s*\\)`).test(classText);
  const helper = /\bvoid\s+(OnPropertyChanged|NotifyPropertyChanged|RaisePropertyChanged)\s*\(\s*(?:\[[^\]]*\]\s*)?string\b/.exec(classText)?.[1];

  // ---- the property itself
  const ls = src.lastIndexOf('\n', body.classStart - 1) + 1;
  const classIndent = /^[ \t]*/.exec(src.slice(ls))![0];
  const ind = classIndent + unit;

  const propRe = new RegExp(
    `\\bpublic\\s+((?:(?:virtual|override|new|required)\\s+)*)([\\w.<>\\[\\]?]+)\\s+${escapeRe(prop)}\\s*\\{\\s*get;\\s*((?:private|protected|internal)\\s+)?set;\\s*\\}(\\s*=\\s*[^;]*;)?`,
    'g'
  );
  propRe.lastIndex = body.open;
  let pm: RegExpExecArray | null;
  let converted = false;
  const skipProperty = opts.notify === false;
  while (!skipProperty && (pm = propRe.exec(masked)) && pm.index < body.close) {
    if (unknownBase && !hasInpc && !toolkit) {
      notes.push(`${className} derives from ${unknownBase}. Make ${prop} raise PropertyChanged there (for example with [ObservableProperty]); it was left unchanged.`);
      break;
    }
    if (hasInpc && !toolkit && !helper) {
      notes.push(`${className} already declares PropertyChanged but has no raise method I can call, so ${prop} was left unchanged.`);
      break;
    }
    const mods = pm[1];
    const type = pm[2];
    const setMod = pm[3] ?? '';
    const initRaw = pm[4] ? src.slice(pm.index + pm[0].length - pm[4].length, pm.index + pm[0].length) : '';
    const init = initRaw ? ' ' + initRaw.replace(/^\s*/, '').replace(/;\s*$/, '') + ';' : ';';
    let field = '_' + lowerFirst(prop);
    if (new RegExp(`\\b${escapeRe(field)}\\b`).test(masked)) field += 'Field';
    const raise = toolkit ? '' : `${helper ?? 'NotifyPropertyChanged'}(nameof(${prop}));`;
    const lines = [
      `private ${type} ${field}${init}`,
      '',
      `${ind}public ${mods}${type} ${prop}`,
      `${ind}{`,
      `${ind}${unit}get => ${field};`,
    ];
    if (toolkit) {
      lines.push(`${ind}${unit}${setMod}set => SetProperty(ref ${field}, value);`);
    } else {
      lines.push(
        `${ind}${unit}${setMod}set`,
        `${ind}${unit}{`,
        `${ind}${unit}${unit}if (Equals(${field}, value)) return;`,
        `${ind}${unit}${unit}${field} = value;`,
        `${ind}${unit}${unit}${raise}`,
        `${ind}${unit}}`
      );
    }
    lines.push(`${ind}}`);
    edits.push({ start: pm.index, end: pm.index + pm[0].length, text: lines.join(eol) });
    converted = true;
    needsPlumbing = !hasInpc && !toolkit;
    break;
  }
  if (!converted && !skipProperty && !alreadyNotifying && !notes.length) {
    const custom = new RegExp(`\\b${escapeRe(prop)}\\s*(\\{|=>)`).test(classText);
    notes.push(custom ? `${prop} already has custom accessors, so it was left as is.` : `${prop} was not found as a simple { get; set; } property in ${className}.`);
  }

  // ---- INotifyPropertyChanged plumbing
  if (needsPlumbing) {
    const q = opts.nullable ? '?' : '';
    const avaloniaBase = bases.some((b) => AVALONIA_OBJECT_BASES.has(b));
    // An AvaloniaObject (Window, UserControl, ...) already has a PropertyChanged event with another delegate type.
    // A public event with the same name would hide it (the old `new event` form), so Avalonia's event would be
    // unreachable through the view type. The INPC event is therefore implemented explicitly, which keeps the
    // public member list of the view unchanged; INotifyPropertyChanged subscribers still see it.
    const members = (avaloniaBase
      ? [
          `${ind}private PropertyChangedEventHandler${q} _propertyChanged;`,
          '',
          `${ind}event PropertyChangedEventHandler${q} INotifyPropertyChanged.PropertyChanged`,
          `${ind}{`,
          `${ind}${unit}add => _propertyChanged += value;`,
          `${ind}${unit}remove => _propertyChanged -= value;`,
          `${ind}}`,
          '',
          `${ind}protected void NotifyPropertyChanged([CallerMemberName] string${q} propertyName = null)`,
          `${ind}${unit}=> _propertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));`,
        ]
      : [
          `${ind}public event PropertyChangedEventHandler${q} PropertyChanged;`,
          '',
          `${ind}protected void NotifyPropertyChanged([CallerMemberName] string${q} propertyName = null)`,
          `${ind}${unit}=> PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));`,
        ]
    ).join(eol);
    const lineStart = src.lastIndexOf('\n', body.close - 1) + 1;
    const onlyWs = /^[ \t]*$/.test(src.slice(lineStart, body.close));
    if (onlyWs) edits.push({ start: lineStart, end: lineStart, text: eol + members + eol });
    else edits.push({ start: body.close, end: body.close, text: eol + eol + members + eol });
    // class header
    let end = body.classStart + header.length;
    while (end > body.classStart && /\s/.test(src[end - 1])) end--;
    edits.push({ start: end, end, text: baseMatch ? ', INotifyPropertyChanged' : ' : INotifyPropertyChanged' });
  }

  // ---- DataContext
  if (opts.setDataContext && (converted || skipProperty || alreadyNotifying)) {
    if (/\bDataContext\s*=/.test(classText)) {
      // already assigned somewhere; leave it
    } else {
      const ic = /\bInitializeComponent\s*\(\s*\)\s*;/g;
      ic.lastIndex = body.open;
      const m = ic.exec(masked);
      if (m && m.index < body.close) {
        const lineStartIc = src.lastIndexOf('\n', m.index - 1) + 1;
        const indIc = /^[ \t]*/.exec(src.slice(lineStartIc))![0];
        const at = m.index + m[0].length;
        edits.push({ start: at, end: at, text: eol + indIc + 'DataContext = this;' });
      } else notes.push('No InitializeComponent() call was found, so set DataContext yourself.');
    }
  }

  let text = applyEdits(src, edits);
  if (needsPlumbing) {
    text = ensureUsing(text, 'System.ComponentModel');
    text = ensureUsing(text, 'System.Runtime.CompilerServices');
  }
  return { text, changed: text !== src, notes };
}
