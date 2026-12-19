import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { windowsAccent } from './accent';
import { TsBackend } from './Features/Common/Backend/tsBackend';
import { findProjectFor } from './Features/Common/Project/projectFiles';
import { VIEW_KINDS } from './Features/Common/Project/views';
import type { BackendConfig, BackendMessage, DesignerBackend, Effect, RefreshKind, Session, ShellOnlyType, Snapshot, SnapshotType, TextEdit } from './Features/Common/Protocol/backend';
import { HostMessage, UiMessage, UiMessageOf, isUiMessage } from './Features/Common/Protocol/messages';

export const DESIGNER_VIEW_TYPE = 'avaloniamaker.designer';

/**
 * The VS Code shell of the designer. It owns the webview panels and everything that needs the editor (documents,
 * dialogs, tabs, the clipboard), and nothing about Avalonia: the UI's messages go to the backend (TsBackend today,
 * a C# process later; intentions.md), and the effects it answers with are carried out here.
 */

/**
 * Applies an edit the designer made and, unless the avaloniamaker.autoSave setting is off, saves the files it changed
 * so the change is on disk without a manual save. A file that already had unsaved typing is left unsaved, so the
 * designer never writes text the person has not chosen to save.
 */
export async function applyAndSave(we: vscode.WorkspaceEdit): Promise<boolean> {
  const auto = vscode.workspace.getConfiguration('avaloniamaker').get<boolean>('autoSave', true);
  const clean = new Set<string>();
  if (auto) {
    for (const [uri] of we.entries()) {
      const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
      if (!open || !open.isDirty) clean.add(uri.toString());
    }
  }
  const ok = await vscode.workspace.applyEdit(we);
  if (ok) {
    for (const d of vscode.workspace.textDocuments) {
      if (clean.has(d.uri.toString()) && d.isDirty) await d.save();
    }
  }
  return ok;
}

/** One designer panel, wired to its document: how to send it each kind of data. */
interface Wired {
  panel: vscode.WebviewPanel;
  document: vscode.TextDocument;
  tpl?: { listPath: string };
  session(): Session;
  post(message: HostMessage): void;
  push(selectPath?: string | null): Promise<void>;
  select(path: string | null): void;
  send: Record<'bindables' | 'resources' | 'pages' | 'controls', (force: boolean) => Promise<void>> & Record<'folders' | 'classes' | 'systemFonts', () => Promise<void>>;
}

/** The UI's messages the shell handles itself; every other one goes to the backend. */
type ShellHandlers = { [K in ShellOnlyType]: (msg: UiMessageOf<K>, w: Wired) => Promise<void> | void };

export class DesignerProvider implements vscode.CustomTextEditorProvider {
  /** Last designer that had focus, so commands from the title bar know which document to use. */
  static lastActive: vscode.Uri | undefined;
  private readonly panels = new Map<string, Set<vscode.WebviewPanel>>();
  private readonly wired = new Map<vscode.WebviewPanel, Wired>();
  private readonly templatePanels = new Map<string, vscode.WebviewPanel>();
  /** The whole-file designer panel of each document, used to know where a page was open. */
  private readonly mainPanels = new Map<string, vscode.WebviewPanel>();
  private readonly backend: DesignerBackend;
  private synced = new Set<string>();

  constructor(private readonly ctx: vscode.ExtensionContext, backend?: DesignerBackend) {
    this.backend = backend ?? new TsBackend({ iconsFile: path.join(ctx.extensionUri.fsPath, 'media', 'icons.json') });
  }

  static register(ctx: vscode.ExtensionContext): DesignerProvider {
    const provider = new DesignerProvider(ctx);
    ctx.subscriptions.push(
      vscode.window.registerCustomEditorProvider(DESIGNER_VIEW_TYPE, provider, {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: false,
      })
    );
    return provider;
  }

  private addPanel(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const k = document.uri.toString();
    if (!this.panels.has(k)) this.panels.set(k, new Set());
    this.panels.get(k)!.add(panel);
  }

  private removePanel(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const k = document.uri.toString();
    this.panels.get(k)?.delete(panel);
    if (this.panels.get(k)?.size === 0) this.panels.delete(k);
    this.wired.delete(panel);
  }

  private wiredOf(document: vscode.TextDocument): Wired[] {
    return [...(this.panels.get(document.uri.toString()) ?? [])].map((p) => this.wired.get(p)).filter((w): w is Wired => !!w);
  }

  private config(): BackendConfig {
    const c = vscode.workspace.getConfiguration('avaloniamaker');
    return { autoSave: c.get<boolean>('autoSave', true), renameInCodeBehind: c.get<boolean>('renameInCodeBehind', true), gridSize: c.get<number>('gridSize', 8) };
  }

  /** Gives the backend the editor's text of the open AXAML and C# files (unsaved typing included), like a language server. */
  private sync(): void {
    const now = new Set<string>();
    for (const d of vscode.workspace.textDocuments) {
      if (!/\.(axaml|cs)$/i.test(d.fileName)) continue;
      this.backend.syncDocument(d.fileName, d.getText());
      now.add(d.fileName);
    }
    for (const f of this.synced) if (!now.has(f)) this.backend.syncDocument(f, null);
    this.synced = now;
  }

  private async snapshot<K extends SnapshotType>(w: Wired, type: K): Promise<Snapshot<K>> {
    this.sync();
    return this.backend.snapshot(w.session(), type);
  }

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    panel.webview.options = { enableScripts: true, localResourceRoots: this.roots(document) };
    panel.webview.html = this.html(panel.webview);
    this.addPanel(document, panel);
    this.mainPanels.set(document.uri.toString(), panel);
    panel.onDidDispose(() => {
      if (this.mainPanels.get(document.uri.toString()) === panel) this.mainPanels.delete(document.uri.toString());
    });
    DesignerProvider.lastActive = document.uri;
    this.wirePanel(document, panel);
  }

  /** Where a designer page of the document may load files from: the UI, and the project (its fonts and images). */
  private roots(document: vscode.TextDocument): vscode.Uri[] {
    const csproj = findProjectFor(document.uri.fsPath);
    return csproj ? [...this.uiRoots(), vscode.Uri.file(path.dirname(csproj))] : this.uiRoots();
  }

  /** Connects a designer webview to the document. With tpl the panel edits one ItemTemplate instead of the whole file. */
  private wirePanel(document: vscode.TextDocument, panel: vscode.WebviewPanel, tpl?: { listPath: string }): void {
    let timer: NodeJS.Timeout | undefined;
    let pendingSelect: string | null | undefined;
    let lastDataTypeKey = '';
    const keys: Record<string, string> = {};
    /** True when the data differs from what was last sent under this name (or force), so it is sent again. */
    const changed = (name: string, data: unknown, force: boolean) => {
      const k = JSON.stringify(data);
      if (!force && keys[name] === k) return false;
      keys[name] = k;
      return true;
    };
    const post = (message: HostMessage) => { void panel.webview.postMessage(message); };

    const w: Wired = {
      panel,
      document,
      tpl,
      session: () => ({ file: document.uri.fsPath, template: tpl, config: this.config() }),
      post,
      push: async (selectPath?: string | null) => {
        const doc = await this.snapshot(w, 'doc');
        post({ ...doc, selectPath: selectPath === undefined ? null : selectPath });
        // the data class only changes when x:DataType does, so skip the file scan otherwise
        const key = await this.backend.dataTypeKey(w.session());
        if (key !== lastDataTypeKey) {
          lastDataTypeKey = key;
          await w.send.bindables(false);
        }
      },
      select: (p) => {
        pendingSelect = p;
        // the change event may already have fired; push explicitly when it did not
        setTimeout(() => {
          if (pendingSelect !== undefined) {
            void w.push(pendingSelect);
            pendingSelect = undefined;
          }
        }, 80);
      },
      send: {
        bindables: async (force) => {
          // the classes of the page's list items: their own check, a new ItemTemplate changes them alone
          const items = await this.snapshot(w, 'listItemTypes');
          if (changed('items', items, force)) post(items);
          const b = await this.snapshot(w, 'bindables');
          if (changed('bindables', b, force)) post(b);
        },
        resources: async (force) => {
          const res = await this.snapshot(w, 'resources');
          if (changed('resources', res, force)) post(res);
          // the font files become URLs the webview can load
          const fonts = await this.snapshot(w, 'projectFonts');
          const items = fonts.items.map((f) => ({ ...f, files: f.files.map((file) => panel.webview.asWebviewUri(vscode.Uri.file(file)).toString()) }));
          if (changed('fonts', items, force)) post({ type: 'projectFonts', items });
        },
        pages: async (force) => {
          if (tpl) return;
          const pages = await this.snapshot(w, 'pages');
          if (changed('pages', pages, force)) post(pages);
        },
        controls: async (force) => {
          if (tpl) return;
          const controls = await this.snapshot(w, 'projectControls');
          if (changed('controls', controls, force)) post(controls);
        },
        folders: async () => post(await this.snapshot(w, 'projectFolders')),
        classes: async () => post(await this.snapshot(w, 'projectClasses')),
        // the fonts installed on this computer, for the font menus
        systemFonts: async () => {
          const fonts = await this.snapshot(w, 'systemFonts');
          if (fonts.items.length) post(fonts);
        },
      },
    };
    this.wired.set(panel, w);
    const background = (p: Promise<void>) => { p.catch(() => undefined); };
    background(w.send.systemFonts());
    background(w.send.folders());
    background(w.send.classes());

    let pagesTimer: NodeJS.Timeout | undefined;
    const pagesSoon = () => {
      if (pagesTimer) clearTimeout(pagesTimer);
      pagesTimer = setTimeout(() => { background(w.send.pages(false)); background(w.send.controls(false)); }, 150);
    };
    const pageWatcher = !tpl && typeof vscode.workspace.createFileSystemWatcher === 'function' ? vscode.workspace.createFileSystemWatcher('**/*.axaml') : undefined;
    const watchSubs = pageWatcher ? [pageWatcher, pageWatcher.onDidCreate(pagesSoon), pageWatcher.onDidDelete(pagesSoon)] : [];
    const saveSub = vscode.workspace.onDidSaveTextDocument((d) => {
      if (d.fileName.endsWith('.axaml')) background(w.send.resources(false));
      // a component's states live in its code-behind
      if (!tpl && d.fileName.toLowerCase() === (document.uri.fsPath + '.cs').toLowerCase()) background(w.push());
      if (d.fileName.endsWith('.cs')) {
        background(w.send.classes());
        background(w.send.bindables(false));
        // a changed item class can make an open template out of date
        if (tpl) background(w.push());
      }
    });
    const changeSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== document.uri.toString() || e.contentChanges.length === 0) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        background(w.push(pendingSelect));
        pendingSelect = undefined;
      }, 30);
    });
    const viewSub = panel.onDidChangeViewState((e) => {
      if (e.webviewPanel.active) {
        DesignerProvider.lastActive = document.uri;
        pagesSoon();
      }
    });
    panel.onDidDispose(() => {
      changeSub.dispose();
      viewSub.dispose();
      saveSub.dispose();
      watchSubs.forEach((s) => s.dispose());
      if (pagesTimer) clearTimeout(pagesTimer);
      if (timer) clearTimeout(timer);
      this.removePanel(document, panel);
    });

    const shell = this.shellHandlers(async () => { lastDataTypeKey = await this.backend.dataTypeKey(w.session()); });
    panel.webview.onDidReceiveMessage(async (msg: unknown) => {
      if (!isUiMessage(msg)) return;
      try {
        const own = (shell as unknown as Record<string, ((m: UiMessage, w: Wired) => Promise<void> | void) | undefined>)[msg.type];
        if (own) await own(msg, w);
        else await this.run(msg as BackendMessage, w);
      } catch (err) {
        post({ type: 'toast', message: `Designer error: ${err instanceof Error ? err.message : String(err)}` });
      }
    });
  }

  /** The messages that need the editor: navigation, dialogs, the clipboard, undo. */
  private shellHandlers(markDataType: () => Promise<void>): ShellHandlers {
    return {
      ready: async (_m, w) => {
        void w.send.systemFonts();
        void w.send.folders();
        void w.send.classes();
        w.post(await this.snapshot(w, 'init'));
        // accent: the Windows accent color when the setting says "system"; otherwise the designer's default blue
        const accentMode = vscode.workspace.getConfiguration('avaloniamaker').get<string>('accent', 'system');
        w.post({ type: 'accent', color: accentMode === 'system' ? windowsAccent() : undefined });
        await markDataType();
        await w.push();
        await w.send.bindables(true);
        await w.send.pages(true);
        await w.send.controls(true);
        await w.send.resources(true);
      },
      // the canvas selection: nothing on the host acts on it yet (intentions.md, phase 3)
      selection: () => undefined,
      undo: async () => { await vscode.commands.executeCommand('undo'); },
      redo: async () => { await vscode.commands.executeCommand('redo'); },
      paste: async (m, w) => {
        const text = await vscode.env.clipboard.readText();
        await this.run({ type: 'pasteText', parent: m.parent, index: m.index, text }, w);
      },
      pickImage: async (m, w) => {
        const picked = await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: 'Import', filters: { 'Images and icons': ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'ico', 'svg', 'webp'] } });
        if (picked?.[0]) await this.run({ type: 'importImage', paths: m.paths ?? [], prop: m.prop, file: picked[0].fsPath }, w);
      },
      importFont: async (_m, w) => {
        const picked = await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: 'Import', filters: { Fonts: ['ttf', 'otf'] } });
        if (picked?.length) await this.run({ type: 'importFonts', files: picked.map((u) => u.fsPath) }, w);
      },
      openPage: async (m, w) => {
        // only AXAML files of this project can be opened from the page bar
        const known = (await this.snapshot(w, 'pages')).items.find((pg) => pg.file === m.file);
        if (known) await this.openPage(vscode.Uri.file(known.file), w.document.uri);
      },
      newPage: async (m, w) => {
        if ((VIEW_KINDS as string[]).includes(m.kind)) await vscode.commands.executeCommand('avaloniamaker.addPage', m.kind, w.document.uri);
      },
      duplicatePage: async (_m, w) => { await vscode.commands.executeCommand('avaloniamaker.duplicateView', w.document.uri); },
      createComponent: async (_m, w) => { await vscode.commands.executeCommand('avaloniamaker.createComponent', w.document.uri); },
      openCode: async (_m, w) => { await vscode.window.showTextDocument(w.document, { viewColumn: vscode.ViewColumn.Beside, preview: false }); },
      openClassFile: async (m, w) => {
        const cp = findProjectFor(w.document.uri.fsPath);
        const target = cp ? path.join(path.dirname(cp), ...String(m.file ?? '').split('/')) : '';
        if (cp && /\.cs$/i.test(target) && !path.relative(path.dirname(cp), target).startsWith('..') && fs.existsSync(target)) await this.openText(target);
      },
    };
  }

  /** Sends one request to the backend and carries out what it answers. Returns the effects. */
  private async run(message: BackendMessage, w: Wired): Promise<Effect[]> {
    this.sync();
    const effects = await this.backend.handle(w.session(), message);
    await this.apply(effects, w);
    return effects;
  }

  /**
   * Runs a UI message for a document as its designer would, with or without an open panel (the integration tests
   * drive the designer this way). Returns what the backend answered, already carried out.
   */
  async request(document: vscode.TextDocument, message: UiMessage): Promise<Effect[]> {
    const w = this.wiredOf(document)[0] ?? this.headless(document);
    const own = (this.shellHandlers(async () => undefined) as unknown as Record<string, ((m: UiMessage, w: Wired) => Promise<void> | void) | undefined>)[message.type];
    if (own) {
      await own(message, w);
      return [];
    }
    return this.run(message as BackendMessage, w);
  }

  /** A designer with no panel: messages for the UI go nowhere. */
  private headless(document: vscode.TextDocument): Wired {
    const none = async () => undefined;
    return {
      panel: undefined as never,
      document,
      session: () => ({ file: document.uri.fsPath, config: this.config() }),
      post: () => undefined,
      push: none,
      select: () => undefined,
      send: { bindables: none, resources: none, pages: none, controls: none, folders: none, classes: none, systemFonts: none },
    };
  }

  private async apply(effects: Effect[], w: Wired): Promise<void> {
    for (const e of effects) {
      switch (e.kind) {
        case 'edit':
          await this.editFile(e.file, e.edits);
          break;
        case 'write':
          fs.mkdirSync(path.dirname(e.file), { recursive: true });
          fs.writeFileSync(e.file, e.text);
          break;
        case 'copy':
          fs.mkdirSync(path.dirname(e.to), { recursive: true });
          fs.copyFileSync(e.from, e.to);
          break;
        case 'post':
          w.post(e.message);
          break;
        case 'toast':
          for (const o of this.wiredOf(w.document)) o.post({ type: 'toast', message: e.message });
          break;
        case 'notify':
          void vscode.window.showInformationMessage(e.message);
          break;
        case 'select':
          w.select(e.path);
          break;
        case 'refresh':
          await this.refresh(w, e.what);
          break;
        case 'openText':
          await this.openText(e.file, e.line, e.column);
          break;
        case 'openDesigner':
          await this.openPage(vscode.Uri.file(e.file), w.document.uri);
          break;
        case 'openTemplate':
          this.openTemplateEditor(w.document, e.listPath, e.title);
          break;
        case 'clipboard':
          await vscode.env.clipboard.writeText(e.text);
          break;
        case 'confirm': {
          const ok = await vscode.window.showWarningMessage(e.message, { modal: true, detail: e.detail }, e.button);
          if (ok === e.button) await this.run(e.then, w);
          break;
        }
        case 'prompt': {
          const pattern = new RegExp(e.pattern);
          const value = await vscode.window.showInputBox({
            title: e.title,
            prompt: e.prompt,
            value: e.value,
            validateInput: (v) => (!pattern.test(v) ? e.patternMessage : e.taken.includes(v) ? v + ' ' + e.takenMessage : undefined),
          });
          if (value) await this.run({ ...e.then, [e.field]: value } as BackendMessage, w);
          break;
        }
      }
    }
  }

  /** Sends fresh data to the designers of the document. Item template tabs keep their own bindables. */
  private async refresh(w: Wired, what: RefreshKind[]): Promise<void> {
    for (const kind of what) {
      if (kind === 'doc') await w.push();
      else if (kind === 'folders') await w.send.folders();
      else if (kind === 'classes') await w.send.classes();
      else if (kind === 'pages') await w.send.pages(true);
      else for (const o of this.wiredOf(w.document)) {
        if (kind === 'resources') await o.send.resources(true);
        else if (kind === 'bindables' && !o.tpl) await o.send.bindables(true);
      }
    }
  }

  /** Edits a file through the editor (so it can be undone), saving it as applyAndSave does. */
  private async editFile(file: string, edits: TextEdit[]): Promise<boolean> {
    const doc = vscode.workspace.textDocuments.find((d) => path.normalize(d.fileName).toLowerCase() === path.normalize(file).toLowerCase()) ?? (await vscode.workspace.openTextDocument(vscode.Uri.file(file)));
    const we = new vscode.WorkspaceEdit();
    for (const e of edits) we.replace(doc.uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.text);
    return applyAndSave(we);
  }

  /** Shows a text file beside the designer (in its editor when it is already visible), at a line when one is given. */
  private async openText(file: string, line?: number, column = 0): Promise<void> {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
    // the file already open in an editor is reused, never opened a second time beside it
    const open = (vscode.window.visibleTextEditors ?? []).find((ed) => ed.document.uri.toString() === doc.uri.toString());
    const shown = await vscode.window.showTextDocument(doc, { viewColumn: open?.viewColumn ?? vscode.ViewColumn.Beside, preview: false, preserveFocus: false });
    if (line === undefined) return;
    const pos = new vscode.Position(line, column);
    shown.selection = new vscode.Selection(pos, pos);
    shown.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  }

  /**
   * Opens a page in the designer. With from (the page it was reached from) it opens in the same editor group
   * and, unless the setting is off, closes the old tab when that page has no unsaved changes. A page with
   * unsaved changes stays open so nothing is lost and no save prompt appears.
   */
  async openPage(target: vscode.Uri, from?: vscode.Uri): Promise<void> {
    const fromPanel = from ? this.mainPanels.get(from.toString()) : undefined;
    const options: { viewColumn?: vscode.ViewColumn; preview: boolean } = { preview: false };
    if (fromPanel?.viewColumn) options.viewColumn = fromPanel.viewColumn;
    if (from && target.toString() === from.toString()) return;
    await vscode.commands.executeCommand('vscode.openWith', target, DESIGNER_VIEW_TYPE, options);
    if (!from || !vscode.workspace.getConfiguration('avaloniamaker').get<boolean>('pagesReplaceTab', true)) return;
    const dirty = vscode.workspace.textDocuments.some((d) => d.uri.toString() === from.toString() && d.isDirty);
    if (dirty) return;
    const groups = (vscode.window as unknown as { tabGroups?: { all: { tabs: { input: unknown }[] }[]; close(tab: unknown): Thenable<boolean> } }).tabGroups;
    const Custom = (vscode as unknown as { TabInputCustom?: new (...a: never[]) => { uri: vscode.Uri; viewType: string } }).TabInputCustom;
    if (!groups || !Custom) return;
    for (const g of groups.all) {
      for (const tab of g.tabs) {
        const input = tab.input as { uri?: vscode.Uri; viewType?: string };
        if (tab.input instanceof Custom && input.viewType === DESIGNER_VIEW_TYPE && input.uri?.toString() === from.toString()) {
          await groups.close(tab);
          return;
        }
      }
    }
  }

  /** Opens (or focuses) a second designer panel that edits one list control's ItemTemplate. */
  private openTemplateEditor(document: vscode.TextDocument, listPath: string, title: string): void {
    const key = document.uri.toString() + '|' + listPath;
    const existing = this.templatePanels.get(key);
    if (existing) {
      existing.reveal(undefined, true);
      return;
    }
    const panel = vscode.window.createWebviewPanel('avaloniamaker.template', title, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: this.roots(document) });
    panel.webview.html = this.html(panel.webview);
    this.templatePanels.set(key, panel);
    this.addPanel(document, panel);
    panel.onDidDispose(() => this.templatePanels.delete(key));
    this.wirePanel(document, panel, { listPath });
  }

  // ------------------------------------------------------------------ html

  /** Where a designer UI page loads from: ui/ (plain files) and out/ui (the TypeScript bundles, scripts/build-ui.js). */
  private uiRoots(): vscode.Uri[] {
    return [vscode.Uri.joinPath(this.ctx.extensionUri, 'ui'), vscode.Uri.joinPath(this.ctx.extensionUri, 'out', 'ui')];
  }

  /**
   * A page of the designer UI. The designer page loads ui/host.js (the transport), the component kit
   * (out/ui/kit.js), then the designer; the gallery page shows every component in every state.
   */
  private html(webview: vscode.Webview, page: 'designer' | 'gallery' = 'designer'): string {
    const nonce = [...Array(24)].map(() => Math.floor(Math.random() * 36).toString(36)).join('');
    const uri = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, ...f.split('/'))).toString();
    const styles = page === 'gallery' ? ['ui/designer.css', 'out/ui/gallery.css'] : ['ui/designer.css', 'out/ui/kit.css'];
    const scripts = page === 'gallery' ? ['out/ui/gallery.js'] : ['ui/host.js', 'out/ui/kit.js', 'ui/toolPreviews.js', 'ui/designer.js'];
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
${styles.map((f) => `<link rel="stylesheet" href="${uri(f)}">`).join('\n')}
<title>${page === 'gallery' ? 'Component Gallery' : 'Avalonia UI Maker'}</title></head>
<body>${scripts.map((f) => `<script nonce="${nonce}" src="${uri(f)}"></script>`).join('')}</body></html>`;
  }

  /** Opens the component gallery: the designer UI's own components in every state, in the current theme. */
  openGallery(): void {
    const panel = vscode.window.createWebviewPanel('avaloniamaker.gallery', 'Component Gallery', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: this.uiRoots() });
    panel.webview.html = this.html(panel.webview, 'gallery');
  }
}
