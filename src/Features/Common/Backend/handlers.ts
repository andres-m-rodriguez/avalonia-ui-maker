/** Cleans a folder path typed by the person: forward slashes, no leading or trailing slash. */
export function cleanFolder(v: unknown): string {
  return String(v ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}
