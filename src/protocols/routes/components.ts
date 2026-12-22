import { outcome, rest } from '../render';
import type { Routes } from './types';

export const componentsRoutes: Routes = {
  compRecord: async (api, session, m) => outcome(m, await api.components.record({ session, ...rest(m) })),
  compClass: async (api, session, m) => {
    const r = await api.components.makeClass({ session, ...rest(m) });
    return r.kind === 'classOpened' ? [...r.effects, { kind: 'post', message: { type: 'compOpenClass', ...r.open } }] : outcome(m, r);
  },
  compAddState: async (api, session, m) => {
    const r = await api.components.addState({ session, ...rest(m) });
    return r.kind === 'stateAdded' ? [...r.effects, { kind: 'post', message: { type: 'compStateAdded', pc: r.pc } }] : outcome(m, r);
  },
  compRemoveState: async (api, session, m) => outcome(m, await api.components.removeState({ session, ...rest(m) })),
};
