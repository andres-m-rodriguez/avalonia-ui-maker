import * as fs from 'fs';
import * as vscode from 'vscode';
import { ProjectInfo, findProjectFor, findProjectsIn, readProject } from './Features/Common/Project/projectFiles';

export * from './Features/Common/Project/projectFiles';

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
