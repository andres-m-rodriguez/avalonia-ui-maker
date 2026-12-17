/**
 * Pure text-edit primitives over a parsed AXAML document. Every function
 * returns a list of TextEdits relative to the ORIGINAL text; apply them with
 * applyEdits(). Nothing here touches VS Code, so it is fully unit-testable.
 */
import { AxamlAttr, AxamlNode, directText, encodeAttr, encodeText } from './parser';

export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

export function applyEdits(text: string, edits: TextEdit[]): string {
  const sorted = edits
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.start - a.e.start || b.e.end - a.e.end || b.i - a.i);
  let out = text;
  let lastStart = Infinity;
  for (const { e } of sorted) {
    if (e.end > lastStart) throw new Error('Overlapping edits');
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
    lastStart = e.start;
  }
  return out;
}

// ----------------------------------------------------------------- layout helpers

export function lineStart(text: string, offset: number): number {
  const nl = text.lastIndexOf('\n', offset - 1);
  return nl < 0 ? 0 : nl + 1;
}

export function lineEnd(text: string, offset: number): number {
  const nl = text.indexOf('\n', offset);
  return nl < 0 ? text.length : nl;
}

/** Leading whitespace of the line containing offset. */
export function indentOf(text: string, offset: number): string {
  const ls = lineStart(text, offset);
  const m = /^[ \t]*/.exec(text.slice(ls, lineEnd(text, offset)));
  return m ? m[0] : '';
}

export function eolOf(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

export function indentUnit(text: string): string {
  const lines = text.split(/\r?\n/);
  let tabs = 0;
  let minSpaces = Infinity;
  for (const l of lines) {
    if (/^\t/.test(l)) tabs++;
    const m = /^( +)\S/.exec(l);
    if (m && m[1].length < minSpaces) minSpaces = m[1].length;
  }
  if (tabs > 0 && minSpaces === Infinity) return '\t';
  if (minSpaces === Infinity || minSpaces < 2) return '    ';
  return ' '.repeat(Math.min(minSpaces, 8));
}

/** True if only whitespace precedes the node on its first line and follows it on its last line. */
export function isAloneOnLines(text: string, node: AxamlNode): boolean {
  const before = text.slice(lineStart(text, node.start), node.start);
  const after = text.slice(node.end, lineEnd(text, node.end));
  return /^\s*$/.test(before) && /^\s*$/.test(after);
}

export function reindent(snippet: string, fromIndent: string, toIndent: string, eol = '\n'): string {
  const lines = snippet.split(/\r?\n/);
  return lines
    .map((l, i) => {
      if (i === 0) return l;
      if (l.startsWith(fromIndent)) return toIndent + l.slice(fromIndent.length);
      return l.trim() === '' ? l : toIndent + l.trimStart();
    })
    .join(eol);
}

// ----------------------------------------------------------------- attributes

function quoteValue(value: string, quote: string): string {
  const v = encodeAttr(value);
  return quote === "'" ? v.replace(/&quot;/g, '"').replace(/'/g, '&apos;') : v;
}

export function setAttr(text: string, node: AxamlNode, name: string, value: string): TextEdit[] {
  const existing = node.attrs.find((a) => a.name === name);
  if (existing) {
    return [{ start: existing.valueStart, end: existing.valueEnd, text: quoteValue(value, existing.quote) }];
  }
  const eol = eolOf(text);
  const attrText = `${name}="${encodeAttr(value)}"`;
  if (node.attrs.length === 0) {
    return [{ start: node.nameEnd, end: node.nameEnd, text: ' ' + attrText }];
  }
  const last = node.attrs[node.attrs.length - 1];
  const first = node.attrs[0];
  const multiLine = text.slice(first.start, last.start).includes('\n');
  if (multiLine) {
    return [{ start: last.end, end: last.end, text: eol + indentOf(text, last.start) + attrText }];
  }
  return [{ start: last.end, end: last.end, text: ' ' + attrText }];
}

export function removeAttr(text: string, node: AxamlNode, name: string): TextEdit[] {
  const a = node.attrs.find((x) => x.name === name);
  if (!a) return [];
  let s = a.start;
  while (s > node.nameEnd && /\s/.test(text[s - 1])) s--;
  return [{ start: s, end: a.end, text: '' }];
}

/** Apply many attribute changes to one node. A null value removes the attribute. */
export function setAttrs(text: string, node: AxamlNode, changes: Record<string, string | null>): TextEdit[] {
  const edits: TextEdit[] = [];
  const inserts: string[] = [];
  for (const [name, value] of Object.entries(changes)) {
    const existing = node.attrs.find((a) => a.name === name);
    if (value === null) {
      edits.push(...removeAttr(text, node, name));
    } else if (existing) {
      edits.push(...setAttr(text, node, name, value));
    } else {
      inserts.push(name + '\u0000' + value);
    }
  }
  if (inserts.length) {
    // Insert all new attributes together at one position so edits never collide.
    const eol = eolOf(text);
    const last = node.attrs[node.attrs.length - 1];
    const first = node.attrs[0];
    const multiLine = !!last && text.slice(first.start, last.start).includes('\n');
    const pos = last ? last.end : node.nameEnd;
    const sep = multiLine ? eol + indentOf(text, last.start) : ' ';
    const body = inserts
      .map((p) => {
        const [n, v] = p.split('\u0000');
        return `${sep}${n}="${encodeAttr(v)}"`;
      })
      .join('');
    edits.push({ start: pos, end: pos, text: body });
  }
  return edits;
}

// ----------------------------------------------------------------- structure

export function removeNode(text: string, node: AxamlNode): TextEdit[] {
  if (isAloneOnLines(text, node)) {
    const s = lineStart(text, node.start);
    let e = lineEnd(text, node.end);
    if (e < text.length) e += 1; // swallow the newline
    return [{ start: s, end: e, text: '' }];
  }
  return [{ start: node.start, end: node.end, text: '' }];
}

function childIndentFor(text: string, parent: AxamlNode): string {
  const pIndent = indentOf(text, parent.start);
  for (const c of parent.children) {
    if (isAloneOnLines(text, c)) return indentOf(text, c.start);
  }
  return pIndent + indentUnit(text);
}

/**
 * Insert `snippet` (one or more lines, first line unindented, later lines
 * already relative to column 0 of the snippet) as a child of `parent`, before
 * parent.children[index] (or at the end if index is out of range / omitted).
 */
export function insertChild(text: string, parent: AxamlNode, snippet: string, index?: number): TextEdit[] {
  const eol = eolOf(text);
  const childIndent = childIndentFor(text, parent);
  const parentIndent = indentOf(text, parent.start);
  const body = reindent(snippet, '', childIndent, eol);
  const at = index === undefined || index < 0 || index >= parent.children.length ? -1 : index;

  if (parent.selfClosing) {
    // <A x="1" />  ->  <A x="1">\n  child\n</A>
    const slash = parent.end - 2;
    let q = slash;
    while (q > parent.nameEnd && /\s/.test(text[q - 1])) q--;
    return [
      {
        start: q,
        end: parent.end,
        text: `>${eol}${childIndent}${body}${eol}${parentIndent}</${parent.name}>`,
      },
    ];
  }

  if (at >= 0) {
    const sib = parent.children[at];
    if (isAloneOnLines(text, sib)) {
      const ls = lineStart(text, sib.start);
      return [{ start: ls, end: ls, text: `${indentOf(text, sib.start)}${reindent(snippet, '', indentOf(text, sib.start), eol)}${eol}` }];
    }
    return [{ start: sib.start, end: sib.start, text: `${snippet}${eol}${indentOf(text, sib.start)}` }];
  }

  if (parent.children.length > 0) {
    const lastChild = parent.children[parent.children.length - 1];
    if (isAloneOnLines(text, lastChild)) {
      const ci = indentOf(text, lastChild.start);
      return [{ start: lastChild.end, end: lastChild.end, text: `${eol}${ci}${reindent(snippet, '', ci, eol)}` }];
    }
    return [{ start: lastChild.end, end: lastChild.end, text: `${eol}${childIndent}${body}` }];
  }

  // no element children: replace the whitespace between the tags
  const between = text.slice(parent.openEnd, parent.closeStart);
  if (/^\s*$/.test(between)) {
    return [
      { start: parent.openEnd, end: parent.closeStart, text: `${eol}${childIndent}${body}${eol}${parentIndent}` },
    ];
  }
  return [{ start: parent.closeStart, end: parent.closeStart, text: `${eol}${childIndent}${body}${eol}${parentIndent}` }];
}

/** The source of a node, re-indented to column 0 so it can be inserted elsewhere. */
export function nodeSnippet(text: string, node: AxamlNode): string {
  return reindent(text.slice(node.start, node.end), indentOf(text, node.start), '', eolOf(text));
}

export function isAncestor(maybeAncestor: AxamlNode, node: AxamlNode): boolean {
  for (let c: AxamlNode | null = node; c; c = c.parent) if (c === maybeAncestor) return true;
  return false;
}

/** Move `node` under `newParent` before newParent.children[index] (end if omitted). */
export function moveNode(text: string, node: AxamlNode, newParent: AxamlNode, index?: number, snippetOverride?: string): TextEdit[] {
  if (isAncestor(node, newParent)) return [];
  if (!node.parent) return [];
  if (newParent === node.parent) {
    const cur = node.parent.children.indexOf(node);
    const target = index === undefined || index < 0 || index > newParent.children.length ? newParent.children.length : index;
    if (target === cur || target === cur + 1) return [];
  }
  const snippet = snippetOverride ?? nodeSnippet(text, node);
  const ins = insertChild(text, newParent, snippet, index);
  // If the insertion edit sits inside the removed range's line, order is still safe because
  // the ranges are disjoint (node cannot contain newParent).
  const rem = removeNode(text, node);
  return [...rem, ...ins];
}

/** Insert a copy of `node` directly after it, with unique Name/x:Name values. */
export function duplicateNode(text: string, node: AxamlNode, usedNames: Set<string>): { edits: TextEdit[]; snippet: string } {
  const snippet = uniquifyNames(nodeSnippet(text, node), usedNames);
  const eol = eolOf(text);
  const ind = indentOf(text, node.start);
  const edits: TextEdit[] = [
    { start: node.end, end: node.end, text: `${eol}${ind}${reindent(snippet, '', ind, eol)}` },
  ];
  return { edits, snippet };
}

export function collectNames(root: AxamlNode | null): Set<string> {
  const names = new Set<string>();
  const walk = (n: AxamlNode) => {
    for (const a of n.attrs) if (a.name === 'Name' || a.name === 'x:Name') names.add(a.value);
    n.children.forEach(walk);
  };
  if (root) walk(root);
  return names;
}

export function uniqueName(base: string, used: Set<string>): string {
  const m = /^(.*?)(\d*)$/.exec(base)!;
  const stem = m[1] || base;
  let n = m[2] ? parseInt(m[2], 10) : 0;
  let candidate = base;
  while (used.has(candidate)) {
    n++;
    candidate = stem + n;
  }
  used.add(candidate);
  return candidate;
}

export function uniquifyNames(snippet: string, used: Set<string>): string {
  return snippet.replace(/(\b(?:x:)?Name\s*=\s*)(["'])(.*?)\2/g, (_m, pre: string, q: string, val: string) => {
    return `${pre}${q}${uniqueName(val, used)}${q}`;
  });
}

// ----------------------------------------------------------------- text content

export function setText(text: string, node: AxamlNode, value: string): TextEdit[] {
  const enc = encodeText(value);
  if (node.selfClosing) {
    if (value === '') return [];
    const slash = node.end - 2;
    let q = slash;
    while (q > node.nameEnd && /\s/.test(text[q - 1])) q--;
    return [{ start: q, end: node.end, text: `>${enc}</${node.name}>` }];
  }
  if (node.texts.length === 0) {
    if (value === '') return [];
    return [{ start: node.openEnd, end: node.openEnd, text: enc }];
  }
  const s = node.texts[0].start;
  const e = node.texts[node.texts.length - 1].end;
  return [{ start: s, end: e, text: enc }];
}

export function getText(node: AxamlNode): string {
  return directText(node);
}

export function attrValue(node: AxamlNode, name: string): string | undefined {
  const a: AxamlAttr | undefined = node.attrs.find((x) => x.name === name);
  return a?.value;
}
