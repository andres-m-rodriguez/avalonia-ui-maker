/**
 * Writes a new UserControl and, optionally, the model class it shows (the "New user control" wizard of the
 * designer). The control sets x:DataType to the model, so its bindings are compiled and the designer's Bindings
 * panel lists the model's properties. Pure functions over text.
 */
import { encodeAttr } from './parser';

export const PROP_TYPES = ['string', 'int', 'bool', 'DateTime', 'decimal'] as const;
export type PropType = (typeof PROP_TYPES)[number];

export interface ControlProp {
  name: string;
  /** The C# type as written: string, int, bool, DateTime, decimal, or any type of an existing class. */
  type: string;
  /** The model has no setter for it, so a two way binding would not compile. */
  readOnly?: boolean;
}

export interface ControlSpec {
  /** Name of the control (the class and the file). */
  name: string;
  /** Namespace of the control, and of a new model. */
  ns: string;
  /** Folder of the project the control is written to (empty: beside the page that asked). */
  folder?: string;
  /** Folder of a new model class (empty: the same as the control). */
  modelFolder?: string;
  model: {
    mode: 'new' | 'existing' | 'none';
    /** Class name; for a new model it is written, for an existing one it is only referenced. */
    name: string;
    /** Namespace of the model; for a new one it is the namespace of the control. */
    ns: string;
    /** A new model raises PropertyChanged. */
    observable: boolean;
    props: ControlProp[];
  };
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEYWORDS = new Set(['abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked', 'class', 'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else', 'enum', 'event', 'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for', 'foreach', 'goto', 'if', 'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock', 'long', 'namespace', 'new', 'null', 'object', 'operator', 'out', 'override', 'params', 'private', 'protected', 'public', 'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short', 'sizeof', 'static', 'string', 'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'uint', 'ulong', 'unchecked', 'unsafe', 'ushort', 'using', 'virtual', 'void', 'volatile', 'while']);

export function validIdentifier(n: string): boolean {
  return IDENT.test(n) && !KEYWORDS.has(n);
}

/** What is wrong with the spec, or an empty string. */
export function specProblem(spec: ControlSpec): string {
  if (!validIdentifier(spec.name)) return 'Use a valid C# class name for the control.';
  const m = spec.model;
  if (m.mode === 'none') return '';
  if (!validIdentifier(m.name)) return m.mode === 'new' ? 'Use a valid C# class name for the model.' : 'Pick a class for the model.';
  if (m.mode === 'existing') return '';
  if (m.name === spec.name) return 'The model and the control need different names.';
  const seen = new Set<string>();
  for (const p of m.props) {
    if (!validIdentifier(p.name)) return `"${p.name}" is not a valid property name.`;
    if (p.name === m.name) return 'A property cannot have the name of its class.';
    if (seen.has(p.name)) return `${p.name} is listed twice.`;
    seen.add(p.name);
  }
  return '';
}

/** "IsCompleted" becomes "Completed", "DueDate" becomes "Due date". */
export function labelOf(member: string): string {
  const h = member.replace(/^Is(?=[A-Z])/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return h.charAt(0).toUpperCase() + h.slice(1).toLowerCase();
}

type Shape = 'string' | 'bool' | 'date' | 'money' | 'other';
function shapeOf(type: string): Shape {
  const t = type.replace(/\?$/, '').replace(/^System\./, '');
  if (t === 'string') return 'string';
  if (t === 'bool' || t === 'Boolean') return 'bool';
  if (/^DateTime(Offset)?$/.test(t)) return 'date';
  if (/^(decimal|double|float)$/.test(t)) return 'money';
  return 'other';
}

/** The layout rows the starting content shows, one per property: what is drawn and the binding it uses. */
export interface ControlRow {
  member: string;
  readOnly: boolean;
  shape: Shape;
  /** The first string is the heading. */
  title: boolean;
}

export function controlRows(props: ControlProp[]): ControlRow[] {
  let titled = false;
  return props.map((p) => {
    const shape = shapeOf(p.type);
    const title = shape === 'string' && !titled && (titled = true);
    return { member: p.name, readOnly: !!p.readOnly, shape, title };
  });
}

function rowXaml(r: ControlRow): string {
  const b = `{Binding ${r.member}`;
  switch (r.shape) {
    case 'string':
      return r.title
        ? `<TextBlock Text="${b}}" FontSize="16" FontWeight="SemiBold" TextWrapping="Wrap" />`
        : `<TextBlock Text="${b}}" TextWrapping="Wrap" Opacity="0.75" />`;
    case 'bool':
      return `<StackPanel Orientation="Horizontal" Spacing="10">\n    <ToggleSwitch IsChecked="${b}${r.readOnly ? ', Mode=OneWay' : ''}}" />\n    <TextBlock Text="${encodeAttr(labelOf(r.member))}" VerticalAlignment="Center" />\n</StackPanel>`;
    case 'date':
      return `<TextBlock Text="${b}, StringFormat='{}{0:d}'}" />`;
    case 'money':
      return `<TextBlock Text="${b}, StringFormat='{}{0:N2}'}" />`;
    default:
      return `<TextBlock Text="${b}}" />`;
  }
}

function indent(text: string, by: string): string {
  return text.split('\n').map((l) => by + l).join('\n');
}

/** The AXAML of the control: a stack with one control per property of the model. */
export function controlAxaml(spec: ControlSpec): string {
  const m = spec.model;
  const hasModel = m.mode !== 'none' && !!m.name;
  const rows = hasModel ? controlRows(m.props) : [];
  const attrs = [
    'xmlns="https://github.com/avaloniaui"',
    'xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"',
    'xmlns:d="http://schemas.microsoft.com/expression/blend/2008"',
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
    ...(hasModel ? [`xmlns:models="using:${encodeAttr(m.ns)}"`] : []),
    'mc:Ignorable="d" d:DesignWidth="360" d:DesignHeight="160"',
    `x:Class="${encodeAttr(spec.ns)}.${spec.name}"`,
    ...(hasModel ? [`x:DataType="models:${m.name}"`] : []),
  ];
  const inner = rows.length
    ? rows.map((r) => indent(rowXaml(r), '        ')).join('\n')
    : `        <TextBlock Text="${spec.name}" />`;
  return `<UserControl ${attrs.join('\n             ')}>
    <StackPanel Margin="16" Spacing="8">
${inner}
    </StackPanel>
</UserControl>
`;
}

/** The C# of a new model class: plain properties, or ones that raise PropertyChanged so the UI follows changes. */
export function modelCs(spec: ControlSpec): string {
  const m = spec.model;
  const init = (t: string) => (t === 'string' ? ' = "";' : '');
  if (!m.observable) {
    const props = m.props.map((p) => `    public ${p.type} ${p.name} { get; set; }${init(p.type)}`).join('\n');
    return `namespace ${m.ns};

public class ${m.name}
{
${props}
}
`;
  }
  const field = (n: string) => '_' + n.charAt(0).toLowerCase() + n.slice(1);
  const props = m.props
    .map((p) => `    private ${p.type} ${field(p.name)}${init(p.type) || ';'}

    public ${p.type} ${p.name}
    {
        get => ${field(p.name)};
        set
        {
            if (Equals(${field(p.name)}, value)) return;
            ${field(p.name)} = value;
            OnPropertyChanged();
        }
    }`)
    .join('\n\n');
  return `using System.ComponentModel;
using System.Runtime.CompilerServices;

namespace ${m.ns};

public class ${m.name} : INotifyPropertyChanged
{
${props ? props + '\n\n' : ''}    public event PropertyChangedEventHandler? PropertyChanged;

    protected void OnPropertyChanged([CallerMemberName] string? name = null)
        => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
}
`;
}
