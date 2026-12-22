/**
 * The TypeScript backend: the DesignerBackend that runs in the extension's own process. It answers the protocol
 * (src/protocols) through createTsApi, and turns each message of the UI into a call of it through the routes
 * (src/protocols/routes).
 */
import type { Api } from '../../../protocols';
import { ROUTES } from '../../../protocols/routes';
import type { Route } from '../../../protocols/routes/types';
import type { BackendMessage, DesignerBackend, Effect, Session, Snapshot, SnapshotType } from '../Protocol/backend';
import { BackendEnv, ProjectCache, Workspace } from './context';
import { createTsApi } from './tsApi';

/** The requests this backend answers, at run time. */
export const BACKEND_TYPES = Object.keys(ROUTES);

export class TsBackend implements DesignerBackend {
  /** The protocol, answered in this process. A C# process would answer the same interface. */
  readonly api: Api;

  constructor(options: { iconsFile?: string } = {}) {
    const env: BackendEnv = { ws: new Workspace(), cache: new ProjectCache(), iconsFile: options.iconsFile };
    this.api = createTsApi(env);
  }

  syncDocument(file: string, text: string | null): void {
    if (text === null) void this.api.documents.remove({ file });
    else void this.api.documents.set({ file, text });
  }

  async handle(session: Session, message: BackendMessage): Promise<Effect[]> {
    const route = ROUTES[message.type] as Route<typeof message.type> | undefined;
    return route ? route(this.api, session, message as never) : [];
  }

  async snapshot<K extends SnapshotType>(session: Session, type: K): Promise<Snapshot<K>> {
    const body = await (this.api.state[type] as (p: { session: Session }) => Promise<object>)({ session });
    return { type, ...body } as unknown as Snapshot<K>;
  }

  async dataTypeKey(session: Session): Promise<string> {
    return this.api.state.dataTypeKey({ session });
  }
}
