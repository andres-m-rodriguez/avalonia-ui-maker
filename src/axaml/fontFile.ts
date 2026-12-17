/**
 * Reads the family name a TrueType or OpenType font file declares, the name Avalonia matches after the # in
 * avares://Assembly/Assets/Fonts#Family. Pure: takes the file's bytes.
 */

/** The family name in the font's name table: the typographic family (ID 16) when present, else the family (ID 1). */
export function fontFamilyName(buf: Uint8Array): string | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u16 = (o: number) => view.getUint16(o, false);
  const u32 = (o: number) => view.getUint32(o, false);
  try {
    if (buf.length < 12) return null;
    const sfnt = u32(0);
    // 0x00010000 TrueType, 'OTTO' OpenType with CFF, 'true' old Apple TrueType; a collection (ttcf) is not read
    if (sfnt !== 0x00010000 && sfnt !== 0x4f54544f && sfnt !== 0x74727565) return null;
    const numTables = u16(4);
    let nameOffset = -1;
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      if (rec + 16 > buf.length) return null;
      const tag = String.fromCharCode(buf[rec], buf[rec + 1], buf[rec + 2], buf[rec + 3]);
      if (tag === 'name') { nameOffset = u32(rec + 8); break; }
    }
    if (nameOffset < 0 || nameOffset + 6 > buf.length) return null;
    const count = u16(nameOffset + 2);
    const strings = nameOffset + u16(nameOffset + 4);
    const found: Record<number, { score: number; text: string }> = {};
    for (let i = 0; i < count; i++) {
      const r = nameOffset + 6 + i * 12;
      if (r + 12 > buf.length) break;
      const platform = u16(r), encoding = u16(r + 2), language = u16(r + 4), id = u16(r + 6), len = u16(r + 8), off = u16(r + 10);
      if (id !== 1 && id !== 16) continue;
      const start = strings + off;
      if (start + len > buf.length) continue;
      let text = '';
      if (platform === 3 || platform === 0) {
        // Windows and Unicode names are UTF-16 big endian
        for (let k = 0; k + 1 < len; k += 2) text += String.fromCharCode(u16(start + k));
      } else if (platform === 1 && encoding === 0) {
        for (let k = 0; k < len; k++) text += String.fromCharCode(buf[start + k]);
      } else continue;
      text = text.replace(/\0/g, '').trim();
      if (!text) continue;
      // English Windows names first, then any Windows name, then the rest
      const score = platform === 3 ? (language === 0x409 ? 3 : 2) : 1;
      if (!found[id] || found[id].score < score) found[id] = { score, text };
    }
    return (found[16] ?? found[1])?.text ?? null;
  } catch {
    return null;
  }
}

/** A font value a resource can hold: family names, comma separated, or an avares:// font with #Family. */
export const FONT_VALUE = /^[\w ,#:/.\-+']{1,300}$/;
