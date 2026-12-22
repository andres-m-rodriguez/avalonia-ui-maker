/**
 * Create component (work in progress), backend side: what the designer knows about a component, recording changes
 * into its states, classes for its parts, and states of its own in the code-behind.
 */
import * as path from 'path';
import { addComponentState, componentInfo, componentStates, createComponentClass, isComponentText, recordState, removeComponentState, removeStateRules } from '../../../axaml/component';
import { AxamlNode, parseAxaml } from '../../../axaml/parser';
import type { Ctx } from '../../Common/Backend/context';
import type { HostToUi, UiToHost } from '../../Common/Protocol/messages';
import type { ComponentInfo } from '../../Common/Protocol/types';

/** The class the designer opens after compClass made it. */
export type OpenedClass = HostToUi['compOpenClass'];

/** What the designer needs to know about a component: its name, prefix, file and the states of its own. */
export function componentFor(cx: Ctx, root: AxamlNode | null): ComponentInfo | undefined {
  if (!root || !isComponentText(cx.text())) return undefined;
  const info = componentInfo(root);
  if (!info) return undefined;
  const cs = cx.read(cx.codeBehind());
  const csproj = cx.csproj();
  const source = csproj ? path.relative(path.dirname(csproj), cx.file) : path.basename(cx.file);
  return { name: info.name, ns: info.ns, prefix: info.prefix, source, states: cs === undefined ? [] : componentStates(cs), hasCode: cs !== undefined };
}

/** Records changes into a state of the component (pc, '' for the look its states start from). */
export function recordChange(cx: Ctx, msg: UiToHost['compRecord']): void {
  const pc = String(msg.pc ?? '');
  const items = (Array.isArray(msg.items) ? msg.items : []).map((i) => ({
    path: String(i?.path ?? ''),
    property: String(i?.property ?? ''),
    value: i?.value === null || i?.value === undefined ? '' : String(i.value),
  }));
  if (!items.length) return;
  const res = recordState(cx.text(), pc, items);
  if (res.error !== undefined || res.text === undefined) {
    cx.toast(res.error ?? 'Could not record that change.');
    return;
  }
  cx.replace(res.text);
  cx.refresh('resources');
  // the element moved in the file (its Styles were added above it): keep it selected
  if (res.selectPath !== undefined && res.selectPath !== items[items.length - 1].path) cx.select(res.selectPath);
}

/** "Design this TextBox": a class of the component for the part, which the designer then opens. */
export function makeComponentClass(cx: Ctx, msg: UiToHost['compClass']): OpenedClass | undefined {
  const res = createComponentClass(cx.text(), String(msg.path ?? ''));
  if (res.error !== undefined || res.text === undefined || !res.type || !res.cls) {
    cx.toast(res.error ?? 'Could not make a class for that control.');
    return;
  }
  cx.replace(res.text);
  cx.refresh('resources');
  const name = componentInfo(parseAxaml(res.text).root)?.name ?? 'the component';
  if (!res.existed) {
    const moved = res.moved?.length ? ' It starts from the look the ' + res.type + ' had (' + res.moved.join(', ') + ').' : '';
    cx.toast('Made ' + res.type + '.' + res.cls + ', a class that only reaches inside ' + name + '.' + moved);
  }
  const p = res.selectPath ?? String(msg.path ?? '');
  cx.select(p);
  return { ctlType: res.type, cls: res.cls, path: p };
}

/** A state of its own (Loading): IsLoading and :loading in the code-behind. */
export function addState(cx: Ctx, msg: UiToHost['compAddState']): string | undefined {
  const info = componentInfo(parseAxaml(cx.text()).root);
  const cs = cx.codeBehind();
  if (!info || !cx.exists(cs)) {
    cx.toast('A state of its own needs the code-behind ' + path.basename(cs) + '.');
    return;
  }
  const res = addComponentState(cx.text(cs), info.name, String(msg.label ?? ''));
  if (res.error !== undefined || res.text === undefined || !res.state) {
    cx.toast(res.error ?? 'Could not add that state.');
    return;
  }
  cx.replace(res.text, cs);
  cx.toast('Added ' + res.state.prop + ' and :' + res.state.pc + ' to ' + info.name + '. Recording ' + res.state.label + ': what you change now applies only while ' + res.state.label.toLowerCase() + '.');
  cx.refresh('doc');
  return res.state.pc;
}

/** Removes a state of its own: its property, its pseudo-class line and every style it recorded. */
export function removeState(cx: Ctx, msg: UiToHost['compRemoveState']): void {
  const pc = String(msg.pc ?? '');
  const info = componentInfo(parseAxaml(cx.text()).root);
  const cs = cx.codeBehind();
  if (!info || !cx.exists(cs)) return;
  const res = removeComponentState(cx.text(cs), info.name, pc);
  if (res.error !== undefined || res.text === undefined) {
    cx.toast(res.error ?? 'Could not remove that state.');
    return;
  }
  cx.replace(res.text, cs);
  const rules = removeStateRules(cx.text(), pc);
  if (rules.text !== undefined) cx.replace(rules.text);
  cx.refresh('resources');
  cx.toast('Removed ' + res.prop + ', :' + pc + ' and the styles it recorded.');
  cx.refresh('doc');
}

