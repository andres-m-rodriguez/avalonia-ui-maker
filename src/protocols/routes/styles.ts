import { outcome, rest } from '../render';
import type { Routes } from './types';

export const stylesRoutes: Routes = {
  editStyle: async (api, session, m) => outcome(m, await api.styles.editStyle({ session, ...rest(m) })),
  removeStyleClass: async (api, session, m) => outcome(m, await api.styles.removeStyleClass({ session, ...rest(m) })),
  reorderStyle: async (api, session, m) => outcome(m, await api.styles.reorderStyle({ session, ...rest(m) })),
  moveToClass: async (api, session, m) => outcome(m, await api.styles.moveToClass({ session, ...rest(m) })),
  renameClass: async (api, session, m) => {
    const r = await api.styles.renameClass({ session, ...rest(m) });
    switch (r.kind) {
      case 'renamed':
        return r.effects;
      case 'unchanged':
        return [];
      case 'needsInput': {
        const { kind: _kind, ...ask } = r;
        return [{ kind: 'prompt', ...ask, then: { type: 'renameClass', control: m.control, cls: m.cls } }];
      }
      default:
        return [{ kind: 'toast', message: r.message }];
    }
  },
};
