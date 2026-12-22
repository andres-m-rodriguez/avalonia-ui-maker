/** Forms, backend side: the classes a form can be made from, and the form view the wizard describes. */
import { cleanFolder } from '../../Common/Backend/handlers';
import * as path from 'path';
import { FORM_KINDS, FormField, FormKind, compatibleKinds, formAxaml, formCodeBehind, humanize } from '../../../axaml/formGen';
import { folderNamespace, folderProblem } from '../../../folders';
import type { UiToHost } from '../../Common/Protocol/messages';
import type { Ctx } from '../../Common/Backend/context';
import { projectModels } from '../../Common/Bindings/bindables';
import { namespaceOfView, rootNamespace } from '../../Common/Project/views';

/**
 * Where a new view of the wizards goes: the folder asked for, inside the project, else beside the open page.
 * Undefined (with a toast) when the folder is not one, or the view's files already exist.
 */
export function newViewFile(cx: Ctx, folder: string, name: string): string | undefined {
  const proj = cx.project();
  const dir = folder && proj ? path.join(proj.dir, ...folder.split('/')) : path.dirname(cx.file);
  const file = path.join(dir, name + '.axaml');
  if (cx.exists(file) || cx.exists(file + '.cs')) { cx.toast(`${name}.axaml already exists.`); return undefined; }
  return file;
}

/** The project's classes a form can be made from, with the kinds each field can take. */
export function formModels(cx: Ctx) {
  return projectModels(cx).map((m) => ({ ...m, fields: m.fields.map((f) => ({ ...f, kinds: compatibleKinds(f.kind) })) }));
}

/** Creates the form view the wizard describes: the class and each field's settings come from the UI, the types from the source. */
export function createForm(cx: Ctx, msg: UiToHost['createForm']): void {
  const model = msg.model ?? { name: '', ns: '' };
  const found = projectModels(cx).find((m) => m.name === String(model.name ?? '') && m.ns === String(model.ns ?? ''));
  if (!found) { cx.toast('That class is no longer in the project.'); return; }
  const fields: FormField[] = [];
  for (const a of Array.isArray(msg.fields) ? msg.fields : []) {
    const base = found.fields.find((f) => f.member === String(a.member ?? ''));
    if (!base || fields.some((f) => f.member === base.member)) continue;
    const want = String(a.kind ?? base.kind) as FormKind;
    const kind = (FORM_KINDS as string[]).includes(want) && compatibleKinds(base.kind).includes(want) ? want : base.kind;
    fields.push({ ...base, kind, label: String(a.label ?? '').trim() || base.label, required: !!a.required && kind !== 'readonly', span: a.span === 2 ? 2 : 1, placeholder: String(a.placeholder ?? '') });
  }
  if (!fields.length) { cx.toast('Pick at least one property for the form.'); return; }
  const proj = cx.project();
  const folder = cleanFolder(msg.folder);
  const fp = folderProblem(folder);
  if (fp) { cx.toast(fp); return; }
  const name = String(msg.name ?? '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { cx.toast(`"${name}" is not a valid C# class name.`); return; }
  const spec = {
    name,
    ns: folder ? folderNamespace(proj ? rootNamespace(proj) : 'App', folder) : namespaceOfView(cx.file) ?? (proj ? rootNamespace(proj) : 'App'),
    folder,
    model: { name: found.name, ns: found.ns },
    title: String(msg.title ?? '').trim() || humanize(found.name),
    columns: msg.columns === 1 ? (1 as const) : (2 as const),
    fields,
    buttons: msg.buttons !== false,
  };
  const file = newViewFile(cx, folder, name);
  if (!file) return;
  cx.write(file, formAxaml(spec));
  cx.write(file + '.cs', formCodeBehind(spec));
  cx.openDesigner(file);
}

