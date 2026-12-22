/** Resources of the protocol (src/protocols/resources.ts), answered by the TypeScript backend. */
import type { ResourcesApi } from '../../../protocols/resources';
import { Ctx } from '../../Common/Backend/context';
import type { BackendEnv } from '../../Common/Backend/context';
import { fillListWithEnum, shareItems, useListResourceIn } from '../../ListResources/Backend';
import { addResource, addResources, deleteResource, renameResource, saveColorResource, setBrushToneIn, setResourceValueIn } from './index';

export function createResourcesApi(env: BackendEnv): ResourcesApi {
  const cx = (p: { session: Ctx['session'] }) => new Ctx(env, p.session);
  return {
    addResource: async (p) => addResource(cx(p), p),
    addResources: async (p) => addResources(cx(p), p),
    saveColorResource: async (p) => saveColorResource(cx(p), p),
    setBrushTone: async (p) => setBrushToneIn(cx(p), p),
    setResourceValue: async (p) => setResourceValueIn(cx(p), p),
    deleteResource: async (p) => deleteResource(cx(p), p),
    renameResource: async (p) => renameResource(cx(p), p),
    fillWithEnum: async (p) => fillListWithEnum(cx(p), p),
    shareListItems: async (p) => shareItems(cx(p), p),
    useListResource: async (p) => useListResourceIn(cx(p), p),
  };
}
