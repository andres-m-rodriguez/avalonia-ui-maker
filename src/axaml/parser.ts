/**
 * Tolerant XML parser for AXAML that records source offsets, so edits can be
 * applied as minimal text replacements that preserve the user's formatting.
 * It never throws: problems are collected in `errors`.
 */

export interface AxamlAttr {
  name: string;
  value: string; // entity-decoded
  start: number; // offset of the attribute name
  end: number; // offset just after the closing quote
  valueStart: number; // offset just after the opening quote
  valueEnd: number; // offset of the closing quote
  quote: string;
}

export interface TextRun {
  start: number;
  end: number;
  value: string; // entity-decoded, untrimmed
}

export interface AxamlNode {
  name: string; // qualified name as written, e.g. "Button", "Grid.RowDefinitions", "local:MyControl"
  attrs: AxamlAttr[];
  children: AxamlNode[]; // element children only
  texts: TextRun[]; // direct text runs
  parent: AxamlNode | null;
  start: number; // offset of '<'
  end: number; // offset just after the end of the element
  openEnd: number; // offset just after '>' of the start tag
  closeStart: number; // offset of '</' for the end tag, or -1 if self-closing
  selfClosing: boolean;
  nameStart: number;
  nameEnd: number;
}

export interface ParseError {
  message: string;
  offset: number;
}

export interface ParseResult {
  root: AxamlNode | null;
  errors: ParseError[];
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, g: string) => {
    if (g[0] === '#') {
      const code = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, g) ? ENTITIES[g] : m;
  });
}

/** Escape a value for use inside a double-quoted attribute. */
export function encodeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\r?\n/g, '&#10;');
}

export function encodeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const NAME_CHAR = /[^\s=<>\/"'`]/;

export function parseAxaml(text: string): ParseResult {
  const errors: ParseError[] = [];
  const n = text.length;
  let i = 0;
  let root: AxamlNode | null = null;
  const stack: AxamlNode[] = [];

  const err = (message: string, offset: number) => errors.push({ message, offset });

  const addText = (start: number, end: number) => {
    if (end <= start) return;
    const top = stack[stack.length - 1];
    if (!top) return;
    const raw = text.slice(start, end);
    top.texts.push({ start, end, value: decodeEntities(raw) });
  };

  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) {
      addText(i, n);
      i = n;
      break;
    }
    if (lt > i) addText(i, lt);

    if (text.startsWith('<!--', lt)) {
      const e = text.indexOf('-->', lt + 4);
      if (e < 0) {
        err('Unterminated comment', lt);
        i = n;
      } else i = e + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const e = text.indexOf(']]>', lt + 9);
      if (e < 0) {
        err('Unterminated CDATA section', lt);
        i = n;
      } else {
        const top = stack[stack.length - 1];
        if (top) top.texts.push({ start: lt, end: e + 3, value: text.slice(lt + 9, e) });
        i = e + 3;
      }
      continue;
    }
    if (text.startsWith('<?', lt)) {
      const e = text.indexOf('?>', lt + 2);
      if (e < 0) {
        err('Unterminated processing instruction', lt);
        i = n;
      } else i = e + 2;
      continue;
    }
    if (text.startsWith('<!', lt)) {
      const e = text.indexOf('>', lt + 2);
      i = e < 0 ? n : e + 1;
      continue;
    }

    if (text[lt + 1] === '/') {
      // end tag
      let j = lt + 2;
      const ns = j;
      while (j < n && NAME_CHAR.test(text[j])) j++;
      const name = text.slice(ns, j);
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] !== '>') {
        err('Malformed end tag', lt);
        const e = text.indexOf('>', j);
        j = e < 0 ? n : e;
      }
      const close = Math.min(j + 1, n);
      const top = stack[stack.length - 1];
      if (!top) {
        err(`Unexpected end tag </${name}>`, lt);
      } else if (top.name !== name) {
        err(`Mismatched end tag: expected </${top.name}> but found </${name}>`, lt);
        // recover: pop to the matching element if it is open, else ignore the tag
        const idx = findLastIndex(stack, (s) => s.name === name);
        if (idx >= 0) {
          while (stack.length - 1 > idx) {
            const unclosed = stack.pop()!;
            unclosed.end = lt;
          }
          const m = stack.pop()!;
          m.closeStart = lt;
          m.end = close;
        }
      } else {
        stack.pop();
        top.closeStart = lt;
        top.end = close;
      }
      i = close;
      continue;
    }

    // start tag
    let j = lt + 1;
    const nameStart = j;
    while (j < n && NAME_CHAR.test(text[j])) j++;
    const name = text.slice(nameStart, j);
    if (!name) {
      err('Expected an element name', lt);
      i = lt + 1;
      continue;
    }
    const node: AxamlNode = {
      name,
      attrs: [],
      children: [],
      texts: [],
      parent: stack[stack.length - 1] ?? null,
      start: lt,
      end: n,
      openEnd: n,
      closeStart: -1,
      selfClosing: false,
      nameStart,
      nameEnd: j,
    };

    let closed = false;
    let malformed = false;
    for (;;) {
      while (j < n && /\s/.test(text[j])) j++;
      if (j >= n) {
        err('Unterminated start tag', lt);
        malformed = true;
        break;
      }
      if (text[j] === '>') {
        j++;
        break;
      }
      if (text[j] === '/' && text[j + 1] === '>') {
        j += 2;
        closed = true;
        break;
      }
      const as = j;
      while (j < n && NAME_CHAR.test(text[j])) j++;
      if (j === as) {
        err(`Unexpected character '${text[j]}' in tag`, j);
        j++;
        continue;
      }
      const aname = text.slice(as, j);
      let k = j;
      while (k < n && /\s/.test(text[k])) k++;
      if (text[k] !== '=') {
        err(`Attribute '${aname}' has no value`, as);
        node.attrs.push({ name: aname, value: '', start: as, end: j, valueStart: j, valueEnd: j, quote: '"' });
        continue;
      }
      k++;
      while (k < n && /\s/.test(text[k])) k++;
      const q = text[k];
      if (q !== '"' && q !== "'") {
        err(`Attribute '${aname}' value must be quoted`, k);
        j = k;
        continue;
      }
      const ve = text.indexOf(q, k + 1);
      if (ve < 0) {
        err(`Unterminated value for attribute '${aname}'`, k);
        malformed = true;
        j = n;
        break;
      }
      node.attrs.push({
        name: aname,
        value: decodeEntities(text.slice(k + 1, ve)),
        start: as,
        end: ve + 1,
        valueStart: k + 1,
        valueEnd: ve,
        quote: q,
      });
      j = ve + 1;
    }

    node.openEnd = Math.min(j, n);
    if (stack.length === 0) {
      if (root) err('Multiple root elements', lt);
      else root = node;
    } else {
      stack[stack.length - 1].children.push(node);
    }
    if (malformed) {
      node.end = n;
      i = n;
      break;
    }
    if (closed) {
      node.selfClosing = true;
      node.end = node.openEnd;
    } else {
      stack.push(node);
    }
    i = node.openEnd;
  }

  for (const open of stack) err(`Element <${open.name}> is not closed`, open.start);
  return { root, errors };
}

function findLastIndex<T>(arr: T[], pred: (t: T) => boolean): number {
  for (let k = arr.length - 1; k >= 0; k--) if (pred(arr[k])) return k;
  return -1;
}

// ---------------------------------------------------------------- helpers

export function getAttr(node: AxamlNode, name: string): AxamlAttr | undefined {
  return node.attrs.find((a) => a.name === name);
}

export function localName(qname: string): string {
  const c = qname.lastIndexOf(':');
  return c < 0 ? qname : qname.slice(c + 1);
}

/** True for a property element such as `Grid.RowDefinitions` (name contains a dot). */
export function isPropertyElement(node: AxamlNode): boolean {
  return localName(node.name).includes('.');
}

/** Element children that are real controls (not property elements). */
export function contentChildren(node: AxamlNode): AxamlNode[] {
  return node.children.filter((c) => !isPropertyElement(c));
}

export function nodePath(node: AxamlNode): number[] {
  const path: number[] = [];
  let cur: AxamlNode = node;
  while (cur.parent) {
    path.unshift(cur.parent.children.indexOf(cur));
    cur = cur.parent;
  }
  return path;
}

export function nodeAtPath(root: AxamlNode | null, path: number[]): AxamlNode | null {
  let cur = root;
  for (const idx of path) {
    if (!cur) return null;
    cur = cur.children[idx] ?? null;
  }
  return cur;
}

export function pathToString(path: number[]): string {
  return path.join('.');
}

export function pathFromString(s: string): number[] {
  if (s === '' || s === 'root') return [];
  return s.split('.').map((p) => parseInt(p, 10));
}

/** Whole direct text of an element, trimmed. */
export function directText(node: AxamlNode): string {
  return node.texts
    .map((t) => t.value)
    .join('')
    .trim();
}
