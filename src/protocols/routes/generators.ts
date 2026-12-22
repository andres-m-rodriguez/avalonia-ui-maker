import { outcome, rest } from '../render';
import type { Routes } from './types';

export const generatorsRoutes: Routes = {
  loadFormModels: async (api, session) => [{ kind: 'post', message: { type: 'formModels', ...(await api.generators.loadFormModels({ session })) } }],
  createForm: async (api, session, m) => outcome(m, await api.generators.createForm({ session, ...rest(m) })),
  createControl: async (api, session, m) => outcome(m, await api.generators.createControl({ session, ...rest(m) })),
  createModelClass: async (api, session, m) => outcome(m, await api.generators.createModelClass({ session, ...rest(m) })),
  addControlClass: async (api, session, m) => outcome(m, await api.generators.addControlClass({ session, ...rest(m) })),
  createItemTemplate: async (api, session, m) => outcome(m, await api.generators.createItemTemplate({ session, ...rest(m) })),
  loadIcons: async (api, session) => [{ kind: 'post', message: { type: 'icons', ...(await api.generators.loadIcons({ session })) } }],
};
