/** Components of the protocol (src/protocols/components.ts), answered by the TypeScript backend. */
import type { ApiEffect, Done, Rejected } from '../../../protocols/common';
import { done, rejected } from '../../../protocols/common';
import type { ComponentsApi } from '../../../protocols/components';
import { Ctx } from '../../Common/Backend/context';
import type { BackendEnv } from '../../Common/Backend/context';
import { addState, makeComponentClass, recordChange, removeState } from './index';

/** What a request did: a lone toast means it was refused, anything else is its effects. */
function settle(cx: Ctx): Done | Rejected {
  const out = cx.out as ApiEffect[];
  return out.length === 1 && out[0].kind === 'toast' ? rejected(out[0].message) : done(...out);
}

export function createComponentsApi(env: BackendEnv): ComponentsApi {
  return {
    async record({ session, ...p }) {
      const cx = new Ctx(env, session);
      recordChange(cx, p);
      return settle(cx);
    },
    async makeClass({ session, ...p }) {
      const cx = new Ctx(env, session);
      const open = makeComponentClass(cx, p);
      const out = cx.out as ApiEffect[];
      return open ? { kind: 'classOpened', effects: out, open } : rejected((out[0] as { message: string }).message);
    },
    async addState({ session, ...p }) {
      const cx = new Ctx(env, session);
      const pc = addState(cx, p);
      const out = cx.out as ApiEffect[];
      return pc !== undefined ? { kind: 'stateAdded', effects: out, pc } : rejected((out[0] as { message: string }).message);
    },
    async removeState({ session, ...p }) {
      const cx = new Ctx(env, session);
      removeState(cx, p);
      return settle(cx);
    },
  };
}
