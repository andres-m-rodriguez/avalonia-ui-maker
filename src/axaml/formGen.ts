/**
 * Forms from a class: reads the public properties of C# classes and records, suggests a control for each, and
 * writes the AXAML of a form that binds to the class (compiled bindings through x:DataType). Pure functions over
 * text, no VS Code dependency, so they are unit tested.
 */
import { MemberInfo, maskCSharp, namespaceOf, publicProperties, shortTypeName } from './codeBehind';
import { encodeAttr } from './parser';

export type FormKind = 'text' | 'multi' | 'password' | 'date' | 'time' | 'combo' | 'number' | 'toggle' | 'check' | 'readonly';
export const FORM_KINDS: FormKind[] = ['text', 'multi', 'password', 'date', 'time', 'combo', 'number', 'toggle', 'check', 'readonly'];

export interface FormField {
  member: string;
  /** The type as written in the class, such as "DateTimeOffset?". */
  type: string;
  label: string;
  kind: FormKind;
  required: boolean;
  /** Columns the field takes in a two column form. */
  span: 1 | 2;
  placeholder: string;
  /** For a ComboBox over an enum: the enum, its namespace and its members. */
  enumType?: string;
  enumNs?: string;
  enumMembers?: string[];
}

export interface ModelInfo {
  name: string;
  ns: string;
  /** Path of the .cs file that declares it. */
  file: string;
  fields: FormField[];
  /** Properties a form cannot edit (collections, other classes), by name. */
  skipped: string[];
}

export interface EnumInfo {
  name: string;
  ns: string;
  members: string[];
}

/** "DueDate" becomes "Due date"; acronyms stay ("HTTPServer" becomes "HTTP server"); "IsDone" becomes "Done". */
export function humanize(name: string): string {
  let n = name;
  const b = /^(?:Is|Has|Can|Should)(?=[A-Z])/.exec(n);
  if (b) n = n.slice(b[0].length);
  const words = n
    .replace(/_+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return name;
  return words.map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ');
}

const DATE_OFFSET = /^(?:System\.)?DateTimeOffset$/;
const DATE_TIME = /^(?:System\.)?DateTime$/;
const TIME_SPAN = /^(?:System\.)?TimeSpan$/;

/** Control the type suggests, or null when a form cannot edit it. */
export function guessKind(m: MemberInfo, enums: Map<string, EnumInfo>): FormKind | null {
  const t = m.type.replace(/\?$/, '');
  if (m.kind === 'collection') return null;
  if (!m.canWrite) return m.kind === 'string' || m.kind === 'number' || m.kind === 'bool' || DATE_OFFSET.test(t) || DATE_TIME.test(t) || TIME_SPAN.test(t) || enums.has(shortTypeName(t)) ? 'readonly' : null;
  if (m.kind === 'string') {
    if (/pass(word|code)|secret|pin$/i.test(m.name)) return 'password';
    if (/notes?$|description|comments?$|bio$|message|summary|details?$|body|remarks?/i.test(m.name)) return 'multi';
    return 'text';
  }
  if (m.kind === 'bool') return 'toggle';
  if (m.kind === 'number') return 'number';
  if (DATE_OFFSET.test(t) || DATE_TIME.test(t)) return 'date';
  if (TIME_SPAN.test(t)) return 'time';
  if (enums.has(shortTypeName(t))) return 'combo';
  return null;
}

/** Names of properties the class marks as required: a [Required] attribute or the required keyword. */
export function requiredMembers(src: string): Set<string> {
  const masked = maskCSharp(src);
  const out = new Set<string>();
  const type = '[A-Za-z_][\\w.<>,?\\[\\]]*(?:\\s*<[^;{}()]*>)?\\??';
  const kw = new RegExp(`\\brequired\\s+${type}\\s+([A-Za-z_]\\w*)\\s*(?:\\{|=|;)`, 'g');
  for (let m = kw.exec(masked); m; m = kw.exec(masked)) out.add(m[1]);
  const attr = new RegExp(`\\[(?:[^\\]]*,\\s*)?(?:[\\w.]+\\.)?Required(?:Attribute)?\\b[^\\]]*\\]\\s*(?:\\[[^\\]]*\\]\\s*)*(?:public\\s+)?(?:virtual\\s+)?(?:required\\s+)?${type}\\s+([A-Za-z_]\\w*)\\s*\\{`, 'g');
  for (let m = attr.exec(masked); m; m = attr.exec(masked)) out.add(m[1]);
  return out;
}

/** Enums declared in a C# file. */
export function enumsIn(src: string): EnumInfo[] {
  const masked = maskCSharp(src);
  const ns = namespaceOf(src);
  const out: EnumInfo[] = [];
  const re = /\benum\s+([A-Za-z_]\w*)\s*(?::\s*[\w.]+\s*)?\{([^}]*)\}/g;
  for (let m = re.exec(masked); m; m = re.exec(masked)) {
    const members = m[2]
      .split(',')
      .map((x) => x.replace(/\[[^\]]*\]/g, '').split('=')[0].trim())
      .filter((x) => /^[A-Za-z_]\w*$/.test(x));
    if (members.length) out.push({ name: m[1], ns, members });
  }
  return out;
}

/** Controls that can edit a property whose suggested control is `base`. */
export function compatibleKinds(base: FormKind): FormKind[] {
  switch (base) {
    case 'text': case 'multi': case 'password': return ['text', 'multi', 'password', 'readonly'];
    case 'toggle': case 'check': return ['toggle', 'check', 'readonly'];
    case 'number': return ['number', 'readonly'];
    case 'date': return ['date', 'readonly'];
    case 'time': return ['time', 'readonly'];
    case 'combo': return ['combo', 'readonly'];
    default: return ['readonly'];
  }
}

/** The suggested field for a property, or null when a form cannot edit it. */
export function guessField(m: MemberInfo, required: boolean, enums: Map<string, EnumInfo>): FormField | null {
  const kind = guessKind(m, enums);
  if (!kind) return null;
  const label = humanize(m.name);
  const f: FormField = { member: m.name, type: m.type, label, kind, required: required && kind !== 'readonly', span: kind === 'multi' ? 2 : 1, placeholder: '' };
  if (kind === 'text' || kind === 'multi' || kind === 'password') f.placeholder = 'Enter ' + label.toLowerCase();
  if (kind === 'combo') {
    const e = enums.get(shortTypeName(m.type));
    if (e) { f.enumType = e.name; f.enumNs = e.ns; f.enumMembers = e.members; }
    f.placeholder = 'Choose...';
  }
  return f;
}

const CLASS_BASES_TO_SKIP = /\b(?:Window|UserControl|Application|ContentPage|NavigationPage|TabbedPage|CarouselPage|DrawerPage|MultiPage|SelectingMultiPage|Page|Control|ContentControl|TemplatedControl|AvaloniaObject|Attribute|Exception|Style|Styles)\b/;

/** Every class, record and struct of the files that has at least one property a form can edit. */
export function findModels(sources: Array<{ file: string; text: string }>): ModelInfo[] {
  const enums = new Map<string, EnumInfo>();
  for (const s of sources) for (const e of enumsIn(s.text)) if (!enums.has(e.name)) enums.set(e.name, e);
  const out: ModelInfo[] = [];
  for (const s of sources) {
    const masked = maskCSharp(s.text);
    const required = requiredMembers(s.text);
    const ns = namespaceOf(s.text);
    const re = /\b(?:class|record|struct)\s+(?:class\s+|struct\s+)?([A-Za-z_]\w*)\b(?!\s*<)([^{;(=]*)/g;
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      const name = m[1];
      if (CLASS_BASES_TO_SKIP.test(m[2]) || /\bstatic\s+(?:partial\s+)?class\s+\w+$/.test(masked.slice(Math.max(0, m.index - 30), m.index + m[0].length).trim())) continue;
      if (out.some((o) => o.name === name && o.ns === ns)) continue;
      const fields: FormField[] = [];
      const skipped: string[] = [];
      for (const p of publicProperties(s.text, name)) {
        const f = guessField(p, required.has(p.name), enums);
        if (f) fields.push(f);
        else skipped.push(p.name);
      }
      if (fields.length) out.push({ name, ns, file: s.file, fields, skipped });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export interface FormSpec {
  /** Name of the new view (the class and the file). */
  name: string;
  /** Namespace of the new view. */
  ns: string;
  /** Folder of the project the view is written to (empty: beside the page that asked). */
  folder?: string;
  model: { name: string; ns: string };
  title: string;
  columns: 1 | 2;
  fields: FormField[];
  /** Add a Cancel and a Save button row. */
  buttons: boolean;
}

function attr(name: string, value: string): string {
  return ` ${name}="${encodeAttr(value)}"`;
}

/** The control for a field, written as one line of AXAML. */
export function controlXaml(f: FormField, prefixFor: (ns: string) => string): string {
  const b = '{Binding ' + f.member + '}';
  const ph = f.placeholder ? attr('PlaceholderText', f.placeholder) : '';
  const t = f.type.replace(/\?$/, '');
  switch (f.kind) {
    case 'multi': return `<TextBox Text="${b}"${ph} AcceptsReturn="True" TextWrapping="Wrap" MinHeight="88" />`;
    case 'password': return `<TextBox Text="${b}"${ph} PasswordChar="*" />`;
    // DatePicker edits a DateTimeOffset, CalendarDatePicker a DateTime
    case 'date': return DATE_TIME.test(t) ? `<CalendarDatePicker SelectedDate="${b}" HorizontalAlignment="Stretch" />` : `<DatePicker SelectedDate="${b}" />`;
    case 'time': return `<TimePicker SelectedTime="${b}" />`;
    case 'combo': {
      const p = f.enumNs ? prefixFor(f.enumNs) : '';
      const items = (f.enumMembers ?? []).map((m) => `\n    <${p ? p + ':' : ''}${f.enumType}>${m}</${p ? p + ':' : ''}${f.enumType}>`).join('');
      return `<ComboBox SelectedItem="${b}" HorizontalAlignment="Stretch"${ph}>${items}\n</ComboBox>`;
    }
    case 'number': return `<NumericUpDown Value="${b}"${/^(?:System\.)?(?:int|long|short|byte|Int\d+|UInt\d+)$/i.test(t) ? ' FormatString="0"' : ''} />`;
    case 'toggle': return `<ToggleSwitch IsChecked="${b}" />`;
    case 'check': return `<CheckBox IsChecked="${b}"${attr('Content', f.label)} />`;
    case 'readonly': return `<TextBlock Text="${b}" />`;
    default: return `<TextBox Text="${b}"${ph} />`;
  }
}

/** The AXAML of a UserControl with the form: a title, the fields in a Grid, and optionally Cancel and Save. */
export function formAxaml(spec: FormSpec, eol = '\n'): string {
  const cols = spec.columns;
  const prefixes = new Map<string, string>();
  const prefixFor = (ns: string): string => {
    if (!prefixes.has(ns)) prefixes.set(ns, ns === spec.model.ns ? 'models' : 'enums' + prefixes.size);
    return prefixes.get(ns) as string;
  };
  if (spec.model.ns) prefixFor(spec.model.ns);
  // rows and columns: a full width field, or any field in a one column form, takes its own row
  const placed: Array<{ f: FormField; row: number; col: number; wide: boolean }> = [];
  let row = 0;
  let col = 0;
  for (const f of spec.fields) {
    const wide = cols === 1 || f.span === 2;
    if (wide && col !== 0) { row++; col = 0; }
    placed.push({ f, row, col, wide });
    if (wide || col === 1) { row++; col = 0; } else col = 1;
  }
  const rows = col === 0 ? row : row + 1;
  const body: string[] = [];
  for (const p of placed) {
    const at = `Grid.Row="${p.row}"` + (cols === 2 ? ` Grid.Column="${p.col}"` + (p.wide ? ' Grid.ColumnSpan="2"' : '') : '');
    const label = p.f.kind === 'check' ? [] : [`    <TextBlock${attr('Text', p.f.label + (p.f.required ? ' *' : ''))} />`];
    const control = controlXaml(p.f, prefixFor).split('\n').map((l) => '    ' + l);
    body.push(`<StackPanel ${at} Spacing="4">`, ...label, ...control, '</StackPanel>');
  }
  const ind = (lines: string[], n: number) => lines.map((l) => ' '.repeat(n) + l);
  const grid = [
    `<Grid${cols === 2 ? ' ColumnDefinitions="*,*"' : ''} RowDefinitions="${Array.from({ length: Math.max(rows, 1) }, () => 'Auto').join(',')}" ColumnSpacing="16" RowSpacing="14">`,
    ...ind(body, 4),
    '</Grid>',
  ];
  const inner = [
    `<TextBlock${attr('Text', spec.title)} FontSize="22" FontWeight="SemiBold" />`,
    ...grid,
    ...(spec.buttons ? ['<StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Spacing="8">', '    <Button Content="Cancel" Click="OnCancel" />', '    <Button Content="Save" Classes="accent" Click="OnSave" />', '</StackPanel>'] : []),
  ];
  const xmlns = [...prefixes.entries()].map(([ns, p]) => `\n             xmlns:${p}="using:${ns}"`).join('');
  const modelRef = (spec.model.ns ? 'models:' : '') + spec.model.name;
  const head = `<UserControl xmlns="https://github.com/avaloniaui"
             xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
             xmlns:d="http://schemas.microsoft.com/expression/blend/2008"
             xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"${xmlns}
             mc:Ignorable="d" d:DesignWidth="${cols === 2 ? 720 : 480}" d:DesignHeight="${120 + rows * 76}"
             x:Class="${spec.ns}.${spec.name}"
             x:DataType="${modelRef}">`;
  const out = [head, '    <ScrollViewer>', '        <StackPanel Margin="24" Spacing="20" MaxWidth="720" HorizontalAlignment="Stretch">', ...ind(inner, 12), '        </StackPanel>', '    </ScrollViewer>', '</UserControl>', ''];
  return out.join('\n').replace(/\n/g, eol);
}

/**
 * The code-behind of the form. With the Cancel and Save buttons it exposes them as the events Saved (carrying the
 * edited object) and Cancelled, so the page that hosts the form decides what happens next.
 */
export function formCodeBehind(spec: FormSpec): string {
  const model = spec.model.name;
  const usings = ['Avalonia.Controls'];
  if (spec.buttons) {
    usings.push('Avalonia.Interactivity');
    usings.unshift('System');
    if (spec.model.ns && spec.model.ns !== spec.ns) usings.push(spec.model.ns);
  }
  const head = usings.sort((a, b) => (a.startsWith('System') === b.startsWith('System') ? a.localeCompare(b) : a.startsWith('System') ? -1 : 1)).map((u) => `using ${u};`).join('\n');
  const events = spec.buttons
    ? `
    /// <summary>Raised when Save is pressed, with the object the form edits.</summary>
    public event EventHandler<${model}>? Saved;

    /// <summary>Raised when Cancel is pressed.</summary>
    public event EventHandler? Cancelled;

    private void OnSave(object? sender, RoutedEventArgs e)
    {
        if (DataContext is ${model} item)
            Saved?.Invoke(this, item);
    }

    private void OnCancel(object? sender, RoutedEventArgs e)
    {
        Cancelled?.Invoke(this, EventArgs.Empty);
    }
`
    : '';
  return `${head}

namespace ${spec.ns};

public partial class ${spec.name} : UserControl
{
    public ${spec.name}()
    {
        InitializeComponent();
    }
${events}}
`;
}