/** Designer of the protocol (src/protocols/designer.ts), answered by the TypeScript backend. */
import type { ApiEffect, Done, Rejected } from '../../../protocols/common';
import { done, rejected } from '../../../protocols/common';
import type { DesignerApi } from '../../../protocols/designer';
import { wireEvent } from '../../CodeBehind/Backend';
import { Ctx } from '../../Common/Backend/context';
import type { BackendEnv } from '../../Common/Backend/context';
import { setDataContext } from '../../DataContext/Backend';
import { setDesignData } from '../../DesignData/Backend';
import { importFonts } from '../../Fonts/Backend';
import { setGradient } from '../../Gradients/Backend';
import { cleanTracks, setGridTracks } from '../../GridTracks/Backend';
import { openTemplate, retypeTemplate } from '../../ItemTemplates/Backend';
import { importImage, setStateStyleOf } from '../../Properties/Backend';
import { setSizePropsOf } from '../../Responsive/Backend';
import { copyControls, goToCode, pasteText, runOps } from './index';

/** What a request did: a lone toast means it was refused, anything else is its effects. */
function settle(cx: Ctx): Done | Rejected {
  const out = cx.out as ApiEffect[];
  return out.length === 1 && out[0].kind === 'toast' ? rejected(out[0].message) : done(...out);
}

export function createDesignerApi(env: BackendEnv): DesignerApi {
  /** Runs a request in its own context and settles it. */
  const run = async (session: ConstructorParameters<typeof Ctx>[1], fn: (cx: Ctx) => void) => {
    const cx = new Ctx(env, session);
    fn(cx);
    return settle(cx);
  };
  return {
    ops: ({ session, ...p }) => run(session, (cx) => runOps(cx, p)),
    setSizeProps: ({ session, ...p }) => run(session, (cx) => setSizePropsOf(cx, p)),
    setGradient: ({ session, ...p }) => run(session, (cx) => setGradient(cx, Array.isArray(p.paths) ? p.paths.map(String) : [], String(p.prop ?? ''), String(p.xml ?? ''))),
    setGridTracks: ({ session, ...p }) => run(session, (cx) => { setGridTracks(cx, String(p.path ?? ''), p.prop, cleanTracks(p.tracks)); }),
    setDataContext: ({ session, ...p }) => run(session, (cx) => { setDataContext(cx, String(p.path ?? ''), typeof p.member === 'string' && p.member ? p.member : undefined); }),
    setDesignData: ({ session, ...p }) => run(session, (cx) => setDesignData(cx, String(p.path ?? ''), String(p.itemType ?? ''), p.values && typeof p.values === 'object' ? p.values : {})),
    setItemType: ({ session, ...p }) => run(session, (cx) => retypeTemplate(cx, String(p.path ?? ''), String(p.itemType ?? ''))),
    retypeTemplate: ({ session, ...p }) => run(session, (cx) => retypeTemplate(cx, cx.session.template ? cx.session.template.listPath : String(p.path ?? ''))),
    openTemplate: ({ session, ...p }) => run(session, (cx) => openTemplate(cx, String(p.path ?? ''))),
    setStateStyle: ({ session, ...p }) => run(session, (cx) => setStateStyleOf(cx, p)),
    wireEvent: ({ session, ...p }) => run(session, (cx) => wireEvent(cx, String(p.path ?? ''), String(p.event ?? ''), p.handler)),
    async copy({ session, ...p }) {
      const cx = new Ctx(env, session);
      const cut = copyControls(cx, p);
      return cut ? { kind: 'cut', effects: cx.out as ApiEffect[] } : done(...(cx.out as ApiEffect[]));
    },
    pasteText: ({ session, ...p }) => run(session, (cx) => pasteText(cx, p)),
    goToCode: ({ session, ...p }) => run(session, (cx) => goToCode(cx, p)),
    importImage: ({ session, ...p }) => run(session, (cx) => importImage(cx, p)),
    async importFonts({ session, ...p }) {
      const cx = new Ctx(env, session);
      const items = importFonts(cx, p);
      const out = cx.out as ApiEffect[];
      return items ? { kind: 'fontsImported', effects: out, items } : rejected((out[0] as { message: string }).message);
    },
  };
}
