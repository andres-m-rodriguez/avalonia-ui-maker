/**
 * Code-behind (.axaml.cs) helpers: find the partial class, add event handler
 * stubs, locate methods and rename identifiers. A masking pass blanks out
 * comments and string literals so brace matching and identifier searches are
 * never fooled by them. Pure functions, no VS Code dependency.
 */
import { eolOf, indentUnit } from './edit';

/** Adds `using ns;` after the existing usings, or at the top of the file, unless it is already there. */
export function ensureUsing(text: string, ns: string): string {
  if (new RegExp(`^\\s*using\\s+${escapeRe(ns)}\\s*;`, 'm').test(text)) return text;
  const eol = eolOf(text);
  const re = /^using\s+[\w.]+\s*;[ \t]*$/gm;
  let last: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  const firstDecl = /^\s*(?:namespace|(?:public|internal|static|sealed|abstract|partial)\s+)*(?:class|struct|record|interface|enum)\b|^\s*namespace\b/m.exec(text);
  while ((m = re.exec(text))) {
    if (firstDecl && m.index > firstDecl.index) break;
    last = m;
  }
  if (last) {
    const at = last.index + last[0].length;
    return text.slice(0, at) + eol + `using ${ns};` + text.slice(at);
  }
  return `using ${ns};${eol}${eol}` + text;
}

/** Splits a fully qualified type name such as Avalonia.Input.PointerEventArgs into its namespace and short name. */
export function splitTypeName(fq: string): { ns: string; name: string } {
  const i = fq.lastIndexOf('.');
  return i < 0 ? { ns: '', name: fq } : { ns: fq.slice(0, i), name: fq.slice(i + 1) };
}

/**
 * Replace comments, string/char literals with spaces (newlines kept) so that
 * offsets are unchanged. Holes in interpolated strings stay visible.
 */
export function maskCSharp(src: string): string {
  const out = src.split('');
  const n = src.length;
  const blank = (a: number, b: number) => {
    for (let k = a; k < b && k < n; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  };
  let i = 0;
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (c === '/' && c2 === '/') {
      let j = i;
      while (j < n && src[j] !== '\n') j++;
      blank(i, j);
      i = j;
    } else if (c === '/' && c2 === '*') {
      const e = src.indexOf('*/', i + 2);
      const j = e < 0 ? n : e + 2;
      blank(i, j);
      i = j;
    } else if (c === '"' || ((c === '$' || c === '@') && (c2 === '"' || ((c2 === '$' || c2 === '@') && src[i + 2] === '"')))) {
      // string literal (regular, verbatim, interpolated or both)
      let j = i;
      let verbatim = false;
      let interp = false;
      while (src[j] !== '"') {
        if (src[j] === '@') verbatim = true;
        if (src[j] === '$') interp = true;
        j++;
      }
      // raw string literal: three or more quotes
      let q = 0;
      while (src[j + q] === '"') q++;
      if (q >= 3) {
        const close = '"'.repeat(q);
        const e = src.indexOf(close, j + q);
        const end = e < 0 ? n : e + q;
        blank(i, end);
        i = end;
        continue;
      }
      const start = i;
      j++; // after opening quote
      let segStart = start;
      for (;;) {
        if (j >= n) {
          blank(segStart, n);
          break;
        }
        const ch = src[j];
        if (!verbatim && ch === '\\') {
          j += 2;
          continue;
        }
        if (ch === '"') {
          if (verbatim && src[j + 1] === '"') {
            j += 2;
            continue;
          }
          blank(segStart, j + 1);
          j++;
          break;
        }
        if (interp && ch === '{') {
          if (src[j + 1] === '{') {
            j += 2;
            continue;
          }
          // keep the hole visible: blank what we have so far, skip to matching brace
          blank(segStart, j + 1);
          let depth = 1;
          let k = j + 1;
          while (k < n && depth > 0) {
            if (src[k] === '{') depth++;
            else if (src[k] === '}') depth--;
            k++;
          }
          segStart = k - 1; // the closing brace and following text is blanked next round
          j = k;
          continue;
        }
        if (ch === '\n' && !verbatim) {
          blank(segStart, j);
          break;
        }
        j++;
      }
      i = j;
    } else if (c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== "'" && src[j] !== '\n') {
        if (src[j] === '\\') j++;
        j++;
      }
      blank(i, Math.min(j + 1, n));
      i = Math.min(j + 1, n);
    } else i++;
  }
  return out.join('');
}

export interface ClassBody {
  classStart: number;
  open: number; // offset of '{'
  close: number; // offset of the matching '}'
}

export function findClassBody(src: string, className: string): ClassBody | null {
  const masked = maskCSharp(src);
  const re = new RegExp(`\\bclass\\s+${escapeRe(className)}\\b`);
  const m = re.exec(masked);
  if (!m) return null;
  const open = masked.indexOf('{', m.index);
  if (open < 0) return null;
  let depth = 0;
  for (let k = open; k < masked.length; k++) {
    if (masked[k] === '{') depth++;
    else if (masked[k] === '}') {
      depth--;
      if (depth === 0) return { classStart: m.index, open, close: k };
    }
  }
  return null;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Short class name from an x:Class value like "My.App.MainWindow". */
export function shortClassName(xClass: string): string {
  const parts = xClass.split('.');
  return parts[parts.length - 1];
}

export function findMethod(src: string, name: string): { offset: number; line: number } | null {
  const masked = maskCSharp(src);
  const re = new RegExp(`\\b${escapeRe(name)}\\s*\\(`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    // declaration heuristic: preceded by a type token, not by '.', 'new', '=' or '+='
    const before = masked.slice(Math.max(0, m.index - 60), m.index);
    if (/[.=]\s*$/.test(before) || /\bnew\s+$/.test(before) || /(\+=|-=)\s*$/.test(before)) continue;
    if (/(\bvoid|\bTask|\bbool|\bint|\bstring|\w>|\w\?)\s+$/.test(before)) {
      const line = masked.slice(0, m.index).split('\n').length - 1;
      return { offset: m.index, line };
    }
  }
  return null;
}

export interface StubResult {
  text: string;
  line: number; // zero-based line of the new method declaration
  added: boolean;
}

export function addHandlerStub(
  src: string,
  className: string,
  handler: string,
  argsType: string,
  nullable: boolean
): StubResult | null {
  const existing = findMethod(src, handler);
  if (existing) return { text: src, line: existing.line, added: false };
  const body = findClassBody(src, className);
  if (!body) return null;
  const eol = eolOf(src);
  const unit = indentUnit(src);
  // indentation of members: line of class declaration indent + unit
  const ls = src.lastIndexOf('\n', body.classStart - 1) + 1;
  const classIndent = /^[ \t]*/.exec(src.slice(ls))![0];
  const ind = classIndent + unit;
  const senderType = nullable ? 'object?' : 'object';
  const stub = [
    `${ind}private void ${handler}(${senderType} sender, ${argsType} e)`,
    `${ind}{`,
    `${ind}${unit}`,
    `${ind}}`,
  ].join(eol);
  // insert before the closing brace of the class
  let insertAt = body.close;
  const lineStart = src.lastIndexOf('\n', insertAt - 1) + 1;
  const onlyWs = /^[ \t]*$/.test(src.slice(lineStart, insertAt));
  let text: string;
  let line: number;
  if (onlyWs) {
    insertAt = lineStart;
    const prefix = src.slice(0, insertAt);
    const needBlank = !prefix.trimEnd().endsWith('{');
    const lead = needBlank ? eol : '';
    text = prefix + lead + stub + eol + src.slice(insertAt);
    line = prefix.split('\n').length - 1 + (needBlank ? 1 : 0);
  } else {
    text = src.slice(0, insertAt) + eol + eol + stub + eol + src.slice(insertAt);
    line = src.slice(0, insertAt).split('\n').length + 1;
  }
  return { text, line, added: true };
}

/** Rename an identifier everywhere except in comments and strings. */
export function renameIdentifier(src: string, from: string, to: string): string {
  if (from === to) return src;
  const masked = maskCSharp(src);
  const re = new RegExp(`(?<![\\w.@])${escapeRe(from)}\\b`, 'g');
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    out += src.slice(last, m.index) + to;
    last = m.index + from.length;
  }
  return out + src.slice(last);
}

export function isNullableEnabled(csprojText: string | undefined): boolean {
  if (!csprojText) return true;
  return /<Nullable>\s*enable\s*<\/Nullable>/i.test(csprojText);
}

/** Replace the "Name" of a method handler in code-behind when an event handler attribute is renamed. */
export function methodNames(src: string): string[] {
  const masked = maskCSharp(src);
  const out: string[] = [];
  const re = /\b(?:void|Task|bool|int|string)\s+([A-Za-z_]\w*)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) out.push(m[1]);
  return out;
}

export function uniqueMethodName(src: string, base: string): string {
  const names = new Set(methodNames(src));
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(base + n)) n++;
  return base + n;
}

/**
 * Public string properties of a class, for the binding picker.
 * Handles `{ get; set; }`, expression bodied properties and CommunityToolkit
 * `[ObservableProperty] private string _name;` fields (exposed as `Name`).
 * Static, non public and non string members are ignored. Partial classes are
 * merged by the caller, one source file at a time.
 */
export function stringProperties(src: string, className: string): string[] {
  const masked = maskCSharp(src);
  const re = new RegExp(`\\bclass\\s+${escapeRe(className)}\\b`, 'g');
  const names: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    const open = masked.indexOf('{', m.index);
    if (open < 0) continue;
    let depth = 0;
    let close = -1;
    for (let k = open; k < masked.length; k++) {
      if (masked[k] === '{') depth++;
      else if (masked[k] === '}' && --depth === 0) {
        close = k;
        break;
      }
    }
    if (close < 0) continue;
    // only look at members declared directly in the class, not inside method bodies or nested types
    const body = masked.slice(open + 1, close);
    let top = '';
    let d = 0;
    for (const ch of body) {
      if (ch === '{') {
        d++;
        top += d === 1 ? '{' : ' ';
      } else if (ch === '}') {
        if (d === 1) top += '}';
        else top += ' ';
        d--;
      } else top += d > 0 ? (ch === '\n' ? '\n' : ' ') : ch;
    }
    // property accessors keep their braces at depth 1, so match on `top` where accessor text is blanked;
    // use the original body for the accessor check
    const prop = /\bpublic\s+((?:(?:virtual|override|new|required|partial|sealed|abstract|static)\s+)*)string\??\s+([A-Za-z_]\w*)\s*(\{|=>)/g;
    let p: RegExpExecArray | null;
    while ((p = prop.exec(top))) {
      if (/\bstatic\b/.test(p[1])) continue;
      if (p[3] === '{') {
        const at = body.indexOf('{', p.index + p[0].length - 1);
        let dd = 0;
        let end = at;
        for (; end < body.length; end++) {
          if (body[end] === '{') dd++;
          else if (body[end] === '}' && --dd === 0) break;
        }
        const accessors = body.slice(at, end + 1);
        if (!/\bget\b/.test(accessors) || /\b(private|protected|internal)\s+get\b/.test(accessors)) continue;
      }
      names.push(p[2]);
    }
    const obs = /\[\s*ObservableProperty[^\]]*\](?:\s*\[[^\]]*\])*\s*(?:(?:private|protected|internal)\s+)?string\??\s+(_?[A-Za-z]\w*)\s*[;=]/g;
    while ((p = obs.exec(top))) {
      const raw = p[1].replace(/^_+/, '');
      if (raw) names.push(raw[0].toUpperCase() + raw.slice(1));
    }
  }
  return names;
}

// ---------------------------------------------------------------------------- member analysis for binding

export type TypeKind = 'string' | 'number' | 'bool' | 'collection' | 'other';

/** The value names of a C# enum declared in the text (comments, attributes and = values dropped), or undefined. */
export function enumValues(text: string, name: string): string[] | undefined {
  const m = new RegExp('\\benum\\s+' + name + '\\b[^{]*\\{([^}]*)\\}').exec(maskCSharp(text));
  if (!m) return undefined;
  return m[1].split(',').map((p) => p.replace(/\[[^\]]*\]/g, '').replace(/=.*$/s, '').trim()).filter((p) => /^[A-Za-z_]\w*$/.test(p));
}

export interface MemberInfo {
  name: string;
  /** Type as written, without spaces, e.g. "ObservableCollection<Person>". */
  type: string;
  kind: TypeKind;
  /** For collections: the item type, e.g. "Person". */
  itemType?: string;
  /** True when the type is nullable, e.g. "string?". */
  nullable: boolean;
  /** True when there is a public setter (not init, not get only, not a positional record parameter). */
  canWrite: boolean;
}

const NUMBER_TYPES = new Set(['int', 'long', 'short', 'byte', 'sbyte', 'uint', 'ulong', 'ushort', 'double', 'float', 'decimal', 'Int32', 'Int64', 'Int16', 'Byte', 'Double', 'Single', 'Decimal']);
const COLLECTION_NAMES = /^(?:[\w.]+\.)?(ObservableCollection|List|IList|IEnumerable|ICollection|IReadOnlyList|IReadOnlyCollection|BindingList|AvaloniaList|ReadOnlyObservableCollection|Collection|ReadOnlyCollection|HashSet|ISet)<(.+)>$/;

/** Splits "A,B<C,D>" at top level commas only. */
function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '<' || ch === '(' || ch === '[') depth++;
    else if (ch === '>' || ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function classifyType(typeText: string): { kind: TypeKind; itemType?: string } {
  const t = typeText.replace(/\s+/g, '').replace(/\?$/, '');
  if (t === 'string' || t === 'String' || t === 'System.String') return { kind: 'string' };
  if (t === 'bool' || t === 'Boolean' || t === 'System.Boolean') return { kind: 'bool' };
  if (NUMBER_TYPES.has(t.replace(/^System\./, ''))) return { kind: 'number' };
  const m = COLLECTION_NAMES.exec(t);
  if (m && splitTopLevel(m[2]).length === 1) return { kind: 'collection', itemType: m[2].replace(/\?$/, '') };
  const arr = /^(.+)\[\]$/.exec(t);
  if (arr) return { kind: 'collection', itemType: arr[1].replace(/\?$/, '') };
  return { kind: 'other' };
}

/** Short type name for lookups: "My.App.Person" -> "Person", "Person?" -> "Person". */
export function shortTypeName(t: string): string {
  return t.replace(/\?$/, '').replace(/<[\s\S]*$/, '').split('.').pop() as string;
}

/** First namespace declared in a C# file (block or file scoped), or ''. */
export function namespaceOf(src: string): string {
  const m = /\bnamespace\s+([A-Za-z_][\w.]*)/.exec(maskCSharp(src));
  return m ? m[1] : '';
}

const TYPE_RE = '[A-Za-z_][\\w.]*(?:\\s*<[^;{}=()]*>)?(?:\\s*\\[\\s*,*\\s*\\])*\\s*\\??';

/**
 * All public readable properties of a class or record, with their types. Handles auto properties,
 * expression bodied properties, positional record parameters and CommunityToolkit [ObservableProperty]
 * fields. Members inside method bodies, nested types, comments and string literals are ignored.
 */
export function publicProperties(src: string, name: string): MemberInfo[] {
  const masked = maskCSharp(src);
  const decl = new RegExp(`\\b(class|record|struct)\\s+(?:class\\s+|struct\\s+)?${escapeRe(name)}\\b`, 'g');
  const out: MemberInfo[] = [];
  const seen = new Set<string>();
  const add = (n: string, type: string, canWrite: boolean) => {
    if (seen.has(n)) return;
    seen.add(n);
    const t = type.replace(/\s+/g, '');
    const c = classifyType(t);
    out.push({ name: n, type: t, kind: c.kind, ...(c.itemType ? { itemType: c.itemType } : {}), nullable: t.endsWith('?'), canWrite });
  };
  let m: RegExpExecArray | null;
  while ((m = decl.exec(masked))) {
    let pos = m.index + m[0].length;
    // generic parameters of the declaring type
    if (masked[pos] === '<') {
      let d = 0;
      for (; pos < masked.length; pos++) {
        if (masked[pos] === '<') d++;
        else if (masked[pos] === '>' && --d === 0) {
          pos++;
          break;
        }
      }
    }
    // the parameters of a record are its properties; those of a class or struct with a primary constructor are not
    const isRecord = m[1] === 'record';
    const after = masked.slice(pos);
    const ws = /^\s*/.exec(after)![0].length;
    if (masked[pos + ws] === '(') {
      let d = 0;
      let k = pos + ws;
      const start = k + 1;
      for (; k < masked.length; k++) {
        if (masked[k] === '(') d++;
        else if (masked[k] === ')' && --d === 0) break;
      }
      for (const part of splitTopLevel(masked.slice(start, k))) {
        const pm = new RegExp(`^\\s*(?:\\[[^\\]]*\\]\\s*)*(${TYPE_RE})\\s+([A-Za-z_]\\w*)\\s*(?:=.*)?$`, 's').exec(part);
        if (pm && isRecord) add(pm[2], pm[1], false); // positional record parameters are init only
      }
      pos = k + 1;
    }
    const open = masked.indexOf('{', pos);
    const semi = masked.indexOf(';', pos);
    if (open < 0 || (semi >= 0 && semi < open)) continue;
    let depth = 0;
    let close = -1;
    for (let k = open; k < masked.length; k++) {
      if (masked[k] === '{') depth++;
      else if (masked[k] === '}' && --depth === 0) {
        close = k;
        break;
      }
    }
    if (close < 0) continue;
    const body = masked.slice(open + 1, close);
    let top = '';
    let d = 0;
    for (const ch of body) {
      if (ch === '{') {
        d++;
        top += d === 1 ? '{' : ' ';
      } else if (ch === '}') {
        top += d === 1 ? '}' : ' ';
        d--;
      } else top += d > 0 ? (ch === '\n' ? '\n' : ' ') : ch;
    }
    const prop = new RegExp(`\\bpublic\\s+((?:(?:virtual|override|new|required|partial|sealed|abstract|static)\\s+)*)(${TYPE_RE})\\s+([A-Za-z_]\\w*)\\s*(\\{|=>)`, 'g');
    let p: RegExpExecArray | null;
    while ((p = prop.exec(top))) {
      if (/\bstatic\b/.test(p[1])) continue;
      let writable = false;
      if (p[4] === '{') {
        const at = body.indexOf('{', p.index + p[0].length - 1);
        let dd = 0;
        let end = at;
        for (; end < body.length; end++) {
          if (body[end] === '{') dd++;
          else if (body[end] === '}' && --dd === 0) break;
        }
        const accessors = body.slice(at, end + 1);
        if (!/\bget\b/.test(accessors) || /\b(private|protected|internal)\s+get\b/.test(accessors)) continue;
        writable = /\bset\b/.test(accessors) && !/\b(private|protected|internal)\s+set\b/.test(accessors);
      }
      add(p[3], p[2], writable);
    }
    const obs = new RegExp(`\\[\\s*ObservableProperty[^\\]]*\\](?:\\s*\\[[^\\]]*\\])*\\s*(?:(?:private|protected|internal)\\s+)?(${TYPE_RE})\\s+(_?[A-Za-z]\\w*)\\s*[;=]`, 'g');
    while ((p = obs.exec(top))) {
      const raw = p[2].replace(/^_+/, '');
      if (raw) add(raw[0].toUpperCase() + raw.slice(1), p[1], true);
    }
  }
  return out;
}

export interface MethodInfo {
  name: string;
  /** The one parameter's type, e.g. "TodoTask", or undefined for a method with none. */
  paramType?: string;
  paramName?: string;
}

/**
 * Public instance methods of a class that a Command can be bound to: Avalonia turns a method with no parameter or
 * one parameter into a command, the parameter coming from CommandParameter. Event handlers (sender, e) and methods
 * with more parameters are left out, as are static methods and constructors.
 */
export function publicMethods(src: string, className: string): MethodInfo[] {
  const body = findClassBody(src, className);
  if (!body) return [];
  const masked = maskCSharp(src);
  // only the class's own top-level members, not code inside method bodies or nested types
  let top = '';
  let d = 0;
  for (const ch of masked.slice(body.open + 1, body.close)) {
    if (ch === '{') { d++; top += d === 1 ? '{' : ' '; }
    else if (ch === '}') { top += d === 1 ? '}' : ' '; d--; }
    else top += d > 0 ? (ch === '\n' ? '\n' : ' ') : ch;
  }
  const out: MethodInfo[] = [];
  const re = new RegExp(`\\bpublic\\s+((?:(?:virtual|override|new|async|sealed|abstract|static|partial)\\s+)*)(${TYPE_RE})\\s+([A-Za-z_]\\w*)\\s*\\(([^)]*)\\)`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(top))) {
    if (/\bstatic\b/.test(m[1]) || m[3] === className) continue;
    const params = splitTopLevel(m[4]).map((p) => p.trim()).filter(Boolean);
    if (params.length > 1) continue;
    if (params.length === 0) { if (!out.some((x) => x.name === m![3])) out.push({ name: m[3] }); continue; }
    const pm = new RegExp(`^(?:\\[[^\\]]*\\]\\s*)*(${TYPE_RE})\\s+([A-Za-z_]\\w*)(?:\\s*=.*)?$`, 's').exec(params[0]);
    if (!pm) continue;
    const type = pm[1].replace(/\s+/g, '');
    if (/EventArgs\??$/.test(type) || /^object\??$/.test(type)) continue;
    if (!out.some((x) => x.name === m![3])) out.push({ name: m[3], paramType: type, paramName: pm[2] });
  }
  return out;
}

/**
 * Source of a RelayCommand class: an ICommand that runs an Action, with an optional CanExecute check.
 * Written once next to the code-behind file; uses only the BCL (System.Windows.Input), no toolkit package.
 */
export function relayCommandSource(ns: string, nullable: boolean, eol = '\n', unit = '    '): string {
  const q = nullable ? '?' : '';
  const lines = [
    'using System;',
    'using System.Windows.Input;',
    '',
    ...(ns ? [`namespace ${ns};`, ''] : []),
    'public sealed class RelayCommand : ICommand',
    '{',
    `${unit}private readonly Action _execute;`,
    `${unit}private readonly Func<bool>${q} _canExecute;`,
    '',
    `${unit}public RelayCommand(Action execute, Func<bool>${q} canExecute = null)`,
    `${unit}{`,
    `${unit}${unit}_execute = execute ?? throw new ArgumentNullException(nameof(execute));`,
    `${unit}${unit}_canExecute = canExecute;`,
    `${unit}}`,
    '',
    `${unit}public event EventHandler${q} CanExecuteChanged;`,
    '',
    `${unit}public bool CanExecute(object${q} parameter) => _canExecute?.Invoke() ?? true;`,
    '',
    `${unit}public void Execute(object${q} parameter) => _execute();`,
    '',
    `${unit}/// <summary>Call when the state behind CanExecute changes, so bound controls re-check it.</summary>`,
    `${unit}public void RaiseCanExecuteChanged() => CanExecuteChanged?.Invoke(this, EventArgs.Empty);`,
    '}',
    '',
  ];
  return lines.join(eol);
}

/**
 * Adds `public ICommand {base}Command { get; } = new RelayCommand({base});` and an empty `private void {base}()`
 * to the class. Returns null when a member with either name already exists (the caller reports it).
 */
export function addCommandMember(src: string, className: string, base: string, nullable: boolean): string | null {
  const body = findClassBody(src, className);
  if (!body) return null;
  const prop = base + 'Command';
  const field = '_' + base[0].toLowerCase() + base.slice(1) + 'Command';
  const masked = maskCSharp(src);
  const classText = masked.slice(body.open + 1, body.close);
  if (new RegExp('[\\w>\\]?]\\s+' + prop + '\\s*(\\{|=>|;|=|\\()').test(classText)) return null;
  if (new RegExp('[\\w>\\]?]\\s+' + base + '\\s*(\\(|\\{)').test(classText)) return null;
  if (new RegExp('\\b' + field + '\\b').test(classText)) return null;
  const eol = eolOf(src);
  const unit = indentUnit(src);
  const ls = src.lastIndexOf('\n', body.classStart - 1) + 1;
  const ind = /^[ \t]*/.exec(src.slice(ls))![0] + unit;
  const decl = [
    `${ind}private RelayCommand${nullable ? '?' : ''} ${field};`,
    `${ind}public ICommand ${prop} => ${field} ??= new RelayCommand(() => ${base}());`,
    '',
    `${ind}private void ${base}()`,
    `${ind}{`,
    `${ind}${unit}`,
    `${ind}}`,
  ].join(eol);
  const closeLine = src.lastIndexOf('\n', body.close - 1) + 1;
  const before = src.slice(0, closeLine);
  const lead = /(\n[ \t]*\n|\{[ \t]*\r?\n)$/.test(before) || before.length === 0 ? '' : eol;
  let text = before + lead + decl + eol + src.slice(closeLine);
  return ensureUsing(text, 'System.Windows.Input');
}

// ---------------------------------------------------------------- members: rename, remove, unused

const reEsc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where a member is declared in its class: the whole-line range to delete, and its backing field when it has one. */
export interface MemberSpan {
  start: number;
  end: number;
  field?: { name: string; start: number; end: number };
}

/** Span of a simple public member (auto property, expression property or INPC property) declared directly in the class. */
export function memberSpan(src: string, className: string, name: string): MemberSpan | null {
  const body = findClassBody(src, className);
  if (!body) return null;
  const masked = maskCSharp(src);
  const base = body.open + 1;
  const classText = masked.slice(base, body.close);
  const m = new RegExp('\\bpublic\\s+[^;{}()=]+?\\s+' + reEsc(name) + '\\s*(\\{|=>|=|;)').exec(classText);
  if (!m) return null;
  const at = base + m.index;
  const opener = base + m.index + m[0].length - 1;
  let stop: number;
  if (m[1] === '{') {
    let depth = 0;
    stop = -1;
    for (let i = opener; i < masked.length; i++) {
      if (masked[i] === '{') depth++;
      else if (masked[i] === '}' && --depth === 0) { stop = i + 1; break; }
    }
  } else {
    stop = masked.indexOf(';', opener) + 1;
  }
  if (stop <= 0) return null;
  const span: MemberSpan = { start: lineStartOf(src, at), end: lineEndOf(src, stop) };
  // the backing field the designer generates: `get => _field;` or `return _field;`
  const fm = /(?:=>|return)\s*(_\w+)\s*;/.exec(masked.slice(at, stop));
  if (fm) {
    const field = fm[1];
    const decl = new RegExp('\\bprivate\\s+[^;{}]*\\b' + reEsc(field) + '\\b[^;{}]*;').exec(classText);
    if (decl) {
      const dAt = base + decl.index;
      span.field = { name: field, start: lineStartOf(src, dAt), end: lineEndOf(src, dAt + decl[0].length) };
    }
  }
  return span;
}

function lineStartOf(src: string, i: number): number {
  return src.lastIndexOf('\n', i - 1) + 1;
}

function lineEndOf(src: string, i: number): number {
  const nl = src.indexOf('\n', i);
  return nl < 0 ? src.length : nl + 1;
}

/** Every `{Binding ...}` and `{CompiledBinding ...}` expression in a view. */
export function bindingExpressions(axaml: string): string[] {
  return axaml.match(/\{(?:Compiled|Reflection)?Binding\b[^}]*\}/g) ?? [];
}

/** Removes a member and its backing field from the class. Returns null when the member is not declared there. */
export function removeMemberFromCode(src: string, className: string, name: string): string | null {
  const span = memberSpan(src, className, name);
  if (!span) return null;
  const cuts = [{ start: span.start, end: span.end }];
  if (span.field) cuts.push({ start: span.field.start, end: span.field.end });
  cuts.sort((a, b) => b.start - a.start);
  let text = src;
  for (const c of cuts) text = text.slice(0, c.start) + text.slice(c.end);
  return text;
}

/**
 * A member nothing in this view uses: not referenced in the code-behind (outside its own declaration) and not in
 * any binding expression of the view's AXAML. Errs on the side of "used": a name that appears in a binding counts.
 */
export function unusedMembers(src: string, className: string, axaml: string, names: string[]): string[] {
  const bindings = bindingExpressions(axaml).join('\n');
  return names.filter((name) => {
    const without = removeMemberFromCode(src, className, name);
    if (without === null) return false;
    const code = maskCSharp(without);
    return !new RegExp('\\b' + reEsc(name) + '\\b').test(code) && !new RegExp('\\b' + reEsc(name) + '\\b').test(bindings);
  });
}

/**
 * Renames a member in the class and its backing field, and every unqualified use or `this.` use in the file.
 * `x.Name` on another object is left alone. Returns null when the member is missing or the new name is taken.
 */
export function renameMemberInCode(src: string, className: string, from: string, to: string): string | null {
  const span = memberSpan(src, className, from);
  if (!span || memberSpan(src, className, to)) return null;
  const masked = maskCSharp(src);
  const hits: { start: number; end: number; text: string }[] = [];
  const re = new RegExp('(?<![.\\w])((?:this\\.)?)' + reEsc(from) + '\\b', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) hits.push({ start: m.index, end: m.index + m[0].length, text: m[1] + to });
  let text = src;
  for (const h of hits.sort((a, b) => b.start - a.start)) text = text.slice(0, h.start) + h.text + text.slice(h.end);
  if (span.field) {
    const newField = '_' + to[0].toLowerCase() + to.slice(1);
    if (new RegExp('\\b' + reEsc(newField) + '\\b').test(maskCSharp(text))) return null;
    text = renameIdentifier(text, span.field.name, newField);
  }
  return text;
}

/**
 * Character ranges of the outermost <DataTemplate> elements. Bindings inside them resolve against the item type,
 * not the view, so a view member rename must leave them alone.
 */
export function dataTemplateRanges(axaml: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const stack: number[] = [];
  const re = /<(\/?)DataTemplate\b[^>]*?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(axaml))) {
    if (m[1] === '/') {
      const start = stack.pop();
      if (start !== undefined && stack.length === 0) ranges.push([start, m.index + m[0].length]);
    } else if (m[2] !== '/') {
      stack.push(m.index);
    }
  }
  return ranges;
}

/** Rewrites the paths of view-level `{Binding}` expressions that name a renamed member. Item template bindings are kept. */
export function renameInBindings(axaml: string, from: string, to: string): string {
  const re = new RegExp('(?<![\\w.])' + reEsc(from) + '\\b', 'g');
  const ranges = dataTemplateRanges(axaml);
  return axaml.replace(/\{(?:Compiled|Reflection)?Binding\b[^}]*\}/g, (b: string, ...rest: unknown[]) => {
    const offset = rest[rest.length - 2] as number;
    if (ranges.some(([s, e]) => offset >= s && offset < e)) return b;
    return b.replace(re, to);
  });
}

// ---------------------------------------------------------------- Avalonia properties: styled and attached

/** The C# literal for a starting value, or undefined when the text does not fit the type. */
function initialLiteral(type: string, value: string): string | undefined {
  const t = type.replace(/\?$/, '');
  if (t === 'string') return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  if (t === 'bool') return /^true$/i.test(value) ? 'true' : /^false$/i.test(value) ? 'false' : undefined;
  if (/^(int|long|short)$/.test(t)) return /^-?\d+$/.test(value) ? value : undefined;
  if (/^(double|float|decimal)$/.test(t)) return /^-?\d+(\.\d+)?$/.test(value) ? value + (t === 'float' ? 'f' : t === 'decimal' ? 'm' : '') : undefined;
  return undefined;
}

/**
 * Adds a styled property (`StyledProperty<T>` registered with AvaloniaProperty.Register, plus a CLR wrapper) or an
 * attached property (`AttachedProperty<T>` with static Get/Set accessors on Control). Returns null when a member of
 * the same name exists. The class must derive from AvaloniaObject for a styled property (Window, UserControl,
 * Control and every other Avalonia control do).
 */
export function addAvaloniaPropertyMember(
  src: string,
  className: string,
  name: string,
  valueType: string,
  kind: 'styled' | 'attached',
  nullable: boolean,
  twoWay = false,
  initial?: string
): string | null {
  const body = findClassBody(src, className);
  if (!body) return null;
  const field = name + 'Property';
  const masked = maskCSharp(src);
  const classText = masked.slice(body.open + 1, body.close);
  const names = kind === 'attached' ? [name, field, 'Get' + name, 'Set' + name] : [name, field];
  for (const n of names) {
    if (new RegExp('[\\w>\\]?]\\s+' + n + '\\s*(\\{|=>|;|=|\\()').test(classText)) return null;
  }
  const t = nullable ? valueType : valueType.replace(/\?$/, '');
  const eol = eolOf(src);
  const unit = indentUnit(src);
  const ls = src.lastIndexOf('\n', body.classStart - 1) + 1;
  const ind = /^[ \t]*/.exec(src.slice(ls))![0] + unit;
  // a property the user edits (a search box's text) sends its value back to whatever it is bound to
  const start = initial === undefined ? undefined : initialLiteral(t, initial);
  const defaultArg = (start !== undefined ? ', defaultValue: ' + start : t === 'string' || t === 'string?' ? ', defaultValue: ""' : '') + (twoWay && kind === 'styled' ? ', defaultBindingMode: BindingMode.TwoWay' : '');
  const lines: string[] = [];
  if (kind === 'styled') {
    lines.push(
      `${ind}public static readonly StyledProperty<${t}> ${field} =`,
      `${ind}${unit}AvaloniaProperty.Register<${className}, ${t}>(nameof(${name})${defaultArg});`,
      '',
      `${ind}public ${t} ${name}`,
      `${ind}{`,
      `${ind}${unit}get => GetValue(${field});`,
      `${ind}${unit}set => SetValue(${field}, value);`,
      `${ind}}`
    );
  } else {
    lines.push(
      `${ind}public static readonly AttachedProperty<${t}> ${field} =`,
      // an attached property has no CLR property of its own, so the registered name is a string
      `${ind}${unit}AvaloniaProperty.RegisterAttached<${className}, Control, ${t}>("${name}"${defaultArg});`,
      '',
      `${ind}public static ${t} Get${name}(Control element) => element.GetValue(${field});`,
      '',
      `${ind}public static void Set${name}(Control element, ${t} value) => element.SetValue(${field}, value);`
    );
  }
  const closeLine = src.lastIndexOf('\n', body.close - 1) + 1;
  const before = src.slice(0, closeLine);
  const lead = /(\n[ \t]*\n|\{[ \t]*\r?\n)$/.test(before) || before.length === 0 ? '' : eol;
  let text = before + lead + lines.join(eol) + eol + src.slice(closeLine);
  text = ensureUsing(text, 'Avalonia');
  if (kind === 'attached') text = ensureUsing(text, 'Avalonia.Controls');
  if (twoWay && kind === 'styled') text = ensureUsing(text, 'Avalonia.Data');
  return text;
}
