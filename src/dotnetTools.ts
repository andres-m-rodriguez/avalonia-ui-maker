import { ensureFolder, folderNamespace, folderProblem, projectFolders } from './folders';
import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectInfo, ProjectState, classifyAxaml, findProjectFor, listFiles, readProject } from './projectInfo';
import { FormSpec, formAxaml, formCodeBehind } from './axaml/formGen';
import { ControlSpec, controlAxaml, modelCs, specProblem } from './axaml/controlGen';
import { componentAxaml, componentCs } from './axaml/component';

const DIAG_RE = /^(?<file>.+?)\((?<line>\d+),(?<col>\d+)(?:,(?<eline>\d+),(?<ecol>\d+))?\):\s+(?<sev>error|warning)\s+(?<code>[A-Za-z]+\d+):\s+(?<msg>.*?)(?:\s+\[[^\]]+\])?\s*$/;

export interface RunResult {
  code: number | null;
  output: string;
}

export class DotnetTools {
  readonly output = vscode.window.createOutputChannel('Avalonia UI Maker');
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('avalonia-build');
  private runProc: ChildProcess | undefined;
  private runProject: string | undefined;
  private readonly tfmChoice = new Map<string, string>();
  private readonly _onRunningChanged = new vscode.EventEmitter<boolean>();
  readonly onRunningChanged = this._onRunningChanged.event;

  constructor(private readonly state: ProjectState) {}

  get isRunning(): boolean {
    return !!this.runProc;
  }

  dispose(): void {
    this.output.dispose();
    this.diagnostics.dispose();
    this.stop();
  }

  // ------------------------------------------------------------------ guards

  private trusted(): boolean {
    if (vscode.workspace.isTrusted) return true;
    void vscode.window.showWarningMessage('Avalonia UI Maker will not run .NET commands in an untrusted workspace. Trust the workspace to build or run.');
    return false;
  }

  private async project(): Promise<ProjectInfo | undefined> {
    const p = this.state.resolve();
    if (p) return p;
    const all = this.state.allWorkspaceProjects();
    if (all.length > 1) {
      const pick = await vscode.window.showQuickPick(
        all.map((f) => ({ label: path.basename(f, '.csproj'), description: vscode.workspace.asRelativePath(f), file: f })),
        { placeHolder: 'Choose the project to use (the working project)' }
      );
      if (!pick) return undefined;
      await this.state.setWorking(pick.file);
      return readProject(pick.file);
    }
    void vscode.window.showWarningMessage('No .NET project found. Open a folder with a .csproj, or use "Avalonia UI Maker: Open Project".');
    return undefined;
  }

  private async tfmFor(p: ProjectInfo): Promise<string | undefined> {
    if (p.tfms.length <= 1) return p.tfms[0];
    const remembered = this.tfmChoice.get(p.csproj);
    if (remembered && p.tfms.includes(remembered)) return remembered;
    const pick = await vscode.window.showQuickPick(p.tfms, { placeHolder: `${p.name} targets several frameworks. Choose one for this session` });
    if (pick) this.tfmChoice.set(p.csproj, pick);
    return pick;
  }

  // ------------------------------------------------------------------ process helper

  private exec(args: string[], cwd: string, onLine?: (line: string) => void): Promise<RunResult> {
    return new Promise((resolve) => {
      this.output.appendLine(`> dotnet ${args.join(' ')}`);
      let buf = '';
      let all = '';
      let proc: ChildProcess;
      try {
        proc = spawn('dotnet', args, { cwd, windowsHide: true });
      } catch (e) {
        resolve({ code: -1, output: String(e) });
        return;
      }
      const feed = (chunk: Buffer) => {
        const s = chunk.toString();
        all += s;
        buf += s;
        let i: number;
        while ((i = buf.search(/\r?\n/)) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(buf[i] === '\r' ? i + 2 : i + 1);
          this.output.appendLine(line);
          onLine?.(line);
        }
      };
      proc.stdout?.on('data', feed);
      proc.stderr?.on('data', feed);
      proc.on('error', (err: NodeJS.ErrnoException) => {
        const msg = err.code === 'ENOENT' ? 'The .NET SDK was not found. Install it from https://dotnet.microsoft.com/download and restart VS Code.' : err.message;
        this.output.appendLine(msg);
        void vscode.window.showErrorMessage(msg);
        resolve({ code: -1, output: all });
      });
      proc.on('close', (code) => {
        if (buf) {
          this.output.appendLine(buf);
          onLine?.(buf);
        }
        resolve({ code, output: all });
      });
    });
  }

  private collectDiagnostics(cwd: string, lines: string[]): { errors: number; warnings: number } {
    const map = new Map<string, vscode.Diagnostic[]>();
    let errors = 0;
    let warnings = 0;
    const seen = new Set<string>();
    for (const line of lines) {
      const m = DIAG_RE.exec(line.trim());
      if (!m || !m.groups) continue;
      const g = m.groups;
      const key = `${g.file}|${g.line}|${g.col}|${g.code}|${g.msg}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const file = path.isAbsolute(g.file) ? g.file : path.join(cwd, g.file);
      const l = Math.max(0, parseInt(g.line, 10) - 1);
      const c = Math.max(0, parseInt(g.col, 10) - 1);
      const el = g.eline ? Math.max(0, parseInt(g.eline, 10) - 1) : l;
      const ec = g.ecol ? Math.max(0, parseInt(g.ecol, 10) - 1) : c + 1;
      const d = new vscode.Diagnostic(new vscode.Range(l, c, el, ec), g.msg, g.sev === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
      d.code = g.code;
      d.source = 'dotnet';
      if (g.sev === 'error') errors++;
      else warnings++;
      const arr = map.get(file) ?? [];
      arr.push(d);
      map.set(file, arr);
    }
    this.diagnostics.clear();
    for (const [f, arr] of map) this.diagnostics.set(vscode.Uri.file(f), arr);
    return { errors, warnings };
  }

  private async saveAll(): Promise<void> {
    await vscode.workspace.saveAll(false);
  }

  // ------------------------------------------------------------------ commands

  async build(config: 'Debug' | 'Release' = 'Debug', quiet = false): Promise<boolean> {
    if (!this.trusted()) return false;
    const p = await this.project();
    if (!p) return false;
    const tfm = await this.tfmFor(p);
    await this.saveAll();
    const args = ['build', p.csproj, '-c', config, '-nologo', '-clp:NoSummary'];
    if (tfm && p.tfms.length > 1) args.push('-f', tfm);
    this.output.show(true);
    const lines: string[] = [];
    const res = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `Building ${p.name}...` }, () => this.exec(args, p.dir, (l) => lines.push(l)));
    const d = this.collectDiagnostics(p.dir, lines);
    if (res.code === 0) {
      if (!quiet) void vscode.window.setStatusBarMessage(`$(check) Build succeeded (${d.warnings} warning${d.warnings === 1 ? '' : 's'})`, 5000);
      return true;
    }
    const act = await vscode.window.showErrorMessage(`Build failed with ${d.errors} error${d.errors === 1 ? '' : 's'}.`, 'Show Problems');
    if (act) void vscode.commands.executeCommand('workbench.actions.view.problems');
    return false;
  }

  async run(): Promise<void> {
    if (this.runProc) return;
    if (!this.trusted()) return;
    const p = await this.project();
    if (!p) return;
    if (p.outputType.toLowerCase() === 'library') {
      void vscode.window.showWarningMessage(`${p.name} is a library and cannot be run.`);
      return;
    }
    const tfm = await this.tfmFor(p);
    // build first so that errors reach the Problems panel before launching
    if (!(await this.build('Debug', true))) return;
    const args = ['run', '--project', p.csproj, '--no-build', '-nologo'];
    if (tfm && p.tfms.length > 1) args.push('-f', tfm);
    this.output.appendLine(`> dotnet ${args.join(' ')}`);
    this.output.show(true);
    const proc = spawn('dotnet', args, { cwd: p.dir, windowsHide: false });
    this.runProc = proc;
    this.runProject = p.csproj;
    this._onRunningChanged.fire(true);
    void vscode.commands.executeCommand('setContext', 'avaloniamaker.running', true);
    proc.stdout?.on('data', (d: Buffer) => this.output.append(d.toString()));
    proc.stderr?.on('data', (d: Buffer) => this.output.append(d.toString()));
    const done = (code: number | null) => {
      if (this.runProc !== proc) return;
      this.runProc = undefined;
      this.output.appendLine(`\n${p.name} exited${code !== null ? ` with code ${code}` : ''}.`);
      this._onRunningChanged.fire(false);
      void vscode.commands.executeCommand('setContext', 'avaloniamaker.running', false);
    };
    proc.on('close', done);
    proc.on('error', (e) => {
      this.output.appendLine(String(e));
      done(-1);
    });
  }

  stop(): void {
    const proc = this.runProc;
    if (!proc || proc.pid === undefined) return;
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true });
    } else {
      try {
        process.kill(-proc.pid);
      } catch {
        proc.kill();
      }
    }
  }

  async toggleRun(): Promise<void> {
    if (this.runProc) this.stop();
    else await this.run();
  }

  async debug(): Promise<void> {
    if (!this.trusted()) return;
    const p = await this.project();
    if (!p) return;
    const tfm = await this.tfmFor(p);
    if (!(await this.build('Debug', true))) return;
    const dll = findOutputDll(p, 'Debug', tfm);
    const hasCsharp = !!vscode.extensions.getExtension('ms-dotnettools.csharp') || !!vscode.extensions.getExtension('ms-dotnettools.csdevkit');
    if (!dll || !hasCsharp) {
      void vscode.window.showWarningMessage(!hasCsharp ? 'Install the C# extension to debug. Running without the debugger instead.' : 'Could not find the built assembly. Running without the debugger instead.');
      await this.run();
      return;
    }
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(p.dir));
    await vscode.debug.startDebugging(folder, {
      type: 'coreclr',
      request: 'launch',
      name: `Avalonia: ${p.name}`,
      program: dll,
      args: [],
      cwd: p.dir,
      stopAtEntry: false,
      console: 'internalConsole',
    });
  }

  async release(): Promise<void> {
    if (!this.trusted()) return;
    const p = await this.project();
    if (!p) return;
    const tfm = await this.tfmFor(p);
    await this.saveAll();
    const cfg = vscode.workspace.getConfiguration('avaloniamaker.publish');
    const args = ['publish', p.csproj, '-c', 'Release', '-nologo', '-clp:NoSummary'];
    if (tfm && p.tfms.length > 1) args.push('-f', tfm);
    const rid = cfg.get<string>('runtime', '');
    if (rid) args.push('-r', rid);
    args.push('--self-contained', cfg.get<boolean>('selfContained', false) ? 'true' : 'false');
    if (cfg.get<boolean>('singleFile', false)) args.push('-p:PublishSingleFile=true');
    this.output.show(true);
    let publishDir: string | undefined;
    const lines: string[] = [];
    const res = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `Publishing ${p.name}...` }, () =>
      this.exec(args, p.dir, (l) => {
        lines.push(l);
        const m = /->\s+(.+[\\/]publish[\\/]?)\s*$/.exec(l);
        if (m) publishDir = m[1];
      })
    );
    const d = this.collectDiagnostics(p.dir, lines);
    if (res.code !== 0) {
      const act = await vscode.window.showErrorMessage(`Publish failed with ${d.errors} error${d.errors === 1 ? '' : 's'}.`, 'Show Problems');
      if (act) void vscode.commands.executeCommand('workbench.actions.view.problems');
      return;
    }
    const target = publishDir && fs.existsSync(publishDir) ? publishDir : path.join(p.dir, 'bin', 'Release');
    void vscode.window.showInformationMessage(`Published to ${target}`);
    void vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(target));
  }

  // ------------------------------------------------------------------ new project

  async installedSdkMajors(): Promise<number[]> {
    const res = await this.exec(['--list-sdks'], process.cwd());
    const majors = new Set<number>();
    for (const l of res.output.split(/\r?\n/)) {
      const m = /^(\d+)\.\d+\.\d+/.exec(l.trim());
      if (m) majors.add(parseInt(m[1], 10));
    }
    return [...majors].sort((a, b) => b - a);
  }

  async templatesInstalled(): Promise<boolean> {
    const res = await this.exec(['new', 'list', 'avalonia'], process.cwd());
    return /avalonia\.app/i.test(res.output);
  }

  async installTemplates(): Promise<boolean> {
    if (!this.trusted()) return false;
    this.output.show(true);
    const res = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Installing Avalonia project templates...' }, () => this.exec(['new', 'install', 'Avalonia.Templates'], process.cwd()));
    if (res.code !== 0) {
      void vscode.window.showErrorMessage('Could not install Avalonia.Templates. See the Avalonia UI Maker output for details.');
      return false;
    }
    void vscode.window.showInformationMessage('Avalonia project templates installed.');
    return true;
  }

  async newProject(): Promise<void> {
    if (!this.trusted()) return;
    if (!(await this.templatesInstalled())) {
      const ans = await vscode.window.showInformationMessage('The Avalonia project templates are not installed.', 'Install', 'Cancel');
      if (ans !== 'Install' || !(await this.installTemplates())) return;
    }
    const tpl = await vscode.window.showQuickPick(
      [
        { label: 'Avalonia App', description: 'avalonia.app', detail: 'A single project with a main window.', id: 'avalonia.app', tfm: true },
        { label: 'Avalonia MVVM App', description: 'avalonia.mvvm', detail: 'A single project set up for MVVM with view models.', id: 'avalonia.mvvm', tfm: true },
        { label: 'Avalonia Cross Platform App', description: 'avalonia.xplat', detail: 'Desktop, browser and mobile heads with a shared core.', id: 'avalonia.xplat', tfm: false },
      ],
      { placeHolder: 'Choose a project template' }
    );
    if (!tpl) return;
    let tfm: string | undefined;
    if (tpl.tfm) {
      const majors = (await this.installedSdkMajors()).filter((m) => m >= 6);
      if (!majors.length) {
        void vscode.window.showErrorMessage('No .NET SDK 6 or newer was found.');
        return;
      }
      const pick = await vscode.window.showQuickPick(
        majors.map((m, i) => ({ label: `net${m}.0`, description: i === 0 ? 'newest installed SDK' : undefined })),
        { placeHolder: 'Target framework' }
      );
      if (!pick) return;
      tfm = pick.label;
    }
    const name = await vscode.window.showInputBox({
      prompt: 'Project name',
      value: 'MyAvaloniaApp',
      validateInput: (v) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(v) ? undefined : 'Use letters, digits, underscores and dots; start with a letter or underscore.'),
    });
    if (!name) return;
    const folder = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: 'Create project here' });
    if (!folder?.[0]) return;
    const out = path.join(folder[0].fsPath, name);
    if (fs.existsSync(out) && fs.readdirSync(out).length > 0) {
      void vscode.window.showErrorMessage(`${out} already exists and is not empty.`);
      return;
    }
    const args = ['new', tpl.id, '-n', name, '-o', out];
    if (tfm) args.push('-f', tfm);
    this.output.show(true);
    const res = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Creating ${name}...` }, () => this.exec(args, folder[0].fsPath));
    if (res.code !== 0) {
      void vscode.window.showErrorMessage('Project creation failed. See the Avalonia UI Maker output.');
      return;
    }
    const csproj = listFiles(out, (n) => n.toLowerCase().endsWith('.csproj'), 3).find((f) => /Desktop/i.test(f)) ?? listFiles(out, (n) => n.toLowerCase().endsWith('.csproj'), 3)[0];
    if (csproj) await this.state.setWorking(csproj);
    const next = await vscode.window.showInformationMessage(`Created ${name}.`, 'Open Folder', 'Add to Workspace');
    if (next === 'Open Folder') void vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(out), { forceNewWindow: false });
    else if (next === 'Add to Workspace') vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, { uri: vscode.Uri.file(out) });
  }

  // ------------------------------------------------------------------ add / duplicate views

  /**
   * Creates a view. With from (a page open in the designer) the new file goes next to it, in its project and
   * namespace, and replaces it in the designer; otherwise it goes to the working project's folder.
   */
  async addView(kind: ViewKind, from?: vscode.Uri): Promise<string | undefined> {
    const fromProject = from ? findProjectFor(from.fsPath) : undefined;
    const p = (fromProject ? readProject(fromProject) : undefined) ?? (await this.project());
    if (!p) return undefined;
    const dir = from ? path.dirname(from.fsPath) : p.dir;
    const label = kind === 'Dialog' ? 'Dialog' : kind;
    const name = await vscode.window.showInputBox({
      prompt: `${label} name`,
      value: kind === 'Window' ? 'NewWindow' : kind === 'Dialog' ? 'NewDialog' : kind === 'Page' ? 'NewPage' : kind === 'UserControl' ? 'NewUserControl' : 'New' + kind,
      validateInput: (v) => {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) return 'Use a valid C# class name.';
        if (fs.existsSync(path.join(dir, v + '.axaml')) || fs.existsSync(path.join(dir, v + '.axaml.cs'))) return `${v}.axaml already exists.`;
        return undefined;
      },
    });
    if (!name) return undefined;
    const ns = (from ? namespaceOfView(from.fsPath) : undefined) ?? rootNamespace(p);
    const file = path.join(dir, name + '.axaml');
    fs.writeFileSync(file, axamlTemplate(kind, ns, name));
    fs.writeFileSync(file + '.cs', csTemplate(kind, ns, name));
    this.state.notifyChanged();
    await vscode.commands.executeCommand('avaloniamaker.openPage', vscode.Uri.file(file), from);
    return file;
  }

  /**
   * Create component (work in progress): a UserControl in Components/ that the designer opens in its component section,
   * where its parts get classes of their own and its states are recorded.
   */
  async createComponent(from?: vscode.Uri): Promise<string | undefined> {
    const fromProject = from ? findProjectFor(from.fsPath) : undefined;
    const p = (fromProject ? readProject(fromProject) : undefined) ?? (await this.project());
    if (!p) return undefined;
    // the folder of the component: Components by default, any folder of the project, or a new one
    const known = projectFolders(p.dir);
    const NEW = 'New folder...';
    const choices = [...new Set(['Components', ...known.filter((f) => f !== '')])];
    const pick = await vscode.window.showQuickPick([...choices.map((f) => ({ label: f })), { label: '(project folder)' }, { label: NEW }], { title: 'Folder for the component', placeHolder: 'Components' });
    if (!pick) return undefined;
    let folder = pick.label === '(project folder)' ? '' : pick.label;
    if (pick.label === NEW) {
      const typed = await vscode.window.showInputBox({ prompt: 'Folder, such as Components/Navigation', value: 'Components', validateInput: (v) => folderProblem(v.trim().replace(/\\/g, '/')) || undefined });
      if (typed === undefined) return undefined;
      folder = typed.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    }
    const dir = ensureFolder(p.dir, folder);
    if (!dir) { void vscode.window.showErrorMessage('That folder is not inside the project.'); return undefined; }
    const taken = (v: string) => fs.existsSync(path.join(dir, v + '.axaml')) || fs.existsSync(path.join(dir, v + '.axaml.cs'));
    let suggestion = 'MyComponent';
    for (let i = 2; taken(suggestion); i++) suggestion = 'MyComponent' + i;
    const name = await vscode.window.showInputBox({
      title: 'Create component (work in progress)',
      prompt: 'Component name, such as SearchBar. It is written to the folder you picked and opens in the designer.',
      value: suggestion,
      validateInput: (v) => {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) return 'Use a valid C# class name.';
        if (taken(v)) return `${v}.axaml already exists in ${folder || 'the project folder'}.`;
        return undefined;
      },
    });
    if (!name) return undefined;
    const ns = folderNamespace(rootNamespace(p), folder);
    const file = path.join(dir, name + '.axaml');
    fs.writeFileSync(file, componentAxaml(ns, name));
    fs.writeFileSync(file + '.cs', componentCs(ns, name));
    this.state.notifyChanged();
    await vscode.commands.executeCommand('avaloniamaker.openPage', vscode.Uri.file(file), from);
    return file;
  }

  /** Writes a UserControl with the form of a class (the wizard of the designer), beside the page that asked, and opens it. */
  async createFormView(spec: FormSpec, from?: vscode.Uri): Promise<string | undefined> {
    const fromProject = from ? findProjectFor(from.fsPath) : undefined;
    const p = (fromProject ? readProject(fromProject) : undefined) ?? (await this.project());
    const dir = spec.folder && p ? ensureFolder(p.dir, spec.folder) : from ? path.dirname(from.fsPath) : p?.dir;
    if (!dir) return undefined;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(spec.name)) { void vscode.window.showErrorMessage(`"${spec.name}" is not a valid C# class name.`); return undefined; }
    const file = path.join(dir, spec.name + '.axaml');
    if (fs.existsSync(file) || fs.existsSync(file + '.cs')) { void vscode.window.showErrorMessage(`${spec.name}.axaml already exists.`); return undefined; }
    fs.writeFileSync(file, formAxaml(spec));
    fs.writeFileSync(file + '.cs', formCodeBehind(spec));
    this.state.notifyChanged();
    await vscode.commands.executeCommand('avaloniamaker.openPage', vscode.Uri.file(file), from);
    return file;
  }

  /** Writes a UserControl, and the class it shows when the wizard asked for a new one, beside the page that asked, and opens it. */
  async createControlView(spec: ControlSpec, from?: vscode.Uri): Promise<string | undefined> {
    const fromProject = from ? findProjectFor(from.fsPath) : undefined;
    const p = (fromProject ? readProject(fromProject) : undefined) ?? (await this.project());
    const dir = spec.folder && p ? ensureFolder(p.dir, spec.folder) : from ? path.dirname(from.fsPath) : p?.dir;
    if (!dir) return undefined;
    const problem = specProblem(spec);
    if (problem) { void vscode.window.showErrorMessage(problem); return undefined; }
    const file = path.join(dir, spec.name + '.axaml');
    const modelDir = spec.modelFolder !== undefined && p ? ensureFolder(p.dir, spec.modelFolder) ?? dir : dir;
    const modelFile = path.join(modelDir, spec.model.name + '.cs');
    if (fs.existsSync(file) || fs.existsSync(file + '.cs')) { void vscode.window.showErrorMessage(`${spec.name}.axaml already exists.`); return undefined; }
    if (spec.model.mode === 'new' && fs.existsSync(modelFile)) { void vscode.window.showErrorMessage(`${spec.model.name}.cs already exists.`); return undefined; }
    if (spec.model.mode === 'new') fs.writeFileSync(modelFile, modelCs(spec));
    fs.writeFileSync(file, controlAxaml(spec));
    fs.writeFileSync(file + '.cs', csTemplate('UserControl', spec.ns, spec.name));
    this.state.notifyChanged();
    await vscode.commands.executeCommand('avaloniamaker.openPage', vscode.Uri.file(file), from);
    return file;
  }

  async duplicateView(axamlFile: string, from?: vscode.Uri): Promise<void> {
    const dir = path.dirname(axamlFile);
    const oldName = path.basename(axamlFile, '.axaml');
    const name = await vscode.window.showInputBox({
      prompt: 'Name for the copy',
      value: oldName + 'Copy',
      validateInput: (v) => {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v)) return 'Use a valid C# class name.';
        if (fs.existsSync(path.join(dir, v + '.axaml'))) return `${v}.axaml already exists.`;
        return undefined;
      },
    });
    if (!name) return;
    let ax = fs.readFileSync(axamlFile, 'utf8');
    ax = ax.replace(/(x:Class\s*=\s*["'][^"']*?)\b([A-Za-z_]\w*)(["'])/, (_m, pre: string, _cls: string, q: string) => `${pre}${name}${q}`);
    fs.writeFileSync(path.join(dir, name + '.axaml'), ax);
    const csFile = axamlFile + '.cs';
    if (fs.existsSync(csFile)) {
      const cs = fs.readFileSync(csFile, 'utf8').replace(new RegExp(`\\b${oldName}\\b`, 'g'), name);
      fs.writeFileSync(path.join(dir, name + '.axaml.cs'), cs);
    }
    this.state.notifyChanged();
    await vscode.commands.executeCommand('avaloniamaker.openPage', vscode.Uri.file(path.join(dir, name + '.axaml')), from);
  }
}

// ---------------------------------------------------------------------- helpers

export function findOutputDll(p: ProjectInfo, config: string, tfm?: string): string | undefined {
  const base = path.join(p.dir, 'bin', config);
  if (!fs.existsSync(base)) return undefined;
  const hits = listFiles(base, (n) => n.toLowerCase() === `${p.assemblyName}.dll`.toLowerCase(), 4);
  const wanted = tfm ? hits.filter((h) => h.includes(path.sep + tfm + path.sep)) : hits;
  const pool = wanted.length ? wanted : hits;
  return pool.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

export function rootNamespace(p: ProjectInfo): string {
  let ns = p.name;
  try {
    const m = /<RootNamespace>\s*([^<]+?)\s*<\/RootNamespace>/i.exec(fs.readFileSync(p.csproj, 'utf8'));
    if (m) ns = m[1];
  } catch {
    /* default */
  }
  return ns.replace(/[^A-Za-z0-9_.]/g, '_').replace(/^(\d)/, '_$1');
}

/** The namespace of a view, from the x:Class of its AXAML (everything before the class name). */
export function namespaceOfView(axamlFile: string): string | undefined {
  const cls = classifyAxaml(axamlFile).xClass;
  return cls && cls.includes('.') ? cls.slice(0, cls.lastIndexOf('.')) : undefined;
}

export type ViewKind = 'Window' | 'UserControl' | 'Dialog' | 'Page' | 'TabbedPage' | 'CarouselPage' | 'DrawerPage';

/** View kinds a new file can be made as. */
export const VIEW_KINDS: ViewKind[] = ['Window', 'UserControl', 'Dialog', 'Page', 'TabbedPage', 'CarouselPage', 'DrawerPage'];

/** What a new page that hosts other pages starts with, so it shows something and can be filled in. */
const PAGE_HOST_BODY: Partial<Record<ViewKind, string>> = {
  TabbedPage: '    <ContentPage Header="Tab 1">\n        <Grid>\n        </Grid>\n    </ContentPage>\n    <ContentPage Header="Tab 2">\n        <Grid>\n        </Grid>\n    </ContentPage>\n',
  CarouselPage: '    <ContentPage Header="Page 1">\n        <Grid>\n        </Grid>\n    </ContentPage>\n    <ContentPage Header="Page 2">\n        <Grid>\n        </Grid>\n    </ContentPage>\n',
  DrawerPage: '    <DrawerPage.Drawer>\n        <StackPanel>\n        </StackPanel>\n    </DrawerPage.Drawer>\n    <ContentPage Header="Home">\n        <Grid>\n        </Grid>\n    </ContentPage>\n',
};

export function axamlTemplate(viewKind: ViewKind, ns: string, name: string): string {
  // a dialog is a Window that sizes to its content, cannot be resized and opens over its owner
  // Page is abstract in Avalonia 12, so a page is a ContentPage
  const kind = viewKind === 'Dialog' ? 'Window' : viewKind === 'Page' ? 'ContentPage' : viewKind;
  const title = kind === 'Window' ? `\n        Title="${name}"` + (viewKind === 'Dialog' ? '\n        WindowStartupLocation="CenterOwner" SizeToContent="WidthAndHeight" CanResize="False"' : '') : '';
  const size = kind === 'Window' ? 'd:DesignWidth="800" d:DesignHeight="450"' : 'd:DesignWidth="400" d:DesignHeight="300"';
  return `<${kind} xmlns="https://github.com/avaloniaui"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        xmlns:d="http://schemas.microsoft.com/expression/blend/2008"
        xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"
        mc:Ignorable="d" ${size}
        x:Class="${ns}.${name}"${title}>
${PAGE_HOST_BODY[viewKind] ?? '    <Grid>\n    </Grid>\n'}</${kind}>
`;
}

export function csTemplate(viewKind: ViewKind, ns: string, name: string): string {
  const kind = viewKind === 'Dialog' ? 'Window' : viewKind === 'Page' ? 'ContentPage' : viewKind;
  return `using Avalonia.Controls;

namespace ${ns};

public partial class ${name} : ${kind}
{
    public ${name}()
    {
        InitializeComponent();
    }
}
`;
}
