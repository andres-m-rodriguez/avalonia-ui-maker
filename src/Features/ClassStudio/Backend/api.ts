/** Styles of the protocol (src/protocols/styles.ts), answered by the TypeScript backend. */
import type { StylesApi } from '../../../protocols/styles';
import { Ctx } from '../../Common/Backend/context';
import type { BackendEnv } from '../../Common/Backend/context';
import { finish } from '../../CodeBehind/Backend/api';
import { editStyleResult, moveToClass, removeStyleClass, renameClass } from './index';
import { reorderStyle } from './reorder';

export function createStylesApi(env: BackendEnv): StylesApi {
  return {
    editStyle: async (p) => editStyleResult(new Ctx(env, p.session), p),
    removeStyleClass: async (p) => removeStyleClass(new Ctx(env, p.session), p),
    renameClass: async (p) => renameClass(new Ctx(env, p.session), p),
    moveToClass: async (p) => moveToClass(new Ctx(env, p.session), p),
    reorderStyle: async (p) => { const cx = new Ctx(env, p.session); return finish(cx, reorderStyle(cx, p)); },
  };
}
