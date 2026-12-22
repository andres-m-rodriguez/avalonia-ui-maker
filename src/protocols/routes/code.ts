import { outcome, rest } from '../render';
import type { Routes } from './types';

export const codeRoutes: Routes = {
  renameMember: async (api, session, m) => outcome(m, await api.code.renameMember({ session, ...rest(m) })),
  removeMember: async (api, session, m) => outcome(m, await api.code.removeMember({ session, ...rest(m) })),
  addProperty: async (api, session, m) => outcome(m, await api.code.addProperty({ session, ...rest(m) })),
  addStyledProperty: async (api, session, m) => outcome(m, await api.code.addStyledProperty({ session, ...rest(m) })),
  addAttachedProperty: async (api, session, m) => outcome(m, await api.code.addAttachedProperty({ session, ...rest(m) })),
  exposeProperty: async (api, session, m) => outcome(m, await api.code.exposeProperty({ session, ...rest(m) })),
  addCommand: async (api, session, m) => outcome(m, await api.code.addCommand({ session, ...rest(m) })),
};
