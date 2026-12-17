import { ControlSpec } from './axaml/controlGen';
import { FormSpec } from './axaml/formGen';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { DESIGNER_VIEW_TYPE, DesignerProvider } from './designerProvider';
import { DotnetTools, ViewKind, axamlTemplate, csTemplate } from './dotnetTools';
import { registerIntelliSense } from './intellisenseProvider';
import { ProjectState, findProjectsIn, readProject } from './projectInfo';
import { SideItem, SidebarProvider } from './sidebar';

export function activate(ctx: vscode.ExtensionContext) {
  const state = new ProjectState(ctx);
  const tools = new DotnetTools(state);
  ctx.subscriptions.push({ dispose: () => tools.dispose() });

  const provider = DesignerProvider.register(ctx);
  registerIntelliSense(ctx);

  const sidebar = new SidebarProvider(state, tools);
  ctx.subscriptions.push(vscode.window.createTreeView('avaloniamaker.sidebar', { treeDataProvider: sidebar, showCollapseAll: true }));

  // ------------------------------------------------------------------ status bar
  const mk = (text: string, command: string, tooltip: string, priority: number) => {
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, priority);
    item.text = text;
    item.command = command;
    item.tooltip = tooltip;
    ctx.subscriptions.push(item);
    return item;
  };
  const sbBuild = mk('$(tools) Build', 'avaloniamaker.build', 'Build the working project', 99);
  const sbRun = mk('$(play) Run', 'avaloniamaker.run', 'Build and run the working project', 98);
  const sbDebug = mk('$(debug-alt) Debug', 'avaloniamaker.debug', 'Build and debug the working project', 97);
  const sbRelease = mk('$(package) Release', 'avaloniamaker.release', 'Publish a Release build', 96);
  const updateStatus = () => {
    const p = state.resolve();
    const items = [sbBuild, sbRun, sbDebug, sbRelease];
    if (!p) {
      items.forEach((i) => i.hide());
      return;
    }
    sbBuild.tooltip = `Build ${p.name}`;
    if (tools.isRunning) {
      sbRun.text = '$(debug-stop) Stop';
      sbRun.command = 'avaloniamaker.stop';
      sbRun.tooltip = `Stop ${p.name}`;
      sbRun.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    } else {
      sbRun.text = '$(play) Run';
      sbRun.command = 'avaloniamaker.run';
      sbRun.tooltip = `Build and run ${p.name}`;
      sbRun.backgroundColor = undefined;
    }
    items.forEach((i) => i.show());
  };
  updateStatus();

  const refreshAll = () => {
    updateStatus();
    sidebar.refresh();
  };
  ctx.subscriptions.push(
    state.onDidChange(refreshAll),
    tools.onRunningChanged(refreshAll),
    vscode.window.onDidChangeActiveTextEditor(refreshAll),
    vscode.workspace.onDidChangeWorkspaceFolders(refreshAll)
  );
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{axaml,cs,csproj,png,jpg,ico,json}');
  ctx.subscriptions.push(watcher, watcher.onDidCreate(() => sidebar.refresh()), watcher.onDidDelete(() => sidebar.refresh()), watcher.onDidChange(() => sidebar.refresh()));

  // ------------------------------------------------------------------ helpers
  const axamlUriFrom = (arg?: unknown): vscode.Uri | undefined => {
    if (arg instanceof vscode.Uri) return arg;
    if (arg instanceof SideItem && arg.data?.file) return vscode.Uri.file(arg.data.file);
    const active = vscode.window.activeTextEditor?.document.uri;
    if (active && active.fsPath.toLowerCase().endsWith('.axaml')) return active;
    return DesignerProvider.lastActive;
  };

  const reg = (id: string, fn: (...args: any[]) => unknown) => ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));

  reg('avaloniamaker.newProject', () => tools.newProject());
  reg('avaloniamaker.installTemplates', () => tools.installTemplates());
  reg('avaloniamaker.build', () => tools.build());
  reg('avaloniamaker.run', () => tools.run());
  reg('avaloniamaker.stop', () => tools.stop());
  reg('avaloniamaker.debug', () => tools.debug());
  reg('avaloniamaker.release', () => tools.release());
  reg('avaloniamaker.addWindow', () => tools.addView('Window'));
  reg('avaloniamaker.addUserControl', () => tools.addView('UserControl'));
  reg('avaloniamaker.createComponent', (from?: unknown) => tools.createComponent(from instanceof vscode.Uri ? from : undefined));
  // used by the designer's page bar: the new page is created beside the page that asked and replaces it
  reg('avaloniamaker.addPage', (kind: ViewKind, from?: vscode.Uri) => tools.addView(kind, from));
  reg('avaloniamaker.createControl', (spec: ControlSpec, from?: vscode.Uri) => tools.createControlView(spec, from));
  reg('avaloniamaker.createForm', (spec: FormSpec, from?: vscode.Uri) => tools.createFormView(spec, from));
  reg('avaloniamaker.openPage', (target: vscode.Uri, from?: vscode.Uri) => provider.openPage(target, from));
  reg('avaloniamaker.refresh', () => refreshAll());

  reg('avaloniamaker.duplicateView', async (item?: SideItem | vscode.Uri) => {
    const uri = axamlUriFrom(item);
    if (!uri) return;
    // from the designer's page bar the copy replaces the page it was made from
    await tools.duplicateView(uri.fsPath, item instanceof vscode.Uri ? item : undefined);
  });

  reg('avaloniamaker.openDesigner', async (arg?: unknown) => {
    const uri = axamlUriFrom(arg);
    if (!uri) {
      void vscode.window.showInformationMessage('Open an .axaml file first.');
      return;
    }
    await vscode.commands.executeCommand('vscode.openWith', uri, DESIGNER_VIEW_TYPE);
  });

  reg('avaloniamaker.openCodeBeside', async (arg?: unknown) => {
    const uri = axamlUriFrom(arg);
    if (!uri) return;
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
  });

  reg('avaloniamaker.openProject', async () => {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: true,
      canSelectMany: false,
      filters: { 'C# project': ['csproj'] },
      openLabel: 'Open Project',
    });
    if (!picked?.[0]) return;
    const p = picked[0].fsPath;
    let csproj: string | undefined;
    if (p.toLowerCase().endsWith('.csproj')) csproj = p;
    else {
      const found = fs.statSync(p).isDirectory() ? findProjectsIn(p) : [];
      if (found.length === 1) csproj = found[0];
      else if (found.length > 1) {
        const pick = await vscode.window.showQuickPick(
          found.map((f) => ({ label: path.basename(f, '.csproj'), description: path.relative(p, f), file: f })),
          { placeHolder: 'This folder has several projects. Choose one' }
        );
        csproj = pick?.file;
      }
    }
    if (!csproj) {
      void vscode.window.showWarningMessage('No .csproj found there.');
      return;
    }
    await state.setWorking(csproj);
    const info = readProject(csproj);
    if (info) void vscode.window.setStatusBarMessage(`Working project: ${info.name}`, 4000);
  });

  reg('avaloniamaker.setWorkingProject', async (arg?: unknown) => {
    if (typeof arg === 'string') {
      await state.setWorking(arg);
      return;
    }
    const files = [...new Set([...state.allWorkspaceProjects(), ...state.recent])];
    if (!files.length) {
      void vscode.commands.executeCommand('avaloniamaker.openProject');
      return;
    }
    const pick = await vscode.window.showQuickPick(
      files.map((f) => ({ label: path.basename(f, '.csproj'), description: f, file: f })),
      { placeHolder: 'Choose the working project' }
    );
    if (pick) await state.setWorking(pick.file);
  });

  reg('avaloniamaker.openRecentInNewWindow', async (item?: SideItem) => {
    const f = item?.data?.csproj;
    if (f) await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(path.dirname(f)), { forceNewWindow: true });
  });
  reg('avaloniamaker.revealRecent', async (item?: SideItem) => {
    const f = item?.data?.csproj;
    if (f) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(f));
  });
  reg('avaloniamaker.removeRecent', async (item?: SideItem) => {
    const f = item?.data?.csproj;
    if (f) await state.forget(f);
  });

  // exposed for the integration tests
  return { provider, tools, state, templates: { axamlTemplate, csTemplate } };
}

export function deactivate(): void {
  /* subscriptions are disposed by VS Code */
}
