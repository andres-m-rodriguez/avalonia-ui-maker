/**
 * The TypeScript backend: the DesignerBackend that runs in the extension's own process. Each feature answers its
 * own requests (Features/<Feature>/Backend); this joins them and describes the session for the UI.
 */
import * as path from 'path';
import { buildWebviewCatalog } from '../../../axaml/catalog';
import { projectFolders } from '../../../folders';
import { listSystemFonts } from '../../../systemFonts';
import { classStudioHandlers } from '../../ClassStudio/Backend';
import { codeBehindHandlers, projectClassList } from '../../CodeBehind/Backend';
import { componentHandlers } from '../../Components/Backend';
import { createControlHandlers } from '../../CreateControl/Backend';
import { designDataHandlers } from '../../DesignData/Backend';
import { designerHandlers, docMessage } from '../../Designer/Backend';
import { fontHandlers, projectFonts } from '../../Fonts/Backend';
import { formHandlers } from '../../Forms/Backend';
import { gradientHandlers } from '../../Gradients/Backend';
import { gridTrackHandlers } from '../../GridTracks/Backend';
import { iconHandlers } from '../../Icons/Backend';
import { itemTemplateHandlers } from '../../ItemTemplates/Backend';
import { listItemTypesMessage, listResourceHandlers } from '../../ListResources/Backend';
import { controlTrees, listPages, projectControls } from '../../Pages/Backend';
import { propertiesHandlers } from '../../Properties/Backend';
import { resourceHandlers, resourcesFor } from '../../Resources/Backend';
import { responsiveHandlers } from '../../Responsive/Backend';
import { dataTypeKey, sessionBindables } from '../Bindings/bindables';
import { readProject } from '../Project/projectFiles';
import { rootNamespace } from '../Project/views';
import type { BackendMessage, DesignerBackend, Effect, Session, Snapshot, SnapshotType } from '../Protocol/backend';
import { PROTOCOL_VERSION } from '../Protocol/messages';
import { BackendEnv, Ctx, ProjectCache, Workspace } from './context';
import type { AllHandlers, Handler } from './handlers';

/** Every request, answered by the feature it belongs to. A request no feature answers fails to compile. */
const HANDLERS = {
  ...designerHandlers,
  ...codeBehindHandlers,
  ...componentHandlers,
  ...itemTemplateHandlers,
  ...designDataHandlers,
  ...gradientHandlers,
  ...gridTrackHandlers,
  ...responsiveHandlers,
  ...propertiesHandlers,
  ...resourceHandlers,
  ...classStudioHandlers,
  ...listResourceHandlers,
  ...formHandlers,
  ...createControlHandlers,
  ...fontHandlers,
  ...iconHandlers,
} as AllHandlers;

/** The requests this backend answers, at run time. */
export const BACKEND_TYPES = Object.keys(HANDLERS);

const SNAPSHOTS: { [K in SnapshotType]: (cx: Ctx) => Omit<Snapshot<K>, 'type'> | Promise<Omit<Snapshot<K>, 'type'>> } = {
  init: (cx) => ({ protocol: PROTOCOL_VERSION, catalog: buildWebviewCatalog(), gridSize: cx.config.gridSize }),
  doc: (cx) => docMessage(cx),
  bindables: (cx) => ({ info: sessionBindables(cx) }),
  listItemTypes: (cx) => listItemTypesMessage(cx),
  resources: (cx) => ({ items: resourcesFor(cx) }),
  projectFonts: (cx) => ({ items: projectFonts(cx) }),
  projectFolders: (cx) => {
    const cp = cx.csproj();
    if (!cp) return { items: [''], root: '' };
    return { items: projectFolders(path.dirname(cp)), root: rootNamespace(readProject(cp) ?? ({ name: path.basename(cp, '.csproj'), csproj: cp } as never)) };
  },
  projectClasses: (cx) => ({ items: projectClassList(cx) }),
  pages: (cx) => {
    const cp = cx.csproj();
    return { current: cx.file, items: listPages(cx), project: cp ? path.basename(cp, '.csproj') : '' };
  },
  projectControls: (cx) => ({ items: projectControls(cx), trees: controlTrees(cx) }),
  systemFonts: async () => ({ items: await listSystemFonts() }),
};

export class TsBackend implements DesignerBackend {
  private readonly env: BackendEnv;

  constructor(options: { iconsFile?: string } = {}) {
    this.env = { ws: new Workspace(), cache: new ProjectCache(), iconsFile: options.iconsFile };
  }

  syncDocument(file: string, text: string | null): void {
    this.env.ws.sync(file, text);
  }

  async handle(session: Session, message: BackendMessage): Promise<Effect[]> {
    const handler = HANDLERS[message.type] as Handler<typeof message.type> | undefined;
    if (!handler) return [];
    const cx = new Ctx(this.env, session);
    await handler(cx, message as never);
    return cx.out;
  }

  async snapshot<K extends SnapshotType>(session: Session, type: K): Promise<Snapshot<K>> {
    const body = await SNAPSHOTS[type](new Ctx(this.env, session));
    return { type, ...body } as Snapshot<K>;
  }

  async dataTypeKey(session: Session): Promise<string> {
    return dataTypeKey(new Ctx(this.env, session));
  }
}
