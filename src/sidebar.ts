import * as path from 'path';
import * as vscode from 'vscode';
import { DotnetTools } from './dotnetTools';
import { ProjectInfo, ProjectState, classifyAxaml, listFiles, readProject } from './projectInfo';

type NodeKind = 'group' | 'action' | 'file' | 'recent' | 'info';

export class SideItem extends vscode.TreeItem {
  constructor(
    label: string,
    public readonly kind: NodeKind,
    collapsible: vscode.TreeItemCollapsibleState = vscode.TreeItemCollapsibleState.None,
    public readonly data?: { file?: string; group?: string; csproj?: string; view?: 'Window' | 'UserControl' }
  ) {
    super(label, collapsible);
  }
}

const FILE_GROUPS: { id: string; label: string; match: (n: string) => boolean }[] = [
  { id: 'code', label: 'Code', match: (n) => /\.(cs|fs|vb)$/i.test(n) && !/\.axaml\.cs$/i.test(n) },
  { id: 'images', label: 'Images & Icons', match: (n) => /\.(png|jpe?g|gif|bmp|ico|svg|webp)$/i.test(n) },
  { id: 'styles', label: 'Styles & Resources', match: (n) => /\.axaml$/i.test(n) },
  { id: 'data', label: 'Data & Config', match: (n) => /\.(json|xml|config|resx|ya?ml|txt|md|manifest)$/i.test(n) },
  { id: 'project', label: 'Project & Solution', match: (n) => /\.(csproj|sln|slnx|props|targets)$/i.test(n) },
];

export class SidebarProvider implements vscode.TreeDataProvider<SideItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<SideItem | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly state: ProjectState, private readonly tools: DotnetTools) {}

  refresh(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this._onDidChangeTreeData.fire(undefined), 150);
  }

  getTreeItem(e: SideItem): vscode.TreeItem {
    return e;
  }

  getChildren(e?: SideItem): SideItem[] {
    if (!e) return this.roots();
    if (e.kind !== 'group') return [];
    const proj = this.state.resolve();
    switch (e.data?.group) {
      case 'actions':
        return this.actions(proj);
      case 'recent':
        return this.recent();
      case 'windows':
        return proj ? this.views(proj, 'Window') : [];
      case 'controls':
        return proj ? this.views(proj, 'UserControl') : [];
      case 'files':
        return proj ? this.fileGroups() : [];
      default:
        if (e.data?.group?.startsWith('files:') && proj) return this.filesIn(proj, e.data.group.slice(6));
        return [];
    }
  }

  // ------------------------------------------------------------------ builders

  private group(label: string, id: string, state = vscode.TreeItemCollapsibleState.Expanded, ctx?: string): SideItem {
    const g = new SideItem(label, 'group', state, { group: id });
    g.contextValue = ctx ?? 'group';
    return g;
  }

  private roots(): SideItem[] {
    const proj = this.state.resolve();
    const out: SideItem[] = [this.group('Actions', 'actions')];
    if (this.state.recent.length) out.push(this.group('Recent Projects', 'recent', vscode.TreeItemCollapsibleState.Collapsed));
    if (!proj) {
      const hint = new SideItem('No project selected', 'info');
      hint.description = 'Open a folder with a .csproj or create one';
      hint.iconPath = new vscode.ThemeIcon('info');
      out.push(hint);
      return out;
    }
    out.push(this.group('AXAML Windows', 'windows', vscode.TreeItemCollapsibleState.Expanded, 'windowsGroup'));
    out.push(this.group('AXAML User Controls', 'controls', vscode.TreeItemCollapsibleState.Expanded, 'controlsGroup'));
    out.push(this.group('Project Files', 'files', vscode.TreeItemCollapsibleState.Collapsed));
    return out;
  }

  private action(label: string, command: string, icon: string, description?: string, tooltip?: string): SideItem {
    const a = new SideItem(label, 'action');
    a.command = { command, title: label };
    a.iconPath = new vscode.ThemeIcon(icon);
    if (description) a.description = description;
    if (tooltip) a.tooltip = tooltip;
    return a;
  }

  private actions(proj: ProjectInfo | undefined): SideItem[] {
    const out: SideItem[] = [];
    const wf = this.action(proj ? proj.name : 'Working Folder: none', 'avaloniamaker.setWorkingProject', 'root-folder', proj ? describeProject(proj) : 'click to choose', 'The working project. Build, Run, Debug and Release act on this project. It follows the file you are editing.');
    out.push(wf);
    out.push(this.action('New Project', 'avaloniamaker.newProject', 'new-folder'));
    out.push(this.action('Open Project', 'avaloniamaker.openProject', 'folder-opened'));
    out.push(this.action('Create Component', 'avaloniamaker.createComponent', 'symbol-misc', 'work in progress', 'A reusable part: put controls in it, give them classes of their own and record its states. Work in progress.'));
    out.push(this.action('Build', 'avaloniamaker.build', 'tools'));
    if (this.tools.isRunning) out.push(this.action('Stop', 'avaloniamaker.stop', 'debug-stop', 'running'));
    else out.push(this.action('Run', 'avaloniamaker.run', 'play'));
    out.push(this.action('Debug', 'avaloniamaker.debug', 'debug-alt'));
    out.push(this.action('Release', 'avaloniamaker.release', 'package', 'publish'));
    return out;
  }

  private recent(): SideItem[] {
    return this.state.recent.map((f) => {
      const info = readProject(f);
      const it = new SideItem(path.basename(f, '.csproj'), 'recent', vscode.TreeItemCollapsibleState.None, { csproj: f });
      it.description = info ? describeProject(info) : 'missing';
      it.tooltip = f;
      it.iconPath = new vscode.ThemeIcon('project');
      it.contextValue = 'recent';
      it.command = { command: 'avaloniamaker.setWorkingProject', title: 'Set Working Project', arguments: [f] };
      return it;
    });
  }

  private views(proj: ProjectInfo, view: 'Window' | 'UserControl'): SideItem[] {
    const files = listFiles(proj.dir, (n) => n.toLowerCase().endsWith('.axaml'));
    const out: SideItem[] = [];
    for (const f of files) {
      const info = classifyAxaml(f);
      if (!info.designable || info.kind !== view) continue;
      const it = new SideItem(path.basename(f, '.axaml'), 'file', vscode.TreeItemCollapsibleState.None, { file: f, view });
      it.description = path.relative(proj.dir, path.dirname(f)).replace(/\\/g, '/') || undefined;
      it.resourceUri = vscode.Uri.file(f);
      it.iconPath = new vscode.ThemeIcon(view === 'Window' ? 'window' : 'symbol-class');
      it.contextValue = 'view';
      it.command = { command: 'vscode.openWith', title: 'Open in Designer', arguments: [vscode.Uri.file(f), 'avaloniamaker.designer'] };
      out.push(it);
    }
    if (!out.length) {
      const none = new SideItem(view === 'Window' ? 'No windows yet' : 'No user controls yet', 'info');
      none.iconPath = new vscode.ThemeIcon('circle-slash');
      out.push(none);
    }
    return out;
  }

  private fileGroups(): SideItem[] {
    return FILE_GROUPS.map((g) => this.group(g.label, `files:${g.id}`, vscode.TreeItemCollapsibleState.Collapsed));
  }

  private filesIn(proj: ProjectInfo, groupId: string): SideItem[] {
    const g = FILE_GROUPS.find((x) => x.id === groupId);
    if (!g) return [];
    const files = listFiles(proj.dir, (n) => g.match(n));
    return files
      .filter((f) => !(groupId === 'styles' && classifyAxaml(f).designable))
      .map((f) => {
        const it = new SideItem(path.basename(f), 'file', vscode.TreeItemCollapsibleState.None, { file: f });
        it.resourceUri = vscode.Uri.file(f);
        it.description = path.relative(proj.dir, path.dirname(f)).replace(/\\/g, '/') || undefined;
        it.command = { command: 'vscode.open', title: 'Open', arguments: [vscode.Uri.file(f)] };
        it.contextValue = 'file';
        return it;
      });
  }
}

function describeProject(p: ProjectInfo): string {
  const kind = p.isAvalonia ? 'Avalonia' : '.NET';
  return `${kind}${p.tfms.length ? ' · ' + p.tfms.join(', ') : ''}`;
}
