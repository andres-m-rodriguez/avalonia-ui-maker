import { outcome, rest } from '../render';
import type { Routes } from './types';

export const designerRoutes: Routes = {
  ops: async (api, session, m) => outcome(m, await api.designer.ops({ session, ...rest(m) })),
  setSizeProps: async (api, session, m) => outcome(m, await api.designer.setSizeProps({ session, ...rest(m) })),
  setGradient: async (api, session, m) => outcome(m, await api.designer.setGradient({ session, ...rest(m) })),
  setGridTracks: async (api, session, m) => outcome(m, await api.designer.setGridTracks({ session, ...rest(m) })),
  setDataContext: async (api, session, m) => outcome(m, await api.designer.setDataContext({ session, ...rest(m) })),
  setDesignData: async (api, session, m) => outcome(m, await api.designer.setDesignData({ session, ...rest(m) })),
  setItemType: async (api, session, m) => outcome(m, await api.designer.setItemType({ session, ...rest(m) })),
  retypeTemplate: async (api, session, m) => outcome(m, await api.designer.retypeTemplate({ session, ...rest(m) })),
  openTemplate: async (api, session, m) => outcome(m, await api.designer.openTemplate({ session, ...rest(m) })),
  setStateStyle: async (api, session, m) => outcome(m, await api.designer.setStateStyle({ session, ...rest(m) })),
  wireEvent: async (api, session, m) => outcome(m, await api.designer.wireEvent({ session, ...rest(m) })),
  copy: async (api, session, m) => {
    const r = await api.designer.copy({ session, ...rest(m) });
    return r.kind === 'cut' ? [...r.effects, { kind: 'post', message: { type: 'selectPath', paths: [] } }] : outcome(m, r);
  },
  pasteText: async (api, session, m) => outcome(m, await api.designer.pasteText({ session, ...rest(m) })),
  goToCode: async (api, session, m) => outcome(m, await api.designer.goToCode({ session, ...rest(m) })),
  importImage: async (api, session, m) => outcome(m, await api.designer.importImage({ session, ...rest(m) })),
  importFonts: async (api, session, m) => {
    const r = await api.designer.importFonts({ session, ...rest(m) });
    return r.kind === 'fontsImported' ? [...r.effects, { kind: 'post', message: { type: 'fontImported', items: r.items } }] : outcome(m, r);
  },
};
