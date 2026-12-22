/**
 * Items written in XAML, backend side: the item classes the page's lists show, list resources several lists share,
 * and filling a list with the values of an enum.
 */
import { enumValues, shortTypeName } from '../../../axaml/codeBehind';
import { fillWithEnum, listResources, shareListItems, useListResource } from '../../../axaml/listResource';
import { AxamlNode, getAttr, localName, parseAxaml } from '../../../axaml/parser';
import type { Ctx } from '../../Common/Backend/context';
import { done, rejected } from '../../../protocols/common';
import type { ApiEffect, Done, NeedsInput, Rejected } from '../../../protocols/common';
import type { UiToHost } from '../../Common/Protocol/messages';
import { bindInfoFor, classNamespaceInProject, projectEnums } from '../../Common/Bindings/bindables';
import type { HostToUi } from '../../Common/Protocol/messages';
import type { ListItemType } from '../../Common/Protocol/types';

/**
 * The classes the lists of the page show (the x:DataType of each ItemTemplate), with their settable properties and,
 * for an enum property, its values: so an item can be written in XAML and edited in the Properties panel.
 */
export function listItemTypes(cx: Ctx): ListItemType[] {
  const root = parseAxaml(cx.text()).root;
  if (!root) return [];
  const names = new Set<string>();
  const walk = (n: AxamlNode) => {
    if (/\.ItemTemplate$/.test(n.name)) {
      for (const dt of n.children) {
        const raw = localName(dt.name) === 'DataTemplate' ? getAttr(dt, 'x:DataType')?.value : undefined;
        if (raw && !/^\{/.test(raw) && raw.includes(':') && !raw.startsWith('x:')) names.add(raw.slice(raw.indexOf(':') + 1));
      }
    }
    n.children.forEach(walk);
  };
  walk(root);
  if (!names.size) return [];
  const texts = cx.csTexts();
  const out: ListItemType[] = [];
  for (const name of names) {
    const ns = classNamespaceInProject(cx, name);
    if (ns === undefined) continue;
    const members = bindInfoFor(cx, name, 'x:DataType').members
      .filter((m) => m.kind !== 'collection')
      .map((m) => {
        const short = shortTypeName(m.type.replace(/\?$/, ''));
        let values: string[] | undefined;
        if (m.kind === 'other') for (const t of texts) { if (t.includes('enum ' + short)) { values = enumValues(t, short); if (values) break; } }
        return values ? { name: m.name, type: m.type, kind: 'enum', values } : { name: m.name, type: m.type, kind: m.kind };
      });
    out.push({ name, ns, members });
  }
  return out;
}

/** What the Items panel needs: the item classes of the page's lists, its list resources and the project's enums. */
export function listItemTypesMessage(cx: Ctx): HostToUi['listItemTypes'] {
  const tpl = !!cx.session.template;
  return { items: tpl ? [] : listItemTypes(cx), lists: tpl ? [] : listResources(cx.text()), enums: projectEnums(cx) };
}

/** Fills a list with the values of a project enum. */
export function fillListWithEnum(cx: Ctx, msg: UiToHost['fillWithEnum']): Done | Rejected {
  const e = projectEnums(cx).find((x) => x.name === msg.name);
  const r = e ? fillWithEnum(cx.text(), String(msg.path ?? ''), e, msg.bind ? String(msg.bind) : undefined) : { text: undefined, error: 'Could not find the enum ' + String(msg.name) + ' in the project.' };
  if (r.text === undefined) return rejected(r.error ?? 'Could not add the values.');
  cx.replace(r.text);
  return done(...(cx.out as ApiEffect[]));
}

/** Points a list at a list resource of the view. */
export function useListResourceIn(cx: Ctx, msg: UiToHost['useListResource']): Done | Rejected {
  const r = useListResource(cx.text(), String(msg.path ?? ''), String(msg.key ?? ''));
  if (r.text === undefined) return rejected(r.error ?? 'Could not use that resource.');
  cx.replace(r.text);
  return done(...(cx.out as ApiEffect[]));
}

/** Asks for a key, then moves the items written in the list into a list resource of the view that the list shows. */
export function shareItems(cx: Ctx, msg: UiToHost['shareListItems']): Done | Rejected | NeedsInput {
  const text = cx.text();
  const listPath = String(msg.path ?? '');
  if (msg.key === undefined) {
    const taken = new Set(listResources(text).map((r) => r.key));
    let suggestion = 'Items';
    const m = /x:DataType="[\w]+:([A-Za-z_]\w*)"/.exec(text);
    if (m) suggestion = m[1] + 's';
    for (let i = 2; taken.has(suggestion) || new RegExp('x:Key="' + suggestion + '"').test(text); i++) suggestion = suggestion.replace(/\d*$/, '') + i;
    const keys = [...text.matchAll(/x:Key="([^"]*)"/g)].map((k) => k[1]);
    return {
      kind: 'needsInput',
      title: 'Share the items of this list',
      prompt: 'Key of the list resource. Other lists can then show the same items with ItemsSource="{StaticResource key}".',
      value: suggestion,
      pattern: '^[A-Za-z_]\\w*$',
      patternMessage: 'Use letters and digits, such as TodoItems.',
      taken: keys,
      takenMessage: 'is already a resource in this file.',
      field: 'key',
    };
  }
  if (!msg.key) return done();
  const r = shareListItems(text, listPath, msg.key);
  if (r.text === undefined) return rejected(r.error ?? 'Could not share the items.');
  cx.replace(r.text);
  return done(...(cx.out as ApiEffect[]));
}

