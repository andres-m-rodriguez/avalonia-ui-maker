/** Fonts, backend side: the fonts the project ships, and font files imported into Assets/Fonts. */
import * as fs from 'fs';
import * as path from 'path';
import { fontFamilyName } from '../../../axaml/fontFile';
import type { Ctx } from '../../Common/Backend/context';
import type { Handlers } from '../../Common/Backend/handlers';
import { listFiles } from '../../Common/Project/projectFiles';
import type { ProjectFont } from '../../Common/Protocol/types';
import { ensureAssetsIncluded } from '../../Properties/Backend';

/**
 * The fonts in the project's files (.ttf, .otf), one entry per family: the value a FontFamily resource takes
 * (avares://Assembly/Folder#Family), and the font files (paths; the host turns them into URLs the UI can load).
 */
export function projectFonts(cx: Ctx): ProjectFont[] {
  const proj = cx.project();
  if (!proj) return [];
  const out = new Map<string, ProjectFont>();
  const files = listFiles(proj.dir, (n) => /\.(ttf|otf)$/i.test(n), 6).filter((f) => !/[\\/](bin|obj|node_modules)[\\/]/i.test(path.relative(proj.dir, f)));
  for (const f of files.slice(0, 200)) {
    let family: string | null = null;
    try { family = fontFamilyName(fs.readFileSync(f)); } catch { continue; }
    if (!family) continue;
    const folder = path.relative(proj.dir, path.dirname(f)).split(path.sep).join('/');
    const value = `avares://${proj.assemblyName}/${folder ? folder + '/' : ''}#${family}`.replace('/#', '#');
    const key = value.toLowerCase();
    const have = out.get(key) ?? { family, value, files: [] };
    have.files.push(f);
    out.set(key, have);
  }
  return [...out.values()].sort((a, b) => a.family.localeCompare(b.family));
}

export const fontHandlers: Handlers = {
  /** Copies the picked font files into Assets/Fonts (making sure Assets is an AvaloniaResource) and tells the dialog their values. */
  importFonts(cx, msg) {
    const proj = cx.project();
    if (!proj) { cx.toast('No .csproj found for this file, so the font cannot be imported.'); return; }
    const dir = path.join(proj.dir, 'Assets', 'Fonts');
    const families: { family: string; value: string }[] = [];
    const bad: string[] = [];
    for (const src of msg.files ?? []) {
      let family: string | null = null;
      try { family = fontFamilyName(fs.readFileSync(src)); } catch { family = null; }
      if (!family) { bad.push(path.basename(src)); continue; }
      const dest = path.join(dir, path.basename(src));
      if (!fs.existsSync(dest)) cx.copy(src, dest);
      const value = `avares://${proj.assemblyName}/Assets/Fonts#${family}`;
      if (!families.some((x) => x.value === value)) families.push({ family, value });
    }
    if (families.length) ensureAssetsIncluded(cx, proj.csproj);
    cx.post({ type: 'fontImported', items: families });
    cx.toast((families.length ? 'Imported ' + families.map((x) => x.family).join(', ') + ' into Assets/Fonts.' : 'No font was imported.') + (bad.length ? ' Could not read ' + bad.join(', ') + '.' : ''));
    cx.refresh('resources');
  },
};
