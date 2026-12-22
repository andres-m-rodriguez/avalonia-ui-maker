/** Generators of the protocol (src/protocols/generators.ts), answered by the TypeScript backend. */
import type { GeneratorsApi } from '../../../protocols/generators';
import { addControlClass } from '../../ClassStudio/Backend';
import { finish } from '../../CodeBehind/Backend/api';
import { addModelClass } from '../../CodeBehind/Backend';
import { BackendEnv, Ctx } from '../../Common/Backend/context';
import { createForm, formModels } from '../../Forms/Backend';
import { iconRows } from '../../Icons/Backend';
import { createItemTemplate, openTemplate } from '../../ItemTemplates/Backend';
import { createControl } from './index';

export function createGeneratorsApi(env: BackendEnv): GeneratorsApi {
  return {
    async loadFormModels(p) {
      return { items: formModels(new Ctx(env, p.session)) };
    },
    async createForm(p) {
      const cx = new Ctx(env, p.session);
      createForm(cx, p);
      return finish(cx, cx.out.length > 0 && cx.out[0].kind !== 'toast');
    },
    async createControl(p) {
      const cx = new Ctx(env, p.session);
      createControl(cx, p);
      return finish(cx, cx.out.length > 0 && cx.out[0].kind !== 'toast');
    },
    async createModelClass(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, addModelClass(cx, p));
    },
    async addControlClass(p) {
      const cx = new Ctx(env, p.session);
      return finish(cx, addControlClass(cx, p));
    },
    async createItemTemplate(p) {
      const cx = new Ctx(env, p.session);
      const ok = createItemTemplate(cx, String(p.path ?? ''), String(p.itemType ?? ''), p.prop, p.control);
      if (p.edit) openTemplate(cx, String(p.path ?? ''));
      return finish(cx, ok);
    },
    async loadIcons(p) {
      return { items: iconRows(new Ctx(env, p.session)) };
    },
  };
}
