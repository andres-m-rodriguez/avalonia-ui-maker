/**
 * Writes a control class: a class that derives from an Avalonia control and raises .NET events for pointer and tap
 * input. Pure functions, no VS Code dependency.
 */

export const CONTROL_BASES = ['Control', 'Border', 'ContentControl', 'Button'] as const;

export interface ClassEvent {
  id: string;
  label: string;
  /** What the event is called in C#, and its delegate type. */
  member: string;
  delegateType: string;
  /** The override that raises it, and the argument passed to the event. */
  override: string;
  overrideArgs: string;
  raise: string;
  using: string[];
}

/** The events the form offers. Each one is a real override on Control, so the generated class compiles. */
export const CLASS_EVENTS: ClassEvent[] = [
  {
    id: 'hover', label: 'Hover (enter and leave)', member: 'HoverChanged', delegateType: 'EventHandler<bool>',
    override: 'OnPointerEntered', overrideArgs: 'PointerEventArgs e', raise: 'HoverChanged?.Invoke(this, true);', using: ['Avalonia.Input'],
  },
  {
    id: 'pressed', label: 'Pressed', member: 'Pressed', delegateType: 'EventHandler<PointerPressedEventArgs>',
    override: 'OnPointerPressed', overrideArgs: 'PointerPressedEventArgs e', raise: 'Pressed?.Invoke(this, e);', using: ['Avalonia.Input'],
  },
  {
    id: 'released', label: 'Released', member: 'Released', delegateType: 'EventHandler<PointerReleasedEventArgs>',
    override: 'OnPointerReleased', overrideArgs: 'PointerReleasedEventArgs e', raise: 'Released?.Invoke(this, e);', using: ['Avalonia.Input'],
  },
  {
    id: 'tapped', label: 'Tapped', member: 'Tapped', delegateType: 'EventHandler<TappedEventArgs>',
    override: 'OnTapped', overrideArgs: 'TappedEventArgs e', raise: 'Tapped?.Invoke(this, e);', using: ['Avalonia.Input'],
  },
];

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The problem with a class name, or null when it can be written. */
export function validateClassName(name: string): string | null {
  if (!IDENT.test(name)) return '"' + name + '" is not a valid C# class name.';
  if (/^(Control|Border|Button|ContentControl|Window|Page)$/.test(name)) return name + ' is already an Avalonia class name.';
  return null;
}

/** Source for the class. Events are chosen by id; an unknown id is ignored. */
export function controlClassSource(ns: string, name: string, base: string, eventIds: string[], nullable: boolean, eol = '\n', unit = '    '): string {
  const events = CLASS_EVENTS.filter((e) => eventIds.includes(e.id));
  const q = nullable ? '?' : '';
  const usings = new Set<string>(['System', 'Avalonia.Controls']);
  for (const e of events) for (const u of e.using) usings.add(u);
  const body: string[] = [];
  for (const e of events) {
    body.push(`${unit}public event ${e.delegateType}${q} ${e.member};`);
  }
  for (const e of events) {
    body.push('');
    body.push(`${unit}protected override void ${e.override}(${e.overrideArgs})`);
    body.push(`${unit}{`);
    body.push(`${unit}${unit}base.${e.override}(e);`);
    body.push(`${unit}${unit}${e.raise}`);
    body.push(`${unit}}`);
  }
  // hover also reports leaving the control, so the handler gets true on enter and false on leave
  if (events.some((e) => e.id === 'hover')) {
    body.push('');
    body.push(`${unit}protected override void OnPointerExited(PointerEventArgs e)`);
    body.push(`${unit}{`);
    body.push(`${unit}${unit}base.OnPointerExited(e);`);
    body.push(`${unit}${unit}HoverChanged?.Invoke(this, false);`);
    body.push(`${unit}}`);
  }
  const lines: string[] = [];
  for (const u of [...usings].sort()) lines.push(`using ${u};`);
  lines.push('');
  if (ns) { lines.push(`namespace ${ns};`, ''); }
  lines.push(`public class ${name} : ${base}`, '{');
  // the body is indented one level inside the class, or at the top of the file when there is no namespace
  lines.push(...body.map((l) => (l === '' ? '' : l)));
  lines.push('}', '');
  return lines.join(eol);
}
