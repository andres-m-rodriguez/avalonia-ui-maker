/** The documents and state parts of the protocol, answered by the TypeScript backend. */
import * as path from 'path';
import { buildWebviewCatalog } from '../../../axaml/catalog';
import { projectFolders } from '../../../folders';
import { listSystemFonts } from '../../../systemFonts';
import type { DocumentsApi } from '../../../protocols/documents';
import type { StateApi } from '../../../protocols/state';
import { projectClassList } from '../../CodeBehind/Backend';
import { docMessage } from '../../Designer/Backend';
import { projectFonts } from '../../Fonts/Backend';
import { listItemTypesMessage } from '../../ListResources/Backend';
import { controlTrees, listPages, projectControls } from '../../Pages/Backend';
import { resourcesFor } from '../../Resources/Backend';
import { dataTypeKey, sessionBindables } from '../Bindings/bindables';
import { readProject } from '../Project/projectFiles';
import { rootNamespace } from '../Project/views';
import { PROTOCOL_VERSION } from '../Protocol/messages';
import { BackendEnv, Ctx } from './context';

export function createDocumentsApi(env: BackendEnv): DocumentsApi {
  return {
    set: async (p) => { env.ws.sync(p.file, p.text); },
    remove: async (p) => { env.ws.sync(p.file, null); },
  };
}

export function createStateApi(env: BackendEnv): StateApi {
  const cx = (p: { session: Ctx['session'] }) => new Ctx(env, p.session);
  return {
    init: async (p) => ({ protocol: PROTOCOL_VERSION, catalog: buildWebviewCatalog(), gridSize: p.session.config.gridSize }),
    doc: async (p) => docMessage(cx(p)),
    bindables: async (p) => ({ info: sessionBindables(cx(p)) }),
    listItemTypes: async (p) => listItemTypesMessage(cx(p)),
    resources: async (p) => ({ items: resourcesFor(cx(p)) }),
    projectFonts: async (p) => ({ items: projectFonts(cx(p)) }),
    projectFolders: async (p) => {
      const cp = cx(p).csproj();
      if (!cp) return { items: [''], root: '' };
      return { items: projectFolders(path.dirname(cp)), root: rootNamespace(readProject(cp) ?? ({ name: path.basename(cp, '.csproj'), csproj: cp } as never)) };
    },
    projectClasses: async (p) => ({ items: projectClassList(cx(p)) }),
    pages: async (p) => {
      const c = cx(p);
      const cp = c.csproj();
      return { current: c.file, items: listPages(c), project: cp ? path.basename(cp, '.csproj') : '' };
    },
    projectControls: async (p) => ({ items: projectControls(cx(p)), trees: controlTrees(cx(p)) }),
    systemFonts: async () => ({ items: await listSystemFonts() }),
    dataTypeKey: async (p) => dataTypeKey(cx(p)),
  };
}
