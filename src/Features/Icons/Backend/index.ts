/** Icons, backend side: the icon set the picker browses. */
import * as fs from 'fs';
import type { Handlers } from '../../Common/Backend/handlers';

export const iconHandlers: Handlers = {
  /** [name, path data, aliases] rows, read once from the icons file. */
  loadIcons(cx) {
    if (!cx.cache.icons) {
      try {
        const rows = cx.env.iconsFile ? JSON.parse(fs.readFileSync(cx.env.iconsFile, 'utf8')) : [];
        cx.cache.icons = Array.isArray(rows) ? rows : [];
      } catch {
        cx.cache.icons = [];
      }
    }
    cx.post({ type: 'icons', items: cx.cache.icons });
  },
};
