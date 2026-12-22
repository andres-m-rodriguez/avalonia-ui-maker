/**
 * The designer canvas, backend side: the document as the UI draws it, the edits made on the canvas (ops), and copy
 * and paste of controls.
 */
import * as path from 'path';
import { renameIdentifier } from '../../../axaml/codeBehind';
import { TextEdit, collectNames, insertChild, nodeSnippet, setAttr, uniquifyNames } from '../../../axaml/edit';
import { Op, OpResult, applyOp, resolveHint, toWebviewTree } from '../../../axaml/model';
import { AxamlNode, getAttr, localName, nodeAtPath, nodePath, parseAxaml, pathFromString, pathToString } from '../../../axaml/parser';
import { readSizeRules } from '../../../axaml/responsive';
import type { Ctx } from '../../Common/Backend/context';
import { findTemplateNode, staleTemplate } from '../../Common/Bindings/bindables';
import type { ShellToBackend } from '../../Common/Protocol/backend';
import type { DocMessage, UiToHost } from '../../Common/Protocol/messages';
import { bindStyledProperty, makeBindingWork } from '../../CodeBehind/Backend';
import { componentFor } from '../../Components/Backend';

/** The open file as the UI draws it: the whole view, or in an item template tab the DataTemplate. */
export function docMessage(cx: Ctx): DocMessage {
  const text = cx.text();
  const parsed = parseAxaml(text);
  const lineOf = (offset: number) => text.slice(0, offset).split('\n').length;
  const errors = parsed.errors.map((e) => ({ message: e.message, line: lineOf(e.offset) }));
  const file = path.basename(cx.file);
  const tpl = cx.session.template;
  if (tpl) {
    // the tree is the DataTemplate subtree; its paths stay absolute so edits go to the right place in the file
    const dt = parsed.root ? findTemplateNode(parsed.root, tpl.listPath) : null;
    const list = parsed.root ? nodeAtPath(parsed.root, pathFromString(tpl.listPath)) : null;
    // while the template is missing (for example mid edit in the code) keep the last design and say why
    if (!dt || !list) return { tree: null, errors: errors.length ? errors : [{ message: 'This ItemTemplate is no longer in the file.', line: 0 }], kind: 'DataTemplate', selectPath: null, file };
    const typeAttr = getAttr(dt, 'x:DataType')?.value ?? '';
    return {
      tree: toWebviewTree(dt),
      errors,
      kind: 'DataTemplate',
      selectPath: null,
      file,
      template: { listLocal: localName(list.name), itemType: typeAttr.includes(':') ? typeAttr.slice(typeAttr.indexOf(':') + 1) : typeAttr, stale: parsed.root ? staleTemplate(cx, parsed.root, tpl.listPath) : null },
    };
  }
  return {
    tree: parsed.root ? toWebviewTree(parsed.root) : null,
    sizeRules: readSizeRules(parsed.root),
    errors,
    kind: parsed.root ? localName(parsed.root.name) : 'Window',
    selectPath: null,
    file,
    component: componentFor(cx, parsed.root),
  };
}

/** Edits that update `#name` element bindings and `ElementName=name` references when a control is renamed. */
export function referenceEdits(text: string, root: AxamlNode, from: string, to: string): TextEdit[] {
  const edits: TextEdit[] = [];
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hash = new RegExp(`(?<![\\w])#${esc}(?![\\w])`, 'g');
  const elementName = new RegExp(`(ElementName\\s*=\\s*)${esc}(?![\\w])`, 'g');
  const walk = (n: AxamlNode) => {
    for (const a of n.attrs) {
      if (a.name === 'Name' || a.name === 'x:Name') continue;
      if (!a.value.includes('{')) continue;
      const nv = a.value.replace(hash, `#${to}`).replace(elementName, `$1${to}`);
      if (nv !== a.value) edits.push(...setAttr(text, n, a.name, nv));
    }
    n.children.forEach(walk);
  };
  walk(root);
  return edits;
}

/** Renames a control's uses in the code-behind, when the setting allows it. */
function renameInCodeBehind(cx: Ctx, from: string, to: string): void {
  const cs = cx.codeBehind();
  if (!cx.config.renameInCodeBehind || !cx.exists(cs)) return;
  const before = cx.text(cs);
  const after = renameIdentifier(before, from, to);
  if (after === before) return;
  cx.replace(after, cs);
  cx.notify(`Renamed "${from}" to "${to}" in ${path.basename(cs)}. Use Undo in that file to revert.`);
}

export interface OpsOptions { selectParent?: boolean; keepSelection?: boolean }

/** Applies designer operations to the document. Returns the path to select afterwards (undefined keeps the selection). */
export function applyOps(cx: Ctx, ops: Op[], opts: OpsOptions = {}): string | undefined {
  const text = cx.text();
  const parsed = parseAxaml(text);
  if (!parsed.root) {
    cx.toast('Fix the AXAML errors before editing in the designer.');
    return undefined;
  }
  const all: TextEdit[] = [];
  const hints: OpResult['selectHint'][] = [];
  let removedFirst: string | undefined;
  const renames: { from: string; to: string }[] = [];

  for (const op of ops) {
    if (op.type === 'setProps' && Object.prototype.hasOwnProperty.call(op.changes, 'Name')) {
      for (const p of op.paths) {
        const n = nodeAtPath(parsed.root, pathFromString(p));
        const old = n ? (getAttr(n, 'Name') ?? getAttr(n, 'x:Name'))?.value : undefined;
        const next = op.changes.Name;
        if (old && next && old !== next) renames.push({ from: old, to: next });
      }
    }
    if (op.type === 'remove' && op.paths.length) removedFirst = op.paths[0];
    const res = applyOp(text, parsed, op);
    if (res.error) {
      cx.toast(res.error);
      continue;
    }
    all.push(...res.edits);
    if (res.selectHint) hints.push(res.selectHint);
  }

  for (const r of renames) all.push(...referenceEdits(text, parsed.root, r.from, r.to));

  if (all.length === 0) return undefined;
  if (!cx.edit(all)) {
    cx.toast('Could not apply that change (overlapping edits). Try again with one control at a time.');
    return undefined;
  }
  for (const r of renames) renameInCodeBehind(cx, r.from, r.to);

  const fresh = parseAxaml(cx.text());
  if (opts.selectParent && removedFirst !== undefined) {
    const parts = pathFromString(removedFirst);
    parts.pop();
    return pathToString(parts);
  }
  if (hints.length && !opts.keepSelection) {
    const paths = hints.map((h) => resolveHint(fresh.root, h)).filter((p): p is string => !!p);
    if (paths.length) return paths.join('|');
  }
  return undefined;
}

function isInside(ancestor: AxamlNode, node: AxamlNode): boolean {
  for (let c: AxamlNode | null = node.parent; c; c = c.parent) if (c === ancestor) return true;
  return false;
}

/**
 * The line and column (both from 0) where the element at path starts in the text, on its tag name, or null when
 * the path is no longer in the file.
 */
export function elementPosition(text: string, p: string): { line: number; column: number } | null {
  const root = parseAxaml(text).root;
  const node = root ? nodeAtPath(root, pathFromString(p)) : null;
  if (!node) return null;
  const at = node.nameStart > node.start ? node.nameStart : node.start;
  const before = text.slice(0, at);
  const line = before.split('\n').length - 1;
  return { line, column: at - (before.lastIndexOf('\n') + 1) };
}

/** Go to code: opens the AXAML with the cursor on the element's tag. */
export function goToCode(cx: Ctx, msg: UiToHost['goToCode']): void {
  const pos = elementPosition(cx.text(), String(msg.path ?? ''));
  if (!pos) { cx.toast('That control is no longer in the file.'); return; }
  cx.openText(cx.file, pos.line, pos.column);
}

/** The edits of the canvas, and the bindings that make newly bound properties work. */
export function runOps(cx: Ctx, msg: UiToHost['ops']): void {
  const sel = applyOps(cx, Array.isArray(msg.ops) ? msg.ops : [], msg);
  for (const name of new Set([...(msg.bind ? [msg.bind] : []), ...(msg.binds ?? [])])) {
    // a property the view registers itself (StyledProperty) is bound through the view's name, not DataContext
    if (!cx.session.template && bindStyledProperty(cx, name)) continue;
    makeBindingWork(cx, name);
  }
  if (sel !== undefined) cx.select(sel);
}

/** Copies (or cuts) the controls to the clipboard. True when they were cut, so the UI drops its selection. */
export function copyControls(cx: Ctx, msg: UiToHost['copy']): boolean {
  const text = cx.text();
  const parsed = parseAxaml(text);
  if (!parsed.root) return false;
  const nodes = (msg.paths ?? []).map((p) => nodeAtPath(parsed.root, pathFromString(p))).filter((n): n is AxamlNode => !!n && !!n.parent);
  const top = nodes.filter((n) => !nodes.some((o) => o !== n && isInside(o, n)));
  if (!top.length) return false;
  cx.clipboard(top.map((n) => nodeSnippet(text, n)).join('\n'));
  if (!msg.cut) return false;
  const res = applyOp(text, parsed, { type: 'remove', paths: top.map((n) => pathToString(nodePath(n))) });
  cx.edit(res.edits);
  return true;
}

/** Pastes the clipboard's controls into a parent. */
export function pasteText(cx: Ctx, msg: ShellToBackend['pasteText']): void {
  const clip = msg.text.trim();
  if (!clip.startsWith('<')) {
    cx.toast('The clipboard does not contain AXAML controls.');
    return;
  }
  const wrappedText = `<__paste__>${clip}</__paste__>`;
  const wrapped = parseAxaml(wrappedText);
  if (!wrapped.root || wrapped.errors.length || wrapped.root.children.length === 0) {
    cx.toast('The clipboard does not contain valid AXAML controls.');
    return;
  }
  const text = cx.text();
  const parsed = parseAxaml(text);
  if (!parsed.root) return;
  const parent = nodeAtPath(parsed.root, pathFromString(msg.parent));
  if (!parent) return;
  const used = collectNames(parsed.root);
  const snippets = wrapped.root.children.map((c) => uniquifyNames(nodeSnippet(wrappedText, c), used));
  // one insertion of all snippets keeps their order and works for self-closing parents too
  const index = msg.index;
  const at = index !== undefined && index < parent.children.length ? index : undefined;
  if (!cx.edit(insertChild(text, parent, snippets.join('\n'), at))) {
    cx.toast('Could not paste here.');
    return;
  }
  const p = nodeAtPath(parseAxaml(cx.text()).root, pathFromString(msg.parent));
  if (!p) return;
  const ctrl = p.children.filter((c) => !localName(c.name).includes('.'));
  const start = index !== undefined ? Math.min(index, Math.max(0, ctrl.length - snippets.length)) : Math.max(0, ctrl.length - snippets.length);
  const sel = ctrl.slice(start, start + snippets.length).map((c) => pathToString(nodePath(c)));
  if (sel.length) cx.select(sel.join('|'));
}

