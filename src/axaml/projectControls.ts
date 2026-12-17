/**
 * The controls a project defines itself, for the toolbox: UserControls written in AXAML and C# classes that derive
 * from an Avalonia control. Also the xmlns prefix a page needs to use one. Pure functions over text.
 */
import { AxamlNode } from './parser';
import { maskCSharp, namespaceOf } from './codeBehind';
import { controlDef } from './catalog';

export interface ProjectControl {
  /** Element name, such as "TodoTaskForm". */
  tag: string;
  /** CLR namespace, such as "My.App.Views". */
  ns: string;
  desc: string;
  /** Where it is declared, relative to the project. */
  file: string;
  /** The class its x:DataType names, when it has one: the model it shows. */
  dataType?: string;
  /** The Avalonia properties its class registers (StyledProperty, DirectProperty), so the Properties panel can offer them. */
  props?: ControlProperty[];
}

export interface ControlProperty {
  name: string;
  /** The C# type as written: string, bool, double?, IBrush, Thickness. */
  type: string;
}

/**
 * The Avalonia properties a class registers: `StyledProperty<T> TextProperty = AvaloniaProperty.Register<Owner, T>(...)`
 * and `DirectProperty<Owner, T> ...Property`. Only those owned by this class are listed, so a property it merely
 * reuses from a base class is not. Attached properties are left out: they are set on other controls.
 */
export function readControlProperties(src: string, className: string): ControlProperty[] {
  const out: ControlProperty[] = [];
  const re = /\b(StyledProperty|DirectProperty)\s*<([^;=]+?)>\s+(\w+)Property\s*=\s*([\s\S]*?);/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const args = splitTypeArgs(m[2]);
    let type = args[0] ?? '';
    let owner = '';
    if (m[1] === 'DirectProperty') {
      owner = args[0] ?? '';
      type = args[1] ?? '';
    } else {
      owner = /Register(?:Direct)?\s*<\s*([\w.]+)/.exec(m[4])?.[1] ?? '';
    }
    if (!type || (owner && owner.split('.').pop() !== className)) continue;
    if (!out.some((p) => p.name === m[3])) out.push({ name: m[3], type: type.trim() });
  }
  return out;
}

/** "Owner, Dictionary<string, int>" into its top level arguments. */
function splitTypeArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '<') depth++;
    if (ch === '>') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The xmlns prefix that maps to a CLR namespace on the root, plus the attribute to add when none does. */
export function nsPrefixFor(root: AxamlNode, ns: string): { prefix: string; changes: Record<string, string> } {
  const existing = root.attrs.find((a) => a.name.startsWith('xmlns:') && (a.value === 'using:' + ns || new RegExp('^clr-namespace:' + ns.replace(/\./g, '\\.') + '(;|$)').test(a.value)));
  if (existing) return { prefix: existing.name.slice(6), changes: {} };
  let prefix = 'local';
  let k = 0;
  while (root.attrs.some((a) => a.name === 'xmlns:' + prefix)) prefix = 'local' + ++k;
  return { prefix, changes: { ['xmlns:' + prefix]: 'using:' + ns } };
}

/** A UserControl (or other AXAML control) from the x:Class of its file, or null when it has no usable namespace. */
export function controlFromXClass(xClass: string | undefined, file: string, kind: string, dataType?: string): ProjectControl | null {
  if (!xClass || !xClass.includes('.')) return null;
  const i = xClass.lastIndexOf('.');
  const tag = xClass.slice(i + 1);
  const out: ProjectControl = { tag, ns: xClass.slice(0, i), desc: (kind === 'UserControl' ? 'UserControl' : kind) + ' in ' + file, file };
  if (dataType) out.dataType = dataType;
  return out;
}

/** Bases a class can derive from to be a control a page can hold. */
const CONTROL_BASES = new Set(['Control', 'TemplatedControl', 'ContentControl', 'UserControl', 'Decorator', 'Panel', 'ItemsControl', 'HeaderedContentControl', 'SelectingItemsControl', 'Border', 'Canvas', 'Grid', 'StackPanel', 'Button', 'TextBlock', 'TextBox', 'Image', 'Shape', 'Path']);
const NOT_A_CONTROL = /(Window|Application|App|Attribute|Behavior|Converter)$/;

/** C# classes in the files that derive from an Avalonia control and have a namespace. */
export function findCustomControls(sources: Array<{ file: string; text: string }>): ProjectControl[] {
  const out: ProjectControl[] = [];
  for (const s of sources) {
    if (/\.axaml\.cs$/i.test(s.file)) continue;
    const masked = maskCSharp(s.text);
    const ns = namespaceOf(s.text);
    if (!ns) continue;
    const re = /\b(?:(abstract|static)\s+)?(?:partial\s+)?(?:sealed\s+)?class\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?\s*:\s*([A-Za-z_][\w.]*)/g;
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      const before = masked.slice(Math.max(0, m.index - 40), m.index);
      if (m[1] || /\babstract\s+$/.test(before) || /\bstatic\s+$/.test(before)) continue;
      const base = m[3].split('.').pop() as string;
      const name = m[2];
      if (!CONTROL_BASES.has(base) && !controlDef(base)) continue;
      if (NOT_A_CONTROL.test(name) || controlDef(name)) continue;
      const props = readControlProperties(s.text, name);
      out.push({ tag: name, ns, desc: 'Control class in ' + s.file, file: s.file, ...(props.length ? { props } : {}) });
    }
  }
  return out;
}

/** Merges the AXAML and C# controls: one entry per namespace and name, sorted by name. */
export function mergeProjectControls(...lists: ProjectControl[][]): ProjectControl[] {
  const seen = new Set<string>();
  const out: ProjectControl[] = [];
  for (const l of lists) for (const c of l) {
    const k = c.ns + '.' + c.tag;
    if (seen.has(k) || controlDef(c.tag)) continue;
    seen.add(k);
    out.push(c);
  }
  return out.sort((a, b) => a.tag.localeCompare(b.tag));
}
