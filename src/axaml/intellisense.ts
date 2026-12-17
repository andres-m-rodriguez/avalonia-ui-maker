/**
 * Pure IntelliSense logic for AXAML (no VS Code dependency): figures out what
 * the cursor is in, and which completions / hover text apply. The VS Code
 * providers in intellisenseProvider.ts only adapt these results.
 */
import { ATTACHED_PROPS, COMMON_PROPS, CONTROLS, NAMED_COLORS, PropDef, controlDef, eventsFor, propsFor } from './catalog';

export type CtxKind = 'text' | 'element' | 'closing' | 'attrName' | 'attrValue';

export interface CursorContext {
  kind: CtxKind;
  prefix: string; // text typed so far for the thing being completed
  tag?: string; // enclosing tag (qualified name as written)
  attr?: string; // attribute whose value is being edited
  present: Set<string>; // attributes already on the tag
  parentTag?: string; // closest enclosing open element
  openStack: string[]; // names of open elements enclosing the cursor
  valueStart?: number; // offset where the attribute value begins
}

/** Names of elements still open at `offset`, ignoring comments and self-closing tags. */
export function openElements(text: string, offset: number): string[] {
  const stack: string[] = [];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([^\s<>\/"'=!?]+)((?:"[^"]*"|'[^']*'|[^<>"'])*?)(\/?)>/g;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && m.index < offset) {
    if (m[0].startsWith('<!') || m[0].startsWith('<?')) continue;
    if (m.index + m[0].length > offset) break;
    const closing = m[1] === '/';
    const name = m[2];
    const selfClose = m[4] === '/';
    if (closing) {
      const i = stack.lastIndexOf(name);
      if (i >= 0) stack.length = i;
    } else if (!selfClose) stack.push(name);
  }
  return stack;
}

export function contextAt(text: string, offset: number): CursorContext {
  const before = text.slice(0, offset);
  const empty = (kind: CtxKind, prefix = ''): CursorContext => ({ kind, prefix, present: new Set(), openStack: openElements(text, offset) });

  // inside a comment?
  const lastOpenC = before.lastIndexOf('<!--');
  if (lastOpenC >= 0 && before.indexOf('-->', lastOpenC) < 0) return empty('text');

  const lt = before.lastIndexOf('<');
  if (lt < 0) return empty('text');
  const tail = before.slice(lt);
  // is the tag already closed before the cursor (outside quotes)?
  let quote = '';
  let closed = false;
  for (let i = 1; i < tail.length; i++) {
    const c = tail[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '>') {
      closed = true;
      break;
    }
  }
  if (closed) return empty('text');

  if (tail.startsWith('</')) {
    const ctx = empty('closing', tail.slice(2));
    ctx.openStack = openElements(text, lt);
    return ctx;
  }
  const nameM = /^<([^\s<>\/"'=]*)/.exec(tail)!;
  const tagName = nameM[1];
  const afterName = tail.slice(nameM[0].length);
  if (!/\s/.test(afterName[0] ?? 'x') && afterName.length === 0) {
    const ctx = empty('element', tagName);
    ctx.openStack = openElements(text, lt);
    ctx.parentTag = ctx.openStack[ctx.openStack.length - 1];
    return ctx;
  }

  // attributes
  const present = new Set<string>();
  const attrRe = /([^\s=<>\/"']+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  let lastEnd = 0;
  while ((m = attrRe.exec(afterName))) {
    present.add(m[1]);
    lastEnd = m.index + m[0].length;
  }
  const rest = afterName.slice(lastEnd);
  const ctxBase = { tag: tagName, present, openStack: openElements(text, lt), parentTag: undefined as string | undefined };
  ctxBase.parentTag = ctxBase.openStack[ctxBase.openStack.length - 1];
  const val = /([^\s=<>\/"']+)\s*=\s*(["'])([^"']*)$/.exec(rest);
  if (val) {
    return { kind: 'attrValue', prefix: val[3], attr: val[1], valueStart: offset - val[3].length, ...ctxBase };
  }
  const nm = /([^\s=<>\/"']*)$/.exec(rest);
  return { kind: 'attrName', prefix: nm ? nm[1] : '', ...ctxBase };
}

export interface Completion {
  label: string;
  kind: 'element' | 'property' | 'event' | 'value' | 'color' | 'method' | 'snippet' | 'keyword';
  detail?: string;
  documentation?: string;
  insertText?: string;
  sortText?: string;
}

const KNOWN_PREFIXES = ['xmlns', 'xmlns:x', 'xmlns:d', 'xmlns:mc', 'x:Name', 'x:Class', 'x:Key', 'x:DataType', 'x:CompileBindings', 'mc:Ignorable', 'd:DesignWidth', 'd:DesignHeight'];

export function elementCompletions(parentTag: string | undefined, prefix: string): Completion[] {
  const out: Completion[] = [];
  const p = prefix.toLowerCase();
  const parentLocal = parentTag ? parentTag.slice(parentTag.lastIndexOf(':') + 1) : undefined;
  // property element syntax for the parent, e.g. <Grid.RowDefinitions>
  if (parentLocal) {
    const def = controlDef(parentLocal);
    if (parentLocal === 'Grid') {
      out.push({ label: 'Grid.RowDefinitions', kind: 'element', detail: 'property element', insertText: 'Grid.RowDefinitions>\n    <RowDefinition Height="*" />\n</Grid.RowDefinitions>' });
      out.push({ label: 'Grid.ColumnDefinitions', kind: 'element', detail: 'property element', insertText: 'Grid.ColumnDefinitions>\n    <ColumnDefinition Width="*" />\n</Grid.ColumnDefinitions>' });
    } else if (parentLocal === 'SplitView') {
      out.push({ label: 'SplitView.Pane', kind: 'element', detail: 'property element', insertText: 'SplitView.Pane>\n    \n</SplitView.Pane>' });
    } else if (parentLocal === 'DrawerPage') {
      out.push({ label: 'DrawerPage.Drawer', kind: 'element', detail: 'property element', insertText: 'DrawerPage.Drawer>\n    \n</DrawerPage.Drawer>' });
    }
    if (def) {
      for (const pr of def.props.filter((x) => x.kind === 'text' || x.name === 'Content')) {
        out.push({ label: `${parentLocal}.${pr.name}`, kind: 'element', detail: 'property element', insertText: `${parentLocal}.${pr.name}>\n    \n</${parentLocal}.${pr.name}>` });
      }
    }
    if (parentLocal === 'Grid') {
      out.push({ label: 'RowDefinition', kind: 'element', insertText: 'RowDefinition Height="*" />' });
      out.push({ label: 'ColumnDefinition', kind: 'element', insertText: 'ColumnDefinition Width="*" />' });
    }
  }
  for (const c of CONTROLS) {
    if (c.tag.toLowerCase().includes(p) || p === '') {
      const isContainer = c.container !== 'none';
      out.push({
        label: c.tag,
        kind: 'element',
        detail: c.section || 'control',
        documentation: c.desc + (c.note ? `\n\n${c.note}` : ''),
        insertText: isContainer ? `${c.tag}>\n    $0\n</${c.tag}>` : `${c.tag} $0/>`,
        sortText: (c.section ? '1' : '2') + c.tag,
      });
    }
  }
  return out;
}

export function attributeCompletions(tag: string, present: Set<string>, parentTag: string | undefined, handlers: string[] = []): Completion[] {
  const local = tag.slice(tag.lastIndexOf(':') + 1);
  const out: Completion[] = [];
  const seen = new Set<string>();
  const push = (c: Completion) => {
    if (present.has(c.label) || seen.has(c.label)) return;
    seen.add(c.label);
    out.push(c);
  };
  for (const p of propsFor(local)) {
    push({ label: p.name, kind: 'property', detail: `${kindLabel(p)}${p.default ? ` = ${p.default}` : ''}`, documentation: p.desc, insertText: `${p.name}="$0"`, sortText: '1' + p.name });
  }
  for (const e of eventsFor(local)) {
    push({ label: e.name, kind: 'event', detail: `event (${e.args.split('.').pop()})`, documentation: e.desc, insertText: `${e.name}="$0"`, sortText: '3' + e.name });
  }
  // attached properties offered by the parent layout, plus all common ones
  const parentLocal = parentTag ? parentTag.slice(parentTag.lastIndexOf(':') + 1) : undefined;
  const kind = parentLocal ? controlDef(parentLocal)?.container : undefined;
  if (kind && ATTACHED_PROPS[kind]) {
    for (const p of ATTACHED_PROPS[kind]) push({ label: p.name, kind: 'property', detail: 'attached', documentation: p.desc, insertText: `${p.name}="$0"`, sortText: '0' + p.name });
  }
  for (const group of Object.values(ATTACHED_PROPS)) {
    for (const p of group) push({ label: p.name, kind: 'property', detail: 'attached', documentation: p.desc, insertText: `${p.name}="$0"`, sortText: '4' + p.name });
  }
  for (const n of KNOWN_PREFIXES) push({ label: n, kind: 'keyword', insertText: `${n}="$0"`, sortText: '5' + n });
  void handlers;
  return out;
}

export function valueCompletions(tag: string, attr: string, handlers: string[], prefix: string): Completion[] {
  const local = tag.slice(tag.lastIndexOf(':') + 1);
  const out: Completion[] = [];
  const def = propsFor(local).concat(COMMON_PROPS, ...Object.values(ATTACHED_PROPS)).find((p) => p.name === attr);
  const ev = eventsFor(local).find((e) => e.name === attr);
  if (ev) {
    for (const h of handlers) out.push({ label: h, kind: 'method', detail: 'method in code-behind' });
    return out;
  }
  if (!def) return out;
  if (def.kind === 'bool') {
    out.push({ label: 'True', kind: 'value' }, { label: 'False', kind: 'value' });
  } else if (def.kind === 'tristate') {
    out.push({ label: 'True', kind: 'value' }, { label: 'False', kind: 'value' });
  } else if (def.kind === 'enum' && def.values) {
    for (const v of def.values) out.push({ label: v, kind: 'value', detail: def.default === v ? 'default' : undefined });
  } else if (def.kind === 'color') {
    for (const c of NAMED_COLORS) out.push({ label: c, kind: 'color' });
    out.push({ label: '{DynamicResource }', kind: 'keyword', insertText: '{DynamicResource $0}' });
    out.push({ label: '{StaticResource }', kind: 'keyword', insertText: '{StaticResource $0}' });
  }
  void prefix;
  return out;
}

function kindLabel(p: PropDef): string {
  switch (p.kind) {
    case 'enum':
      return 'enum';
    case 'bool':
      return 'bool';
    case 'tristate':
      return 'bool?';
    case 'number':
      return 'double';
    case 'color':
      return 'IBrush';
    case 'thickness':
      return 'Thickness';
    case 'corner':
      return 'CornerRadius';
    case 'font':
      return 'FontFamily';
    case 'image':
      return 'IImage';
    default:
      return 'string';
  }
}

export function hoverForElement(tag: string): string | undefined {
  const local = tag.slice(tag.lastIndexOf(':') + 1);
  const d = controlDef(local);
  if (!d) return undefined;
  return `**${d.tag}**${d.section ? ` · ${d.section}` : ''}\n\n${d.desc}${d.note ? `\n\n_${d.note}_` : ''}`;
}

export function hoverForAttribute(tag: string, attr: string): string | undefined {
  const local = tag.slice(tag.lastIndexOf(':') + 1);
  const p = propsFor(local).concat(...Object.values(ATTACHED_PROPS)).find((x) => x.name === attr);
  if (p) {
    const vals = p.values ? `\n\nValues: ${p.values.map((v) => `\`${v}\``).join(', ')}` : '';
    return `**${p.name}** (${kindLabel(p)})\n\n${p.desc}${p.default !== undefined ? `\n\nDefault: \`${p.default}\`` : ''}${vals}`;
  }
  const e = eventsFor(local).find((x) => x.name === attr);
  if (e) return `**${e.name}** (event)\n\n${e.desc}\n\nHandler: \`void Handler(object? sender, ${e.args.split('.').pop()} e)\``;
  return undefined;
}

/** True for attributes whose value is a brush. */
export function isColorAttribute(tag: string, attr: string): boolean {
  const local = tag.slice(tag.lastIndexOf(':') + 1);
  const p = propsFor(local).find((x) => x.name === attr);
  return !!p && p.kind === 'color';
}

/** Parse #RGB, #ARGB, #RRGGBB, #AARRGGBB (Avalonia order: alpha first). */
export function parseHexColor(v: string): { r: number; g: number; b: number; a: number } | null {
  const m = /^#([0-9a-fA-F]+)$/.exec(v.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = 'F' + h;
  if (h.length === 4) h = h.split('').map((c) => c + c).join('');
  if (h.length === 6) h = 'FF' + h;
  if (h.length !== 8) return null;
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  return { a: n(0), r: n(2), g: n(4), b: n(6) };
}

export function formatHexColor(c: { r: number; g: number; b: number; a: number }): string {
  const x = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0').toUpperCase();
  return c.a >= 0.999 ? `#${x(c.r)}${x(c.g)}${x(c.b)}` : `#${x(c.a)}${x(c.r)}${x(c.g)}${x(c.b)}`;
}
