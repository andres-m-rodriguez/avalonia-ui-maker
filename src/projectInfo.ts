import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { parseAxaml, getAttr, localName } from './axaml/parser';

export interface ProjectInfo {
  csproj: string;
  dir: string;
  name: string;
  tfms: string[];
  outputType: string;
  assemblyName: string;
  nullable: boolean;
  avaloniaVersion?: string;
  isAvalonia: boolean;
  isWinExe: boolean;
}

const IGNORED_DIRS = new Set(['bin', 'obj', 'node_modules', '.git', '.vs', '.vscode', 'packages', '.idea', 'out']);

export function readProject(csproj: string): ProjectInfo | undefined {
  let text: string;
  try {
    text = fs.readFileSync(csproj, 'utf8');
  } catch {
    return undefined;
  }
  const tag = (name: string) => {
    const m = new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, 'i').exec(text);
    return m ? m[1] : undefined;
  };
  const tfm = tag('TargetFramework');
  const tfms = (tag('TargetFrameworks') ?? tfm ?? '').split(';').map((s) => s.trim()).filter(Boolean);
  const name = path.basename(csproj, path.extname(csproj));
  const outputType = tag('OutputType') ?? 'Library';
  const avalonia = /<PackageReference\s+Include="Avalonia"[^>]*Version="([^"]+)"/i.exec(text) ?? /<PackageReference\s+Include="Avalonia"[^>]*>\s*<Version>([^<]+)</i.exec(text);
  const anyAvalonia = /Include="Avalonia(\.[\w.]+)?"/i.test(text);
  return {
    csproj,
    dir: path.dirname(csproj),
    name,
    tfms,
    outputType,
    assemblyName: tag('AssemblyName') ?? name,
    nullable: /<Nullable>\s*enable\s*<\/Nullable>/i.test(text),
    avaloniaVersion: avalonia?.[1],
    isAvalonia: anyAvalonia || /Avalonia/i.test(text),
    isWinExe: /^winexe$/i.test(outputType),
  };
}

/** Nearest .csproj in the directory of the file or any parent. */
export function findProjectFor(filePath: string): string | undefined {
  let dir = path.dirname(filePath);
  for (let i = 0; i < 12; i++) {
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return undefined;
    }
    const cs = entries.filter((e) => e.toLowerCase().endsWith('.csproj'));
    if (cs.length) return path.join(dir, cs[0]);
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** All .csproj files under a folder (bounded depth, build output skipped). */
export function findProjectsIn(root: string, maxDepth = 5): string[] {
  const out: string[] = [];
  const visit = (dir: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isFile() && e.name.toLowerCase().endsWith('.csproj')) out.push(path.join(dir, e.name));
      else if (e.isDirectory() && depth < maxDepth && !IGNORED_DIRS.has(e.name) && !e.name.startsWith('.')) visit(path.join(dir, e.name), depth + 1);
    }
  };
  visit(root, 0);
  return out;
}

export interface AxamlFileInfo {
  file: string;
  kind: 'Window' | 'UserControl' | 'Page' | 'Application' | 'Styles' | 'ResourceDictionary' | 'Other';
  xClass?: string;
  /** The class named by x:DataType on the root, without its prefix. */
  dataType?: string;
  designable: boolean;
}

export function classifyAxaml(file: string, text?: string): AxamlFileInfo {
  let src = text;
  if (src === undefined) {
    try {
      src = fs.readFileSync(file, 'utf8');
    } catch {
      return { file, kind: 'Other', designable: false };
    }
  }
  const { root } = parseAxaml(src);
  if (!root) return { file, kind: 'Other', designable: false };
  const local = localName(root.name);
  const xClass = getAttr(root, 'x:Class')?.value;
  // the concrete Avalonia 12 pages are all listed as a Page
  const base = PAGE_ROOTS.has(local) ? 'Page' : local;
  const kind = (['Window', 'UserControl', 'Page', 'Application', 'Styles', 'ResourceDictionary'].includes(base) ? base : 'Other') as AxamlFileInfo['kind'];
  const designable = kind === 'Window' || kind === 'UserControl' || kind === 'Page' || (kind === 'Other' && !!xClass);
  const dt = getAttr(root, 'x:DataType')?.value;
  return { file, kind, xClass, dataType: dt ? dt.slice(dt.indexOf(':') + 1) : undefined, designable };
}

/** Avalonia 12 page types a view file can have as its root. */
const PAGE_ROOTS = new Set(['ContentPage', 'NavigationPage', 'TabbedPage', 'CarouselPage', 'DrawerPage']);

export function listFiles(dir: string, ext: (name: string) => boolean, maxDepth = 8): string[] {
  const out: string[] = [];
  const visit = (d: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (depth < maxDepth && !IGNORED_DIRS.has(e.name) && !e.name.startsWith('.')) visit(path.join(d, e.name), depth + 1);
      } else if (ext(e.name)) out.push(path.join(d, e.name));
    }
  };
  visit(dir, 0);
  return out.sort((a, b) => a.localeCompare(b));
}

// ------------------------------------------------------------ working project state

const WORKING_KEY = 'avaloniamaker.workingProject';
const RECENT_KEY = 'avaloniamaker.recentProjects';

export class ProjectState {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChange = this._onDidChange.event;

  constructor(private readonly ctx: vscode.ExtensionContext) {}

  get recent(): string[] {
    return (this.ctx.globalState.get<string[]>(RECENT_KEY) ?? []).filter((p) => fs.existsSync(p));
  }

  async remember(csproj: string): Promise<void> {
    const list = [csproj, ...this.recent.filter((p) => p !== csproj)].slice(0, 12);
    await this.ctx.globalState.update(RECENT_KEY, list);
  }

  async forget(csproj: string): Promise<void> {
    await this.ctx.globalState.update(RECENT_KEY, this.recent.filter((p) => p !== csproj));
    this._onDidChange.fire();
  }

  async setWorking(csproj: string): Promise<void> {
    await this.ctx.workspaceState.update(WORKING_KEY, csproj);
    await this.remember(csproj);
    this._onDidChange.fire();
  }

  /** The working project: follows the active file, then the stored choice, then a sole project in the workspace. */
  resolve(): ProjectInfo | undefined {
    const active = vscode.window.activeTextEditor?.document.uri;
    if (active && active.scheme === 'file') {
      const found = findProjectFor(active.fsPath);
      if (found) {
        const stored = this.ctx.workspaceState.get<string>(WORKING_KEY);
        if (stored !== found) void this.ctx.workspaceState.update(WORKING_KEY, found).then(() => this._onDidChange.fire());
        return readProject(found);
      }
    }
    const stored = this.ctx.workspaceState.get<string>(WORKING_KEY);
    if (stored && fs.existsSync(stored)) return readProject(stored);
    const folders = vscode.workspace.workspaceFolders ?? [];
    const all = folders.flatMap((f) => findProjectsIn(f.uri.fsPath));
    if (all.length === 1) return readProject(all[0]);
    return undefined;
  }

  allWorkspaceProjects(): string[] {
    const folders = vscode.workspace.workspaceFolders ?? [];
    return folders.flatMap((f) => findProjectsIn(f.uri.fsPath));
  }

  notifyChanged(): void {
    this._onDidChange.fire();
  }
}
