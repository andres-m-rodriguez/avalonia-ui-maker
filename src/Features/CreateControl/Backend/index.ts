/** Create control, backend side: the UserControl the wizard describes, and the class it shows when a new one was asked for. */
import { cleanFolder } from '../../Common/Backend/handlers';
import * as path from 'path';
import { ControlProp, ControlSpec, PROP_TYPES, controlAxaml, modelCs, specProblem, validIdentifier } from '../../../axaml/controlGen';
import { folderNamespace, folderProblem } from '../../../folders';
import type { Ctx } from '../../Common/Backend/context';
import type { UiToHost } from '../../Common/Protocol/messages';
import { projectModels } from '../../Common/Bindings/bindables';
import { csTemplate, namespaceOfView, rootNamespace } from '../../Common/Project/views';
import { newViewFile } from '../../Forms/Backend';

/** Creates the control the wizard describes. The model of an existing class is read from the source, not trusted from the UI. */
export function createControl(cx: Ctx, msg: UiToHost['createControl']): void {
  const proj = cx.project();
  const folder = cleanFolder(msg.folder);
  const asked = msg.model ?? {};
  const modelFolder = asked.folder !== undefined ? cleanFolder(asked.folder) : folder;
  for (const f of [folder, modelFolder]) { const fp = folderProblem(f); if (fp) { cx.toast(fp); return; } }
  const rootNs = proj ? rootNamespace(proj) : 'App';
  const ns = folder ? folderNamespace(rootNs, folder) : namespaceOfView(cx.file) ?? rootNs;
  const mode = asked.mode === 'existing' ? 'existing' : asked.mode === 'none' ? 'none' : 'new';
  const spec: ControlSpec = { name: String(msg.name ?? '').trim(), ns, folder, modelFolder, model: { mode, name: '', ns: mode === 'new' && modelFolder !== folder ? folderNamespace(rootNs, modelFolder) : ns, observable: asked.observable !== false, props: [] } };
  if (mode === 'new') {
    spec.model.name = String(asked.name ?? '').trim();
    const types = PROP_TYPES as readonly string[];
    const props: ControlProp[] = [];
    for (const r of Array.isArray(asked.props) ? asked.props : []) {
      const type = String(r.type ?? 'string');
      props.push({ name: String(r.name ?? '').trim(), type: types.includes(type) ? type : 'string' });
    }
    spec.model.props = props;
  } else if (mode === 'existing') {
    const same = projectModels(cx).filter((m) => m.name === String(asked.name ?? ''));
    const found = same.find((m) => m.ns === String(asked.ns ?? '')) ?? (same.length === 1 ? same[0] : undefined);
    if (!found) { cx.toast('The class ' + String(asked.name ?? '') + ' was not found in the project. Pick it again from the list.'); return; }
    spec.model.name = found.name;
    spec.model.ns = found.ns;
    spec.model.props = found.fields.filter((f) => validIdentifier(f.member)).map((f) => ({ name: f.member, type: f.type, readOnly: f.kind === 'readonly' }));
  }
  if (mode === 'new' && projectModels(cx).some((m) => m.name === spec.model.name)) {
    cx.toast(`A class named ${spec.model.name} already exists in the project.`);
    return;
  }
  const problem = specProblem(spec);
  if (problem) { cx.toast(problem); return; }
  const file = newViewFile(cx, folder, spec.name);
  if (!file) return;
  const modelDir = modelFolder && proj ? path.join(proj.dir, ...modelFolder.split('/')) : path.dirname(file);
  const modelFile = path.join(modelDir, spec.model.name + '.cs');
  if (mode === 'new' && cx.exists(modelFile)) { cx.toast(`${spec.model.name}.cs already exists.`); return; }
  if (mode === 'new') cx.write(modelFile, modelCs(spec));
  cx.write(file, controlAxaml(spec));
  cx.write(file + '.cs', csTemplate('UserControl', spec.ns, spec.name));
  cx.openDesigner(file);
}

