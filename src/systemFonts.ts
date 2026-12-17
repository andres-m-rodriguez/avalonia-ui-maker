import { execFile } from 'child_process';

let cache: Promise<string[]> | undefined;

/** Family names from a command's output: one per line, "Family" or "Family,Alias" (fc-list), without duplicates. */
export function parseFontList(output: string): string[] {
  const seen = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const first = line.split(',')[0].trim();
    // names a font menu can use: no style suffixes of fc-list ("Arial:style=Bold") or blank lines
    const name = first.split(':')[0].trim();
    if (!name || name.startsWith('.') || name.length > 80) continue;
    const key = name.toLowerCase();
    if (!seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 20000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

/** The font families installed on this computer, read once and kept. Empty when the system cannot say. */
export function listSystemFonts(): Promise<string[]> {
  if (!cache) {
    cache = (async () => {
      if (process.platform === 'win32') {
        const out = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', 'Add-Type -AssemblyName System.Drawing; (New-Object System.Drawing.Text.InstalledFontCollection).Families | ForEach-Object { $_.Name }']);
        return parseFontList(out);
      }
      return parseFontList(await run('fc-list', [':', 'family']));
    })();
  }
  return cache;
}
