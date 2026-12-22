/**
 * Data context, backend side: an element below the root that binds to another class. Setting it writes both
 * DataContext="{Binding Member}", read from the data around the element, and x:DataType="prefix:Class", which
 * compiled bindings inside the element are checked against. The xmlns for the class is added when missing.
 */
import { setAttrs } from '../../../axaml/edit';
import { classifyType } from '../../../axaml/codeBehind';
import { nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import type { Ctx } from '../../Common/Backend/context';
import { bindScopes, bindables, resolveItemDataType, scopeAt } from '../../Common/Bindings/bindables';

/** .NET types that are not classes of the project: Guid, DateTime, object and the like. */
const SYSTEM_VALUE_TYPE = /^(?:System\.)?(Guid|DateTime|DateTimeOffset|DateOnly|TimeOnly|TimeSpan|Uri|object|Object|char|Char|ICommand|Task)\??$/;

/** Binds the element's DataContext to member (a member of the data around it) with its x:DataType; no member clears both. */
export function setDataContext(cx: Ctx, path: string, member: string | undefined): boolean {
  let root = parseAxaml(cx.text()).root;
  let node = root && path ? nodeAtPath(root, pathFromString(path)) : null;
  if (!root || !node) return false;
  if (!member) {
    cx.edit(setAttrs(cx.text(), node, { DataContext: null, 'x:DataType': null }));
    return true;
  }
  const top = bindables(cx);
  if (!top) { cx.toast('This view has no data to bind to. Set x:DataType on the root, or give it a code-behind class.'); return false; }
  const around = scopeAt(bindScopes(cx, root, top), top, path, false);
  const m = around.members.find((x) => x.name === member);
  if (!m) { cx.toast(member + ' is not a property of the data around this element.'); return false; }
  if (classifyType(m.type).kind !== 'other' || SYSTEM_VALUE_TYPE.test(m.type)) { cx.toast(member + ' is ' + m.type + ', not a class, so it cannot be the data of the controls inside.'); return false; }
  const res = resolveItemDataType(cx, root, m.type);
  if (res.error || !res.dataType) { cx.toast(res.error ?? 'Could not find the class ' + m.type + '.'); return false; }
  if (Object.keys(res.nsChanges).length) {
    cx.edit(setAttrs(cx.text(), root, res.nsChanges));
    root = parseAxaml(cx.text()).root;
    node = root ? nodeAtPath(root, pathFromString(path)) : null;
    if (!node) return false;
  }
  cx.edit(setAttrs(cx.text(), node, { 'x:DataType': res.dataType, DataContext: '{Binding ' + member + '}' }));
  return true;
}

