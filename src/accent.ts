import { execFileSync } from 'child_process';

/**
 * Turns `reg query` output for a REG_DWORD into a hex color.
 * Windows stores the accent as 0xAABBGGRR, so the bytes are read in reverse.
 * Example line: "    AccentColor    REG_DWORD    0xffc14da9" gives "#a94dc1".
 */
export function parseAccentDword(output: string): string | undefined {
  const m = /REG_DWORD\s+0x([0-9a-f]{1,8})/i.exec(output);
  if (!m) return undefined;
  const v = parseInt(m[1], 16);
  const r = v & 0xff;
  const g = (v >> 8) & 0xff;
  const b = (v >> 16) & 0xff;
  return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
}

/** The Windows accent color chosen in Settings, or undefined on other systems or when it cannot be read. */
export function windowsAccent(platform: string = process.platform): string | undefined {
  if (platform !== 'win32') return undefined;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\DWM', '/v', 'AccentColor'], {
      encoding: 'utf8',
      timeout: 2000,
      windowsHide: true,
    });
    return parseAccentDword(out);
  } catch {
    return undefined;
  }
}
