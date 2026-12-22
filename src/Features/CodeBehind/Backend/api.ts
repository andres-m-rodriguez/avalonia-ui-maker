/** Code of the protocol (src/protocols/code.ts), answered by the TypeScript backend. */
import type { ApiEffect, Done, Rejected } from '../../../protocols/common';
import { done, rejected } from '../../../protocols/common';
import type { CodeApi } from '../../../protocols/code';
import { BackendEnv, Ctx } from '../../Common/Backend/context';
import { addAvaloniaProperty, addCommand, addModelClass, addProperty, exposeProperty, removeMember, renameMember } from './index';

/** The result of a request that ran on `cx`: the effects it made, or its refusal when all it made was a toast. */
export function finish(cx: Ctx, ok: boolean): Done | Rejected {
  const only = cx.out[0];
  if (!ok && cx.out.length === 1 && only.kind === 'toast') return rejected(only.message);
  return done(...(cx.out as ApiEffect[]));
}

export function createCodeApi(env: BackendEnv): CodeApi {
  return {
    async renameMember(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, renameMember(cx, String(p.from ?? ''), String(p.to ?? '')));
    },
    async removeMember(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, removeMember(cx, String(p.name ?? '')));
    },
    async addProperty(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, addProperty(cx, String(p.name ?? ''), String(p.valueType ?? '')));
    },
    async addStyledProperty(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, addAvaloniaProperty(cx, String(p.name ?? ''), String(p.valueType ?? ''), 'styled', p.twoWay !== false));
    },
    async addAttachedProperty(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, addAvaloniaProperty(cx, String(p.name ?? ''), String(p.valueType ?? ''), 'attached'));
    },
    async exposeProperty(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, exposeProperty(cx, String(p.path ?? ''), String(p.prop ?? ''), String(p.name ?? ''), String(p.valueType ?? ''), p.twoWay !== false));
    },
    async addCommand(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, addCommand(cx, String(p.name ?? '')));
    },
  };
}
