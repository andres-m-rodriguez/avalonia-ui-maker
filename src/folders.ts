import * as fs from 'fs';
import * as path from 'path';

const IGNORED = new Set(['bin', 'obj', 'node_modules', 'packages', 'out', 'Properties']);

/** The folders of a project (relative, with /), for pickers: the project folder itself is the empty string. */
export function projectFolders(dir: string, maxDepth = 4): string[] {
  const out: string[] = [''];
  const visit = (d: string, rel: string, depth: number) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || IGNORED.has(e.name) || e.name.startsWith('.')) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      out.push(r);
      if (depth < maxDepth) visit(path.join(d, e.name), r, depth + 1);
    }
  };
  visit(dir, '', 1);
  return out.sort((a, b) => a.localeCompare(b));
}

/** What is wrong with a folder path typed by the user (such as Models/Navigation), or an empty string. */
export function folderProblem(folder: string): string {
  if (!folder) return '';
  const segs = folder.split('/');
  if (segs.length > 6) return 'Use at most 6 folder levels.';
  for (const s of segs) {
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(s)) return '"' + s + '" is not a folder name. Use letters, digits and underscores, such as Navigation.';
    if (/^(bin|obj|node_modules|Properties)$/i.test(s)) return s + ' is a build folder. Pick another name.';
  }
  return '';
}

/** The namespace .NET gives a file in the folder: the root namespace plus one part per folder. */
export function folderNamespace(rootNs: string, folder: string): string {
  if (!folder) return rootNs;
  const parts = folder.split('/').map((s) => s.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1'));
  return rootNs + '.' + parts.join('.');
}

/** The absolute folder inside the project, created when missing. Refuses a path that leaves the project. */
export function ensureFolder(projectDir: string, folder: string): string | undefined {
  if (folderProblem(folder)) return undefined;
  const abs = path.join(projectDir, ...(folder ? folder.split('/') : []));
  if (path.relative(projectDir, abs).startsWith('..')) return undefined;
  fs.mkdirSync(abs, { recursive: true });
  return abs;
}
