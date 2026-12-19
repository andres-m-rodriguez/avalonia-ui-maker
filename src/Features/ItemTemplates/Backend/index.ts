/** Item templates, backend side: creating a list's ItemTemplate, retyping it, and opening it in its own tab. */
import { shortTypeName } from '../../../axaml/codeBehind';
import { TextEdit, insertChild, setAttrs } from '../../../axaml/edit';
import { AxamlNode, getAttr, localName, nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import { nsPrefixFor } from '../../../axaml/projectControls';
import type { Ctx } from '../../Common/Backend/context';
import type { Handlers } from '../../Common/Backend/handlers';
import { expectedItemType, findTemplateNode, resolveItemDataType } from '../../Common/Bindings/bindables';

/**
 * Adds a Binding ItemTemplate to a list control (ListBox, ComboBox, ItemsControl): a DataTemplate whose
 * x:DataType is the item type, showing one property (or the item itself for strings and numbers).
 */
export function createItemTemplate(cx: Ctx, nodePathStr: string, itemType: string, itemProp?: string, control?: { tag?: unknown; ns?: unknown }): boolean {
  const root = parseAxaml(cx.text()).root;
  const node = root ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
  if (!root || !node) return false;
  if (node.children.some((c) => /\.ItemTemplate$/.test(c.name))) {
    cx.toast('This control already has an ItemTemplate. Edit it in the AXAML source.');
    return false;
  }
  // no item type: a blank item to design before there is any data class. Plain text, so it builds with compiled bindings.
  const blank = !itemType;
  const short = blank ? 'the items' : shortTypeName(itemType);
  const res = blank ? { dataType: undefined, nsChanges: {} as Record<string, string>, members: undefined, error: undefined } : resolveItemDataType(cx, root, itemType);
  if (res.error) {
    cx.toast(res.error);
    return false;
  }
  const dataType = res.dataType;
  const nsChanges = res.nsChanges;
  let content: string;
  if (blank) {
    content = '<TextBlock Text="Item" />';
  } else if (!res.members) {
    content = dataType ? '<TextBlock Text="{Binding .}" />' : '<TextBlock Text="{ReflectionBinding .}" />';
  } else {
    const strings = res.members.filter((m) => m.kind === 'string');
    const prop = itemProp || strings.find((m) => /^(title|name|text|label|header|caption)$/i.test(m.name))?.name || strings[0]?.name || res.members[0]?.name;
    if (!prop) {
      cx.toast(short + ' has no public properties to show.');
      return false;
    }
    content = '<TextBlock Text="{Binding ' + prop + '}" />';
  }
  // a control of the project shows each item: it gets the item as its DataContext from the template
  const ctlTag = control && typeof control.tag === 'string' && /^[A-Za-z_]\w*$/.test(control.tag) ? control.tag : '';
  const ctlNs = control && typeof control.ns === 'string' ? control.ns : '';
  // the control's prefix is chosen knowing the one the item type is about to get, so the two never share a name
  const withPending = { ...root, attrs: [...root.attrs, ...Object.entries(nsChanges).map(([name, value]) => ({ name, value }))] } as AxamlNode;
  const ctl = ctlTag && ctlNs ? nsPrefixFor(withPending, ctlNs) : undefined;
  if (ctl) { content = '<' + ctl.prefix + ':' + ctlTag + ' />'; Object.assign(nsChanges, ctl.changes); }
  if (Object.keys(nsChanges).length) cx.edit(setAttrs(cx.text(), root, nsChanges));
  const fresh = parseAxaml(cx.text());
  const target = fresh.root ? nodeAtPath(fresh.root, pathFromString(nodePathStr)) : null;
  if (!target) return false;
  const dtOpen = `    <DataTemplate${dataType ? ' x:DataType="' + dataType + '"' : ''}>`;
  const snippet = ctl
    ? [`<${target.name}.ItemTemplate>`, dtOpen, `        ${content}`, '    </DataTemplate>', `</${target.name}.ItemTemplate>`].join('\n')
    : [`<${target.name}.ItemTemplate>`, dtOpen, '        <StackPanel Spacing="4">', `            ${content}`, '        </StackPanel>', '    </DataTemplate>', `</${target.name}.ItemTemplate>`].join('\n');
  cx.edit(insertChild(cx.text(), target, snippet, 0));
  cx.toast(blank ? 'Created a blank ItemTemplate. Design the item, then bind its fields.' : 'Created an ItemTemplate for ' + short + '.');
  return true;
}

/** Points the template at the list's current item type and moves default {Binding .} bindings to a sensible field. */
export function retypeTemplate(cx: Ctx, listPath: string, chosen?: string): void {
  const root = parseAxaml(cx.text()).root;
  const itemType = chosen || (root ? expectedItemType(cx, root, listPath) : undefined);
  if (!root || !itemType) {
    cx.toast('Pick the item type, or bind the list ItemsSource to a collection property.');
    return;
  }
  const r = resolveItemDataType(cx, root, itemType);
  if (r.error || !r.dataType) {
    cx.toast(r.error ?? 'Cannot write x:DataType for ' + itemType + '.');
    return;
  }
  if (Object.keys(r.nsChanges).length) cx.edit(setAttrs(cx.text(), root, r.nsChanges));
  const fresh = parseAxaml(cx.text()).root;
  const dt = fresh ? findTemplateNode(fresh, listPath) : null;
  if (!fresh || !dt) return;
  const text = cx.text();
  const edits: TextEdit[] = setAttrs(text, dt, { 'x:DataType': r.dataType });
  let moved = 0;
  if (r.members?.length) {
    const strings = r.members.filter((m) => m.kind === 'string');
    const prop = strings.find((m) => /^(title|name|text|label|header|caption)$/i.test(m.name))?.name ?? strings[0]?.name ?? r.members[0].name;
    const visit = (n: AxamlNode) => {
      for (const a of n.attrs) {
        const m = /^\{\s*(?:Reflection)?Binding\s+\.\s*([,}][\s\S]*)$/.exec(a.value);
        if (m) {
          edits.push(...setAttrs(text, n, { [a.name]: '{Binding ' + prop + m[1] }));
          moved++;
        }
      }
      n.children.forEach(visit);
    };
    dt.children.forEach(visit);
  }
  cx.edit(edits);
  cx.toast('Template now uses ' + shortTypeName(itemType) + (moved ? ', and ' + moved + ' binding' + (moved > 1 ? 's' : '') + ' moved from the item to a field' : '. Rebind the controls to its fields') + '.');
}

/** Opens the tab that edits a list's ItemTemplate, or says it has none yet. */
function openTemplate(cx: Ctx, listPath: string): void {
  const root = parseAxaml(cx.text()).root;
  if (!root || !findTemplateNode(root, listPath)) {
    cx.toast('This control has no ItemTemplate yet. Create one first.');
    return;
  }
  const list = nodeAtPath(root, pathFromString(listPath));
  const name = list ? (getAttr(list, 'x:Name')?.value ?? getAttr(list, 'Name')?.value ?? localName(list.name)) : 'list';
  cx.openTemplate(listPath, 'Item template: ' + name);
}

export const itemTemplateHandlers: Handlers = {
  createItemTemplate(cx, m) {
    createItemTemplate(cx, String(m.path ?? ''), String(m.itemType ?? ''), m.prop, m.control);
    if (m.edit) openTemplate(cx, String(m.path ?? ''));
  },
  retypeTemplate: (cx, m) => retypeTemplate(cx, cx.session.template ? cx.session.template.listPath : String(m.path ?? '')),
  setItemType: (cx, m) => retypeTemplate(cx, String(m.path ?? ''), String(m.itemType ?? '')),
  openTemplate: (cx, m) => openTemplate(cx, String(m.path ?? '')),
};
