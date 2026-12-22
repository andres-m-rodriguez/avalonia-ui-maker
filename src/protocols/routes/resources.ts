import type { Effect } from '../../Features/Common/Protocol/backend';
import type { RenameResourceResult } from '../resources';
import { outcome, rest } from '../render';
import type { Routes } from './types';

/** A rename result as effects: the question comes back as a prompt that re-sends the message with the new key. */
function renamed(r: RenameResourceResult, key: string, source: string): Effect[] {
  switch (r.kind) {
    case 'renamed':
      return r.effects;
    case 'unchanged':
      return [];
    case 'needsInput': {
      const { kind: _kind, ...ask } = r;
      return [{ kind: 'prompt', ...ask, then: { type: 'renameResource', key, source } }];
    }
    default:
      return [{ kind: 'toast', message: r.message }];
  }
}

export const resourcesRoutes: Routes = {
  addResource: async (api, session, m) => outcome(m, await api.resources.addResource({ session, ...rest(m) })),
  addResources: async (api, session, m) => outcome(m, await api.resources.addResources({ session, ...rest(m) })),
  saveColorResource: async (api, session, m) => outcome(m, await api.resources.saveColorResource({ session, ...rest(m) })),
  setBrushTone: async (api, session, m) => outcome(m, await api.resources.setBrushTone({ session, ...rest(m) })),
  setResourceValue: async (api, session, m) => outcome(m, await api.resources.setResourceValue({ session, ...rest(m) })),
  deleteResource: async (api, session, m) => outcome(m, await api.resources.deleteResource({ session, ...rest(m) })),
  renameResource: async (api, session, m) => renamed(await api.resources.renameResource({ session, ...rest(m) }), String(m.key ?? '').trim(), String(m.source ?? '')),
  fillWithEnum: async (api, session, m) => outcome(m, await api.resources.fillWithEnum({ session, ...rest(m) })),
  shareListItems: async (api, session, m) => outcome(m, await api.resources.shareListItems({ session, ...rest(m) })),
  useListResource: async (api, session, m) => outcome(m, await api.resources.useListResource({ session, ...rest(m) })),
};
