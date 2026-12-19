/**
 * Pages, backend side: the views of the project for the page bar, and the controls the project defines for the
 * toolbox (with the drawing of each UserControl, so a page shows them where they are used).
 */
import * as fs from 'fs';
import * as path from 'path';
import { shortClassName } from '../../../axaml/codeBehind';
import { WNode, toWebviewTree } from '../../../axaml/model';
import { parseAxaml } from '../../../axaml/parser';
import { ProjectControl, controlFromXClass, findCustomControls, mergeProjectControls, readControlProperties } from '../../../axaml/projectControls';
import type { Ctx } from '../../Common/Backend/context';
import { OWN_CS } from '../../Common/Bindings/bindables';
import { classifyAxaml, listFiles } from '../../Common/Project/projectFiles';
import type { PageInfo } from '../../Common/Protocol/types';

/** Every Window, UserControl and Page of the project that owns the file, for the designer's page bar. */
export function listPages(cx: Ctx): PageInfo[] {
  const csproj = cx.csproj();
  if (!csproj) return [{ file: cx.file, name: path.basename(cx.file, '.axaml'), kind: 'Window', rel: path.basename(cx.file) }];
  const dir = path.dirname(csproj);
  const out: PageInfo[] = [];
  for (const f of listFiles(dir, (n) => n.toLowerCase().endsWith('.axaml'))) {
    let mtime = 0;
    try {
      mtime = fs.statSync(f).mtimeMs;
    } catch {
      continue;
    }
    let c = cx.cache.pageKinds.get(f);
    if (!c || c.mtime !== mtime) {
      const info = classifyAxaml(f);
      c = { mtime, kind: info.kind, designable: info.designable, xClass: info.xClass, dataType: info.dataType };
      cx.cache.pageKinds.set(f, c);
    }
    if (!c.designable) continue;
    const shown = c.kind === 'Window' || c.kind === 'Page' ? c.kind : 'UserControl';
    out.push({ file: f, name: path.basename(f, '.axaml'), kind: shown, rel: path.relative(dir, f) });
  }
  return out;
}

/** The project's UserControls other than the open one. */
function otherControls(cx: Ctx): PageInfo[] {
  return listPages(cx).filter((pg) => pg.kind === 'UserControl' && path.resolve(pg.file) !== path.resolve(cx.file));
}

/** The drawing of every UserControl of the project by element name, so a page can show them where they are used. */
export function controlTrees(cx: Ctx): Record<string, WNode> {
  const out: Record<string, WNode> = {};
  if (!cx.csproj()) return out;
  for (const pg of otherControls(cx)) {
    const xClass = cx.cache.pageKinds.get(pg.file)?.xClass;
    if (!xClass) continue;
    let text = cx.ws.isOpen(pg.file) ? cx.read(pg.file) : undefined;
    try {
      if (text === undefined) text = fs.statSync(pg.file).size < 200_000 ? fs.readFileSync(pg.file, 'utf8') : '';
    } catch {
      continue;
    }
    const root = text ? parseAxaml(text).root : null;
    if (root) out[shortClassName(xClass)] = toWebviewTree(root);
  }
  return out;
}

/**
 * The controls this project defines, for the toolbox: its UserControls (from the x:Class of their AXAML, except
 * the page being designed) and C# classes that derive from an Avalonia control.
 */
export function projectControls(cx: Ctx): ProjectControl[] {
  const csproj = cx.csproj();
  if (!csproj) return [];
  const dir = path.dirname(csproj);
  const fromAxaml: ProjectControl[] = [];
  for (const pg of otherControls(cx)) {
    const known = cx.cache.pageKinds.get(pg.file);
    const c = controlFromXClass(known?.xClass, pg.rel, 'UserControl', known?.dataType);
    if (!c) continue;
    // its properties are registered in the code-behind file (Name.axaml.cs)
    const src = cx.read(pg.file + '.cs');
    const props = src && src.length < 400_000 ? readControlProperties(src, c.tag) : [];
    if (props.length) c.props = props;
    fromAxaml.push(c);
  }
  const fromCs: ProjectControl[] = [];
  for (const f of listFiles(dir, OWN_CS, 8).slice(0, 800)) {
    let mtime = 0;
    try {
      mtime = fs.statSync(f).mtimeMs;
    } catch {
      continue;
    }
    let c = cx.cache.csControls.get(f);
    if (!c || c.mtime !== mtime) {
      let items: ProjectControl[] = [];
      try {
        items = mtime > 0 && fs.statSync(f).size < 400_000 ? findCustomControls([{ file: path.relative(dir, f), text: fs.readFileSync(f, 'utf8') }]) : [];
      } catch {
        items = [];
      }
      c = { mtime, items };
      cx.cache.csControls.set(f, c);
    }
    fromCs.push(...c.items);
  }
  return mergeProjectControls(fromAxaml, fromCs);
}
