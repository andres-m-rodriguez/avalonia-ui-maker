/** Icons, backend side: the icon set the picker browses. */
import * as fs from 'fs';
import type { Ctx } from '../../Common/Backend/context';

/** [name, path data, aliases] rows, read once from the icons file. */
export function iconRows(cx: Ctx): unknown[] {
  if (!cx.cache.icons) {
    try {
      const rows = cx.env.iconsFile ? JSON.parse(fs.readFileSync(cx.env.iconsFile, 'utf8')) : [];
      cx.cache.icons = Array.isArray(rows) ? rows : [];
    } catch {
      cx.cache.icons = [];
    }
  }
  return cx.cache.icons;
}

