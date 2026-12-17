import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ensureFolder, folderNamespace, folderProblem, projectFolders } from './folders';
import { listSystemFonts } from './systemFonts';
import { buildWebviewCatalog, controlDef, eventsFor } from './axaml/catalog';
import { makeReactive } from './axaml/reactive';
import { addAvaloniaPropertyMember, addCommandMember, findClassBody, maskCSharp, relayCommandSource, removeMemberFromCode, renameInBindings, renameMemberInCode, unusedMembers } from './axaml/codeBehind';
import { MemberInfo, MethodInfo, addHandlerStub, classifyType, ensureUsing, findMethod, namespaceOf, publicMethods, publicProperties, renameIdentifier, shortClassName, shortTypeName, splitTypeName, uniqueMethodName } from './axaml/codeBehind';
import { TextEdit, applyEdits, collectNames, eolOf, indentUnit, insertChild, nodeSnippet, removeNode, setAttr, setAttrs, uniquifyNames } from './axaml/edit';
import { Op, OpResult, applyOp, resolveHint, toWebviewTree } from './axaml/model';
import { encodeAttr } from './axaml/parser';
import { Gradient, gradientProblem, parseGradient } from './axaml/gradient';
import { AxamlNode, getAttr, localName, nodeAtPath, nodePath, parseAxaml, pathFromString, pathToString } from './axaml/parser';
import { classifyAxaml, findProjectFor, listFiles, readProject } from './projectInfo';
import { windowsAccent } from './accent';
import { setStateStyle } from './axaml/states';
import { readSizeRules, setSizeProps } from './axaml/responsive';
import { RESOURCE_KINDS, ResourceSpec, addResourceToApp, addResourceToElement, editStyleRule, setManySetters, removeResource, removeStyleClass, removeStyleRule, setBareLook, setListItemsBare, styleSelector, validateSpec } from './axaml/resources';
import { FONT_VALUE, fontFamilyName } from './axaml/fontFile';
import { setBrushTone, setRuleAnimation, setRuleTransitions, setClassTransitions, readRuleMotion } from './axaml/classStudio';
import { CONTROL_BASES, controlClassSource, validateClassName } from './axaml/controlClass';
import { FORM_KINDS, FormField, FormKind, ModelInfo, compatibleKinds, findModels, humanize } from './axaml/formGen';
import { VIEW_KINDS, namespaceOfView, rootNamespace } from './dotnetTools';
import { ControlProp, ControlSpec, PROP_TYPES, modelCs, specProblem, validIdentifier } from './axaml/controlGen';
import { ProjectControl, controlFromXClass, findCustomControls, mergeProjectControls, nsPrefixFor, readControlProperties } from './axaml/projectControls';
import { bindToRootName, exposeAttribute } from './axaml/rootBinding';
import { addComponentState, componentInfo, componentStates, createComponentClass, ensureComponentPrefix, isComponentText, recordState, removeComponentState, removeStateRules } from './axaml/component';

export const DESIGNER_VIEW_TYPE = 'avaloniamaker.designer';

/**
 * Applies an edit the designer made and, unless the avaloniamaker.autoSave setting is off, saves the files it changed
 * so the change is on disk without a manual save. A file that already had unsaved typing is left unsaved, so the
 * designer never writes text the person has not chosen to save.
 */
async function applyAndSave(we: vscode.WorkspaceEdit): Promise<boolean> {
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

/** Types in the System namespace that the designer can add as a property type. */
const SYSTEM_TYPES = new Set(['DateTime', 'DateOnly', 'TimeOnly', 'TimeSpan', 'DateTimeOffset', 'Guid', 'Uri']);

/** Value types that need no initializer when a non-nullable property is added. */
const VALUE_TYPES = new Set(['bool', 'int', 'long', 'short', 'byte', 'sbyte', 'uint', 'ulong', 'ushort', 'double', 'float', 'decimal', 'char', 'DateTime', 'DateOnly', 'TimeOnly', 'TimeSpan', 'DateTimeOffset', 'Guid']);

/** Identifies the ItemTemplate being edited by a template panel: the list control that owns it. */
export interface TemplateRef {
  listPath: string;
}

/** A named resource the property panel can reference with {DynamicResource Key}. */
export interface ResourceInfo {
  key: string;
  kind: 'brush' | 'color' | 'corner' | 'thickness' | 'number' | 'font' | 'style' | 'other';
  value: string;
  source: string;
  /** For a style: the setters it sets. */
  setters?: { property: string; value: string; element?: boolean }[];
  /** For a style: the transitions it eases its changes with, and the animation it plays when a control gets it. */
  transitions?: { property: string; ms: number; easing: string }[];
  animation?: { preset: string; ms: number; iter: number };
  /** Values that differ by theme variant (Light, Dark, Default), when the resource is in ThemeDictionaries. */
  themes?: Record<string, { value: string; gradient?: Gradient }>;
  /** For a gradient brush: its stops and settings, so the canvas can draw it. */
  gradient?: Gradient;
}

/**
 * Fluent theme keys. Only names confirmed to exist in Avalonia.Themes.Fluent 12.2 are listed here, so picking one
 * from the dropdown always resolves at runtime. The values are the light theme's, used to preview the key on the
 * canvas; the accent ones are replaced by the Windows accent colour when it can be read (see fluentResources).
 */
export const FLUENT_RESOURCES: ResourceInfo[] = [
  { key: 'SystemAccentColor', kind: 'color', value: '#0078D7', source: 'Fluent theme' },
  { key: 'SystemControlForegroundBaseHighBrush', kind: 'brush', value: '#000000', source: 'Fluent theme' },
  { key: 'SystemControlHighlightAccentBrush', kind: 'brush', value: '#0078D7', source: 'Fluent theme' },
  { key: 'SystemControlBackgroundChromeMediumLowBrush', kind: 'brush', value: '#F2F2F2', source: 'Fluent theme' },
  { key: 'SystemControlBackgroundChromeMediumBrush', kind: 'brush', value: '#E6E6E6', source: 'Fluent theme' },
  { key: 'SystemControlBackgroundAltHighBrush', kind: 'brush', value: '#FFFFFF', source: 'Fluent theme' },
  { key: 'ControlCornerRadius', kind: 'corner', value: '3', source: 'Fluent theme' },
];

let accentCache: string | null | undefined;
/** The Fluent keys with their preview values, the accent ones taking the system accent colour as Avalonia does. */
export function fluentResources(accent: () => string | undefined = windowsAccent): ResourceInfo[] {
  if (accentCache === undefined) accentCache = accent() ?? null;
  const a = accentCache ? accentCache.toUpperCase() : null;
  return FLUENT_RESOURCES.map((r) => (a && (r.key === 'SystemAccentColor' || r.key === 'SystemControlHighlightAccentBrush') ? { ...r, value: a } : { ...r }));
}

export interface BindInfo {
  className: string;
  source: string;
  /** String properties only (used by the quick pickers). */
  props: string[];
  /** Every public readable property of the data class. */
  members: MemberInfo[];
  /** True when the data class is the view's own code-behind class, so New property can write into it. */
  ownClass?: boolean;
  /** Members of the view's own code-behind class that nothing uses (no code or binding reference). */
  unused?: string[];
  /** Item types of the collection members, by short name. */
  types: Record<string, { ns: string; members: MemberInfo[] }>;
  /** Public methods a Command can be bound to (no parameter, or one). */
  methods?: MethodInfo[];
  /**
   * Inside an item template: the page around the list. A binding reaches it through `path`, such as
   * $parent[local:TodoList], so an item's Delete button can call the page's RemoveTask(task).
   */
  outer?: { className: string; path: string; members: MemberInfo[]; methods: MethodInfo[] };
}

interface OpsMessage {
  type: 'ops';
  ops: Op[];
  selectOnly?: boolean;
  keepSelection?: boolean;
  selectParent?: boolean;
  /** Property just bound with {Binding X}: make it notify and set up the data context. */
  bind?: string;
  /** Several properties bound at once. */
  binds?: string[];
}


/** The namespace of the class declared with this name anywhere in the document's project (any folder), or undefined. */
function classNamespaceInProject(document: vscode.TextDocument, short: string): string | undefined {
  const csproj = findProjectFor(document.uri.fsPath);
  const dir = csproj ? path.dirname(csproj) : path.dirname(document.uri.fsPath);
  const decl = new RegExp('\\b(?:class|record|struct)\\s+' + short + '\\b');
  const open = new Map<string, string>();
  for (const d of vscode.workspace.textDocuments) if (d.fileName.endsWith('.cs')) open.set(path.normalize(d.fileName).toLowerCase(), d.getText());
  for (const f of listFiles(dir, (n) => /\.cs$/i.test(n), 8)) {
    let text = open.get(path.normalize(f).toLowerCase());
    if (text === undefined) { try { text = fs.readFileSync(f, 'utf8'); } catch { continue; } }
    if (decl.test(maskCSharp(text))) return namespaceOf(text);
  }
  return undefined;
}

export class DesignerProvider implements vscode.CustomTextEditorProvider {
  /** Last designer that had focus, so commands from the title bar know which document to use. */
  static lastActive: vscode.Uri | undefined;
  private readonly panels = new Map<string, Set<vscode.WebviewPanel>>();
  private readonly templatePanels = new Map<string, vscode.WebviewPanel>();
  /** The whole-file designer panel of each document, used to know where a page was open. */
  private readonly mainPanels = new Map<string, vscode.WebviewPanel>();
  private readonly pageKinds = new Map<string, { mtime: number; kind: string; designable: boolean; xClass?: string; dataType?: string }>();
  private readonly csControls = new Map<string, { mtime: number; items: ProjectControl[] }>();

  private addPanel(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const k = document.uri.toString();
    if (!this.panels.has(k)) this.panels.set(k, new Set());
    this.panels.get(k)!.add(panel);
  }
  private removePanel(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const k = document.uri.toString();
    this.panels.get(k)?.delete(panel);
    if (this.panels.get(k)?.size === 0) this.panels.delete(k);
  }

  constructor(private readonly ctx: vscode.ExtensionContext) {}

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

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    const csprojForRoots = findProjectFor(document.uri.fsPath);
    panel.webview.options = { enableScripts: true, localResourceRoots: csprojForRoots ? [media, vscode.Uri.file(path.dirname(csprojForRoots))] : [media] };
    panel.webview.html = this.html(panel.webview, media);
    this.addPanel(document, panel);
    this.mainPanels.set(document.uri.toString(), panel);
    panel.onDidDispose(() => {
      if (this.mainPanels.get(document.uri.toString()) === panel) this.mainPanels.delete(document.uri.toString());
    });
    DesignerProvider.lastActive = document.uri;
    this.wirePanel(document, panel);
  }

  /** Connects a designer webview to the document. With tpl the panel edits one ItemTemplate instead of the whole file. */
  private wirePanel(document: vscode.TextDocument, panel: vscode.WebviewPanel, tpl?: TemplateRef): void {
    let timer: NodeJS.Timeout | undefined;
    let pendingSelect: string | null | undefined;
    let lastBindKey = '';
    const sendBindables = (force: boolean) => {
      const b = tpl ? this.bindablesForTemplate(document, tpl) : this.bindables(document);
      const key = JSON.stringify(b);
      if (!force && key === lastBindKey) return;
      lastBindKey = key;
      void panel.webview.postMessage({ type: 'bindables', info: b });
    };
    let lastResKey = '';
    let lastFontsKey = '';
    const sendResources = (force: boolean) => {
      const items = this.resourcesFor(document);
      const key = JSON.stringify(items);
      if (force || key !== lastResKey) {
        lastResKey = key;
        void panel.webview.postMessage({ type: 'resources', items });
      }
      const fonts = this.projectFonts(document, panel);
      const fk = JSON.stringify(fonts);
      if (force || fk !== lastFontsKey) {
        lastFontsKey = fk;
        void panel.webview.postMessage({ type: 'projectFonts', items: fonts });
      }
    };
    // the fonts installed on this computer, for the font menus: read once, in the background
    const sendSystemFonts = () => { void listSystemFonts().then((items) => { if (items.length) void panel.webview.postMessage({ type: 'systemFonts', items }); }); };
    sendSystemFonts();
    const sendFolders = () => {
      const cp = findProjectFor(document.uri.fsPath);
      const dir = cp ? path.dirname(cp) : undefined;
      void panel.webview.postMessage({ type: 'projectFolders', items: dir ? projectFolders(dir) : [''], root: dir ? rootNamespace(readProject(cp!) ?? ({ name: path.basename(cp!, '.csproj'), csproj: cp! } as never)) : '' });
    };
    sendFolders();
    const sendClasses = () => { void panel.webview.postMessage({ type: 'projectClasses', items: this.projectClassList(document) }); };
    sendClasses();
    let lastPagesKey = '';
    const sendPages = (force: boolean) => {
      if (tpl) return;
      const items = this.listPages(document);
      const csproj = findProjectFor(document.uri.fsPath);
      const msg = { type: 'pages', current: document.uri.fsPath, items, project: csproj ? path.basename(csproj, '.csproj') : '' };
      const key = JSON.stringify(msg);
      if (!force && key === lastPagesKey) return;
      lastPagesKey = key;
      void panel.webview.postMessage(msg);
    };
    let lastControlsKey = '';
    const sendControls = (force: boolean) => {
      if (tpl) return;
      const items = this.projectControls(document);
      const trees = this.controlTrees(document);
      const key = JSON.stringify([items, trees]);
      if (!force && key === lastControlsKey) return;
      lastControlsKey = key;
      void panel.webview.postMessage({ type: 'projectControls', items, trees });
    };
    let pagesTimer: NodeJS.Timeout | undefined;
    const pagesSoon = () => {
      if (pagesTimer) clearTimeout(pagesTimer);
      pagesTimer = setTimeout(() => { sendPages(false); sendControls(false); }, 150);
    };
    const pageWatcher = !tpl && typeof vscode.workspace.createFileSystemWatcher === 'function' ? vscode.workspace.createFileSystemWatcher('**/*.axaml') : undefined;
    const watchSubs = pageWatcher ? [pageWatcher, pageWatcher.onDidCreate(pagesSoon), pageWatcher.onDidDelete(pagesSoon)] : [];
    const push = (selectPath?: string | null) => {
      void panel.webview.postMessage(this.docMessage(document, selectPath, tpl));
      // the data class only changes when x:DataType does, so skip the file scan otherwise
      if (this.dataTypeKey(document, tpl) !== lastDataTypeKey) {
        lastDataTypeKey = this.dataTypeKey(document, tpl);
        sendBindables(false);
      }
    };
    let lastDataTypeKey = '';
    const saveSub = vscode.workspace.onDidSaveTextDocument((d) => {
      if (d.fileName.endsWith('.axaml')) sendResources(false);
      // a component's states live in its code-behind
      if (!tpl && d.fileName.toLowerCase() === (document.uri.fsPath + '.cs').toLowerCase() && isComponentText(document.getText())) push();
      if (d.fileName.endsWith('.cs')) {
        sendClasses();
        sendBindables(false);
        // a changed item class can make an open template out of date
        if (tpl) push();
      }
    });

    const changeSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== document.uri.toString() || e.contentChanges.length === 0) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        push(pendingSelect);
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
      watchSubs.forEach((w) => w.dispose());
      if (pagesTimer) clearTimeout(pagesTimer);
      if (timer) clearTimeout(timer);
      this.removePanel(document, panel);
    });

    panel.webview.onDidReceiveMessage(async (msg) => {
      try {
        switch (msg.type) {
          case 'loadFormModels':
            await panel.webview.postMessage({ type: 'formModels', items: this.formModels(document).map((m) => Object.assign({}, m, { fields: m.fields.map((f) => Object.assign({}, f, { kinds: compatibleKinds(f.kind) })) })) });
            break;
          case 'createForm':
            await this.createForm(document, msg);
            break;
          case 'createControl':
            await this.createControl(document, msg);
            break;
          case 'createModelClass':
            await this.addModelClass(document, msg);
            sendFolders();
            sendClasses();
            break;
          case 'createComponent':
            await vscode.commands.executeCommand('avaloniamaker.createComponent', document.uri);
            break;
          case 'compRecord': {
            const sel = await this.compRecord(document, msg);
            if (sel !== undefined) pendingSelect = sel;
            break;
          }
          case 'compClass': {
            const made = await this.compClass(document, msg);
            if (made) {
              pendingSelect = made.path;
              await panel.webview.postMessage({ type: 'compOpenClass', ctlType: made.type, cls: made.cls, path: made.path });
            }
            break;
          }
          case 'compAddState': {
            const pc = await this.compAddState(document, String(msg.label ?? ''));
            if (pc) {
              push();
              await panel.webview.postMessage({ type: 'compStateAdded', pc });
            }
            break;
          }
          case 'compRemoveState':
            if (await this.compRemoveState(document, String(msg.pc ?? ''))) push();
            break;
          case 'loadIcons':
            await panel.webview.postMessage({ type: 'icons', items: this.icons() });
            break;
          case 'ready':
            sendSystemFonts();
            sendFolders();
            sendClasses();
            await panel.webview.postMessage({
              type: 'init',
              catalog: buildWebviewCatalog(),
              gridSize: vscode.workspace.getConfiguration('avaloniamaker').get<number>('gridSize', 8),
            });
            // accent: the Windows accent color when the setting says "system"; otherwise the designer's default blue
            const accentMode = vscode.workspace.getConfiguration('avaloniamaker').get<string>('accent', 'system');
            await panel.webview.postMessage({ type: 'accent', color: accentMode === 'system' ? windowsAccent() : undefined });
            lastDataTypeKey = this.dataTypeKey(document, tpl);
            push();
            sendBindables(true);
            sendPages(true);
            sendControls(true);
            sendResources(true);
            break;
          case 'ops': {
            const sel = await this.applyOps(document, msg as OpsMessage);
            pendingSelect = sel;
            for (const name of new Set([...((msg as OpsMessage).bind ? [(msg as OpsMessage).bind as string] : []), ...((msg as OpsMessage).binds ?? [])])) {
              // a property the view registers itself (StyledProperty) is bound through the view's name, not DataContext
              if (!tpl && (await this.bindStyledProperty(document, name))) continue;
              await this.makeBindingWork(document, name, tpl);
            }
            // the change event may already have fired; push explicitly when it did not
            setTimeout(() => {
              if (pendingSelect !== undefined) {
                push(pendingSelect);
                pendingSelect = undefined;
              }
            }, 80);
            break;
          }
          case 'setGradient':
            await this.setGradient(document, Array.isArray(msg.paths) ? msg.paths.map(String) : [], String(msg.prop ?? ''), String(msg.xml ?? ''));
            break;
          case 'setDesignData':
            await this.setDesignData(document, String(msg.path ?? ''), String(msg.itemType ?? ''), msg.values && typeof msg.values === 'object' ? (msg.values as Record<string, unknown>) : {});
            break;
          case 'setItemType':
            await this.retypeTemplate(document, msg.path, String(msg.itemType ?? ''));
            break;
          case 'createItemTemplate':
            await this.createItemTemplate(document, msg.path, msg.itemType, msg.prop, msg.control);
            if (msg.edit) await this.openTemplateEditor(document, msg.path);
            break;
          case 'openPage': {
            // only AXAML files of this project can be opened from the page bar
            const known = this.listPages(document).find((pg) => pg.file === msg.file);
            if (known) await this.openPage(vscode.Uri.file(known.file), document.uri);
            break;
          }
          case 'newPage':
            if ((VIEW_KINDS as string[]).includes(msg.kind)) await vscode.commands.executeCommand('avaloniamaker.addPage', msg.kind, document.uri);
            break;
          case 'duplicatePage':
            await vscode.commands.executeCommand('avaloniamaker.duplicateView', document.uri);
            break;
          case 'addControlClass':
            await this.addControlClass(document, msg);
            break;
          case 'editStyle':
            await this.editStyle(document, msg);
            break;
          case 'addResource':
            await this.addResource(document, msg);
            break;
          case 'addResources':
            await this.addResources(document, msg);
            break;
          case 'saveColorResource':
            await this.saveColorResource(document, msg);
            break;
          case 'setBrushTone':
            await this.setBrushToneIn(document, msg);
            break;
          case 'removeStyleClass':
            await this.removeStyleClass(document, msg);
            break;
          case 'deleteResource':
            await this.deleteResource(document, msg);
            break;
          case 'moveToClass':
            await this.moveToClass(document, msg);
            break;
          case 'setSizeProps': {
            // values for every size that came with it (names, the page's own) go first, in this same turn
            if (Array.isArray(msg.ops) && msg.ops.length) await this.applyOps(document, { type: 'ops', ops: msg.ops } as unknown as OpsMessage);
            const sel = await this.setSizeProps(document, Array.isArray(msg.paths) ? msg.paths.map(String) : [], String(msg.range ?? ''), (msg.changes ?? {}) as Record<string, string | null>);
            if (sel !== undefined) {
              pendingSelect = sel;
              setTimeout(() => {
                if (pendingSelect !== undefined) {
                  push(pendingSelect);
                  pendingSelect = undefined;
                }
              }, 80);
            }
            break;
          }
          case 'setStateStyle':
            await this.setStateStyle(document, String(msg.path ?? ''), String(msg.state ?? ''), String(msg.property ?? ''), String(msg.value ?? ''));
            break;
          case 'renameMember':
            await this.renameMember(document, String(msg.from ?? ''), String(msg.to ?? ''));
            break;
          case 'removeMember':
            await this.removeMember(document, String(msg.name ?? ''));
            break;
          case 'addStyledProperty':
            await this.addAvaloniaProperty(document, String(msg.name ?? ''), String(msg.valueType ?? ''), 'styled', msg.twoWay !== false);
            break;
          case 'exposeProperty':
            await this.exposeProperty(document, String(msg.path ?? ''), String(msg.prop ?? ''), String(msg.name ?? ''), String(msg.valueType ?? ''), msg.twoWay !== false);
            break;
          case 'addAttachedProperty':
            await this.addAvaloniaProperty(document, String(msg.name ?? ''), String(msg.valueType ?? ''), 'attached');
            break;
          case 'addCommand':
            await this.addCommand(document, String(msg.name ?? ''));
            break;
          case 'addProperty':
            await this.addProperty(document, String(msg.name ?? ''), String(msg.valueType ?? ''));
            break;
          case 'retypeTemplate':
            await this.retypeTemplate(document, tpl ? tpl.listPath : msg.path);
            break;
          case 'openTemplate':
            await this.openTemplateEditor(document, msg.path);
            break;
          case 'wireEvent':
            await this.wireEvent(document, msg.path, msg.event, msg.handler);
            break;
          case 'openClassFile': {
            const cp = findProjectFor(document.uri.fsPath);
            const target = cp ? path.join(path.dirname(cp), ...String(msg.file ?? '').split('/')) : '';
            if (cp && /\.cs$/i.test(target) && !path.relative(path.dirname(cp), target).startsWith('..') && fs.existsSync(target)) await vscode.window.showTextDocument(vscode.Uri.file(target), { viewColumn: vscode.ViewColumn.Beside, preview: false });
            break;
          }
          case 'openCode':
            await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, preview: false });
            break;
          case 'copy':
            await this.copy(document, msg.paths, !!msg.cut, panel);
            break;
          case 'paste':
            pendingSelect = await this.paste(document, msg.parent, msg.index, panel);
            break;
          case 'pickImage':
            await this.pickImage(document, msg.paths, msg.prop, panel);
            break;
          case 'importFont':
            await this.importFont(document, panel);
            sendResources(true);
            break;
          case 'undo':
            await vscode.commands.executeCommand('undo');
            break;
          case 'redo':
            await vscode.commands.executeCommand('redo');
            break;
          default:
            break;
        }
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        void panel.webview.postMessage({ type: 'toast', message: `Designer error: ${m}` });
      }
    });
  }

  // ------------------------------------------------------------------ binding sources

  private dataTypeKey(document: vscode.TextDocument, tpl?: TemplateRef): string {
    const root = parseAxaml(document.getText()).root;
    if (!root) return '';
    if (tpl) return getAttr(this.findTemplateNode(root, tpl.listPath) ?? root, 'x:DataType')?.value ?? '';
    return (getAttr(root, 'x:DataType')?.value ?? '') + '|' + (getAttr(root, 'x:Class')?.value ?? '');
  }

  /**
   * The class whose public string properties can be bound: the x:DataType of the root when present,
   * otherwise the view's own code-behind class. Source files are read from the project folder,
   * preferring unsaved editor content.
   */
  bindables(document: vscode.TextDocument): BindInfo | null {
    const root = parseAxaml(document.getText()).root;
    if (!root) return null;
    const dataType = getAttr(root, 'x:DataType')?.value;
    const xClass = getAttr(root, 'x:Class')?.value;
    let className: string | undefined;
    let source = '';
    if (dataType) {
      const t = dataType.replace(/^\{x:Type\s+/, '').replace(/\}$/, '').trim();
      className = shortClassName(t.includes(':') ? t.slice(t.indexOf(':') + 1) : t);
      source = 'x:DataType';
    } else if (xClass) {
      className = shortClassName(xClass);
      source = 'code-behind';
    }
    if (!className || !/^[A-Za-z_]\w*$/.test(className)) return null;
    const info = this.bindInfoFor(document, className, source);
    const ownClass = !!xClass && shortClassName(xClass) === className;
    const unused = ownClass ? this.unusedFor(document, className) : [];
    return { ...info, ownClass, unused };
  }

  /** Members of a class (and of the item types of its collections) read from the project's C# files. */
  private bindInfoFor(document: vscode.TextDocument, className: string, source: string): BindInfo {
    const csproj = findProjectFor(document.uri.fsPath);
    const dir = csproj ? path.dirname(csproj) : path.dirname(document.uri.fsPath);
    const open = new Map<string, string>();
    for (const d of vscode.workspace.textDocuments) if (d.fileName.endsWith('.cs')) open.set(path.normalize(d.fileName).toLowerCase(), d.getText());
    const texts: string[] = [];
    for (const f of listFiles(dir, (n) => n.endsWith('.cs'))) {
      let text = open.get(path.normalize(f).toLowerCase());
      if (text === undefined) {
        try {
          text = fs.readFileSync(f, 'utf8');
        } catch {
          continue;
        }
      }
      texts.push(text);
    }
    const membersOf = (name: string): MemberInfo[] => {
      const seen = new Map<string, MemberInfo>();
      for (const t of texts) {
        if (!t.includes(name)) continue;
        for (const m of publicProperties(t, name)) if (!seen.has(m.name)) seen.set(m.name, m);
      }
      return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
    };
    const members = membersOf(className);
    const methods: MethodInfo[] = [];
    for (const t of texts) {
      if (!t.includes(className)) continue;
      for (const m of publicMethods(t, className)) if (!methods.some((x) => x.name === m.name)) methods.push(m);
    }
    methods.sort((a, b) => a.name.localeCompare(b.name));
    // members of the item type of every collection, one level deep, with the namespace to import
    const types: Record<string, { ns: string; members: MemberInfo[] }> = {};
    for (const m of members) {
      if (m.kind !== 'collection' || !m.itemType) continue;
      const short = shortTypeName(m.itemType);
      if (types[short] || classifyType(m.itemType).kind !== 'other') continue;
      const decl = new RegExp('\\b(?:class|record|struct)\\s+(?:class\\s+|struct\\s+)?' + short + '\\b');
      const file = texts.find((t) => decl.test(t));
      if (file) types[short] = { ns: namespaceOf(file), members: membersOf(short) };
    }
    return { className, source, props: members.filter((m) => m.kind === 'string').map((m) => m.name), members, types, methods };
  }

  /**
   * Exposes a property of a control inside the view as a property of the view: adds the StyledProperty to the
   * code-behind (starting with the value the control has now, when it is a plain value) and binds the control's
   * property to it through the view's name, so a page that uses the view can set it.
   */
  async exposeProperty(document: vscode.TextDocument, nodePath: string, prop: string, name: string, valueType: string, twoWay: boolean): Promise<boolean> {
    const root = parseAxaml(document.getText()).root;
    const node = root && nodePath ? nodeAtPath(root, pathFromString(nodePath)) : null;
    if (!root || !node || node === root) { this.toast(document, 'Select a control inside the view to expose one of its properties.'); return false; }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prop)) return false;
    const current = getAttr(node, prop)?.value;
    if (current !== undefined && /^\{\s*(?:Reflection)?Binding\b/.test(current)) { this.toast(document, prop + ' is already bound. Clear its binding first.'); return false; }
    const initial = current !== undefined && !current.startsWith('{') ? current : undefined;
    if (!(await this.addAvaloniaProperty(document, name, valueType, 'styled', twoWay, initial))) return false;
    const text = document.getText();
    const out = exposeAttribute(text, nodePath, prop, name);
    if (out === null) return false;
    const we = new vscode.WorkspaceEdit();
    we.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), out);
    await applyAndSave(we);
    this.toast(document, 'Exposed ' + prop + ' of ' + (node.name.split(':').pop() ?? 'the control') + ' as ' + name + '. Set it where the view is used: ' + name + '="...".');
    return true;
  }

  /**
   * For a property the view registers as a StyledProperty: the binding {Binding Name} the designer wrote is changed to
   * {Binding #Root.Name} and the root gets x:Name="Root" (or keeps its own name). A styled property already raises
   * its own change notification, so nothing is added to the code-behind. False when Name is not such a property.
   */
  async bindStyledProperty(document: vscode.TextDocument, name: string): Promise<boolean> {
    const root = parseAxaml(document.getText()).root;
    const xClass = root ? getAttr(root, 'x:Class')?.value : undefined;
    const csUri = this.codeBehindUri(document);
    if (!root || !xClass || !fs.existsSync(csUri.fsPath)) return false;
    const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === csUri.toString());
    const src = open ? open.getText() : fs.readFileSync(csUri.fsPath, 'utf8');
    if (!readControlProperties(src, shortClassName(xClass)).some((p) => p.name === name)) return false;
    const text = document.getText();
    const out = bindToRootName(text, name);
    if (out !== null && out !== text) {
      const we = new vscode.WorkspaceEdit();
      we.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), out);
      await applyAndSave(we);
    }
    return true;
  }

  /**
   * After {Binding Name} is written: make the data class raise PropertyChanged for Name, and for a view bound
   * to its own code-behind set DataContext and (with compiled bindings) x:DataType, so the binding is live.
   */
  async makeBindingWork(document: vscode.TextDocument, prop: string, tpl?: TemplateRef): Promise<void> {
    const info = tpl ? this.bindablesForTemplate(document, tpl) : this.bindables(document);
    const root = parseAxaml(document.getText()).root;
    if (!info || !root) return;
    const xClass = getAttr(root, 'x:Class')?.value;
    const viewClass = xClass ? shortClassName(xClass) : undefined;
    // inside an ItemTemplate the context is the item class, never the view itself
    const isView = !tpl && info.className === viewClass;
    const csproj = findProjectFor(document.uri.fsPath);
    const proj = csproj ? readProject(csproj) : undefined;
    const nullable = proj?.nullable ?? true;
    const cbUri = this.codeBehindUri(document);

    // candidate source files: the code-behind first, then every project file declaring the class
    const files: string[] = [];
    if (isView && fs.existsSync(cbUri.fsPath)) files.push(cbUri.fsPath);
    const dir = proj ? proj.dir : path.dirname(document.uri.fsPath);
    for (const f of listFiles(dir, (n) => n.endsWith('.cs'))) {
      if (!files.some((x) => path.normalize(x).toLowerCase() === path.normalize(f).toLowerCase())) files.push(f);
    }
    const messages: string[] = [];
    for (const f of files) {
      const uri = vscode.Uri.file(f);
      const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath.toLowerCase() === f.toLowerCase());
      let text: string;
      try {
        text = open ? open.getText() : fs.readFileSync(f, 'utf8');
      } catch {
        continue;
      }
      if (!new RegExp('\\bclass\\s+' + info.className + '\\b').test(text)) continue;
      if (!publicProperties(text, info.className).some((m) => m.name === prop)) continue;
      // collections notify through their own change events, so only DataContext is needed
      const member = info.members.find((m) => m.name === prop);
      const res = makeReactive(text, info.className, prop, { setDataContext: isView, nullable, notify: member?.kind !== 'collection' });
      if (!res) continue;
      if (res.changed) {
        const csDoc = open ?? (await vscode.workspace.openTextDocument(uri));
        const we = new vscode.WorkspaceEdit();
        we.replace(uri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(csDoc.getText().length)), res.text);
        await applyAndSave(we);
        messages.push('Made ' + prop + ' notify changes in ' + path.basename(f) + (isView ? ' and set DataContext' : '') + (vscode.workspace.getConfiguration('avaloniamaker').get<boolean>('autoSave', true) ? '.' : '. Save the file to keep it.'));
      }
      messages.push(...res.notes);
      break;
    }

    // compiled bindings need x:DataType on the root; a view bound to itself uses its own class
    if (isView && !getAttr(root, 'x:DataType') && xClass && xClass.includes('.') && proj && /<AvaloniaUseCompiledBindingsByDefault>\s*true\s*</i.test(fs.readFileSync(proj.csproj, 'utf8'))) {
      const ns = xClass.slice(0, xClass.lastIndexOf('.'));
      const { prefix, changes } = nsPrefixFor(root, ns);
      changes['x:DataType'] = prefix + ':' + (viewClass as string);
      await this.applyEditsToDoc(document, setAttrs(document.getText(), root, changes));
      messages.push('Added x:DataType so the compiled binding builds.');
    }
    if (messages.length) this.toast(document, messages.join(' '));
  }

  // ------------------------------------------------------------------ pages

  /** Every Window and UserControl of the project that owns the document, for the designer's page bar. */
  listPages(document: vscode.TextDocument): { file: string; name: string; kind: string; rel: string }[] {
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) return [{ file: document.uri.fsPath, name: path.basename(document.uri.fsPath, '.axaml'), kind: 'Window', rel: path.basename(document.uri.fsPath) }];
    const dir = path.dirname(csproj);
    const out: { file: string; name: string; kind: string; rel: string }[] = [];
    for (const f of listFiles(dir, (n) => n.toLowerCase().endsWith('.axaml'))) {
      let mtime = 0;
      try {
        mtime = fs.statSync(f).mtimeMs;
      } catch {
        continue;
      }
      let c = this.pageKinds.get(f);
      if (!c || c.mtime !== mtime) {
        const info = classifyAxaml(f);
        c = { mtime, kind: info.kind, designable: info.designable, xClass: info.xClass, dataType: info.dataType };
        this.pageKinds.set(f, c);
      }
      if (!c.designable) continue;
      const shown = c.kind === 'Window' || c.kind === 'Page' ? c.kind : 'UserControl';
      out.push({ file: f, name: path.basename(f, '.axaml'), kind: shown, rel: path.relative(dir, f) });
    }
    return out;
  }

  /**
   * The controls this project defines, for the toolbox: its UserControls (from the x:Class of their AXAML, except
   * the page being designed) and C# classes that derive from an Avalonia control.
   */
  /** The drawing of every UserControl of the project by element name, so a page can show them where they are used. */
  controlTrees(document: vscode.TextDocument): Record<string, ReturnType<typeof toWebviewTree>> {
    const out: Record<string, ReturnType<typeof toWebviewTree>> = {};
    if (!findProjectFor(document.uri.fsPath)) return out;
    const open = new Map<string, string>();
    for (const d of vscode.workspace.textDocuments) if (d.fileName.endsWith('.axaml')) open.set(path.normalize(d.fileName).toLowerCase(), d.getText());
    for (const pg of this.listPages(document)) {
      if (pg.kind !== 'UserControl' || path.resolve(pg.file) === path.resolve(document.uri.fsPath)) continue;
      const xClass = this.pageKinds.get(pg.file)?.xClass;
      if (!xClass) continue;
      let text = open.get(path.normalize(pg.file).toLowerCase());
      try {
        if (text === undefined) text = fs.statSync(pg.file).size < 200_000 ? fs.readFileSync(pg.file, 'utf8') : '';
      } catch {
        continue;
      }
      const root = text ? parseAxaml(text).root : null;
      if (root) out[shortClassName(xClass)] = toWebviewTree(root);
    }
    return out;
  }

  projectControls(document: vscode.TextDocument): ProjectControl[] {
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) return [];
    const dir = path.dirname(csproj);
    const fromAxaml: ProjectControl[] = [];
    for (const pg of this.listPages(document)) {
      if (pg.kind !== 'UserControl' || path.resolve(pg.file) === path.resolve(document.uri.fsPath)) continue;
      const known = this.pageKinds.get(pg.file);
      const c = controlFromXClass(known?.xClass, pg.rel, 'UserControl', known?.dataType);
      if (!c) continue;
      // its properties are registered in the code-behind file (Name.axaml.cs)
      try {
        const cb = pg.file + '.cs';
        const open = vscode.workspace.textDocuments.find((d) => path.normalize(d.fileName).toLowerCase() === path.normalize(cb).toLowerCase());
        const src = open ? open.getText() : fs.existsSync(cb) && fs.statSync(cb).size < 400_000 ? fs.readFileSync(cb, 'utf8') : '';
        const props = src ? readControlProperties(src, c.tag) : [];
        if (props.length) c.props = props;
      } catch {
        // no code-behind: the control has no properties of its own
      }
      fromAxaml.push(c);
    }
    const fromCs: ProjectControl[] = [];
    for (const f of listFiles(dir, (n) => /\.cs$/i.test(n) && !/\.(axaml|designer|g|g\.i)\.cs$/i.test(n), 8).slice(0, 800)) {
      let mtime = 0;
      try {
        mtime = fs.statSync(f).mtimeMs;
      } catch {
        continue;
      }
      let c = this.csControls.get(f);
      if (!c || c.mtime !== mtime) {
        let items: ProjectControl[] = [];
        try {
          items = mtime > 0 && fs.statSync(f).size < 400_000 ? findCustomControls([{ file: path.relative(dir, f), text: fs.readFileSync(f, 'utf8') }]) : [];
        } catch {
          items = [];
        }
        c = { mtime, items };
        this.csControls.set(f, c);
      }
      fromCs.push(...c.items);
    }
    return mergeProjectControls(fromAxaml, fromCs);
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

  /** The DataTemplate inside <List.ItemTemplate> of the control at listPath, or null. */
  findTemplateNode(root: AxamlNode, listPath: string): AxamlNode | null {
    const list = nodeAtPath(root, pathFromString(listPath));
    if (!list) return null;
    const holder = list.children.find((c) => /\.ItemTemplate$/.test(c.name));
    return holder?.children.find((c) => localName(c.name) === 'DataTemplate') ?? null;
  }

  /** Binding context of an ItemTemplate: the class named by the DataTemplate's x:DataType. */
  bindablesForTemplate(document: vscode.TextDocument, tpl: TemplateRef): BindInfo | null {
    const root = parseAxaml(document.getText()).root;
    const dt = root ? this.findTemplateNode(root, tpl.listPath) : null;
    const raw = dt ? getAttr(dt, 'x:DataType')?.value : undefined;
    if (!raw) return null;
    const t = raw.replace(/^\{x:Type\s+/, '').replace(/\}$/, '').trim();
    const className = shortClassName(t.includes(':') ? t.slice(t.indexOf(':') + 1) : t);
    if (!/^[A-Za-z_]\w*$/.test(className)) return null;
    const info = this.bindInfoFor(document, className, 'DataTemplate x:DataType');
    const outer = root ? this.outerScope(document, root) : undefined;
    return outer ? { ...info, outer } : info;
  }

  /**
   * The page around an item template, as a binding inside the item reaches it: $parent[prefix:View] finds the view
   * control, and when the view's data is a view model (x:DataType) its DataContext is cast to that type.
   * Undefined when the view's namespace has no xmlns prefix to name it with.
   */
  private outerScope(document: vscode.TextDocument, root: AxamlNode): BindInfo['outer'] {
    const page = this.bindables(document);
    const xClass = getAttr(root, 'x:Class')?.value;
    if (!page || !xClass || !xClass.includes('.')) return undefined;
    const ns = xClass.slice(0, xClass.lastIndexOf('.'));
    const pref = root.attrs.find((a) => a.name.startsWith('xmlns:') && (a.value === 'using:' + ns || new RegExp('^clr-namespace:' + ns.replace(/\./g, '\\.') + '(;|$)').test(a.value)));
    if (!pref) return undefined;
    const view = pref.name.slice(6) + ':' + shortClassName(xClass);
    const dataType = getAttr(root, 'x:DataType')?.value;
    const isView = page.source === 'code-behind' || (dataType !== undefined && shortClassName(dataType.replace(/^.*:/, '')) === shortClassName(xClass));
    const path = isView || !dataType ? '$parent[' + view + ']' : '$parent[' + view + '].((' + dataType + ')DataContext)';
    return { className: page.className, path, members: page.members, methods: page.methods ?? [] };
  }

  /** Opens (or focuses) a second designer panel that edits one list control's ItemTemplate. */
  async openTemplateEditor(document: vscode.TextDocument, listPath: string): Promise<void> {
    const root = parseAxaml(document.getText()).root;
    const dt = root ? this.findTemplateNode(root, listPath) : null;
    if (!root || !dt) {
      this.toast(document, 'This control has no ItemTemplate yet. Create one first.');
      return;
    }
    const key = document.uri.toString() + '|' + listPath;
    const existing = this.templatePanels.get(key);
    if (existing) {
      existing.reveal(undefined, true);
      return;
    }
    const list = nodeAtPath(root, pathFromString(listPath));
    const name = list ? (getAttr(list, 'x:Name')?.value ?? getAttr(list, 'Name')?.value ?? localName(list.name)) : 'list';
    const media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel('avaloniamaker.template', 'Item template: ' + name, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: findProjectFor(document.uri.fsPath) ? [media, vscode.Uri.file(path.dirname(findProjectFor(document.uri.fsPath) as string))] : [media] });
    panel.webview.html = this.html(panel.webview, media);
    this.templatePanels.set(key, panel);
    this.addPanel(document, panel);
    panel.onDidDispose(() => this.templatePanels.delete(key));
    this.wirePanel(document, panel, { listPath });
  }

  /**
   * Adds a Binding ItemTemplate to a list control (ListBox, ComboBox, ItemsControl): a DataTemplate whose
   * x:DataType is the item type, showing one property (or the item itself for strings and numbers).
   */
  private static readonly PRIMITIVE_X: Record<string, string> = { string: 'x:String', String: 'x:String', int: 'x:Int32', Int32: 'x:Int32', long: 'x:Int64', Int64: 'x:Int64', short: 'x:Int16', byte: 'x:Byte', double: 'x:Double', Double: 'x:Double', float: 'x:Single', decimal: 'x:Decimal', bool: 'x:Boolean', Boolean: 'x:Boolean' };

  /** The x:DataType text for an item type (x:String, local:TodoTask) plus any xmlns it needs, or an error to show. */
  private resolveItemDataType(document: vscode.TextDocument, root: AxamlNode, itemType: string): { dataType?: string; nsChanges: Record<string, string>; members?: MemberInfo[]; error?: string } {
    const short = shortTypeName(itemType);
    if (classifyType(itemType).kind !== 'other') return { dataType: DesignerProvider.PRIMITIVE_X[itemType.replace(/\?$/, '')], nsChanges: {} };
    let t: { ns: string; members: MemberInfo[] } | undefined = this.bindables(document)?.types[short];
    if (!t) {
      // a class the page does not reference itself, picked as the item type: look in the whole project
      const found = this.formModels(document).find((m) => m.name === short);
      if (found) t = { ns: found.ns, members: this.bindInfoFor(document, short, 'x:DataType').members };
    }
    if (!t) {
      // a class with no property a form can edit yet, or one the page does not reference: look at every declaration
      const ns = classNamespaceInProject(document, short);
      if (ns !== undefined) t = { ns, members: this.bindInfoFor(document, short, 'x:DataType').members };
    }
    if (!t) return { nsChanges: {}, error: 'Could not find the class ' + short + ' in the project (looked in every folder). Create it from Code-behind, Create class.' };
    if (!t.ns) return { nsChanges: {}, error: short + ' is in the global namespace, so x:DataType cannot be written for it.' };
    const r = nsPrefixFor(root, t.ns);
    return { dataType: r.prefix + ':' + short, nsChanges: r.changes, members: t.members };
  }

  /** The item type of the list's ItemsSource binding, when it binds to a collection property of the view. */
  expectedItemType(document: vscode.TextDocument, root: AxamlNode, listPath: string): string | undefined {
    const list = nodeAtPath(root, pathFromString(listPath));
    const src = list ? getAttr(list, 'ItemsSource')?.value : undefined;
    const m = src ? /^\{\s*(?:Reflection)?Binding\s+(?:Path=)?([A-Za-z_]\w*)\s*[,}]/.exec(src) : null;
    if (!m) return undefined;
    const mem = this.bindables(document)?.members.find((x) => x.name === m[1]);
    return mem && mem.kind === 'collection' ? mem.itemType : undefined;
  }

  /** Describes a template whose x:DataType no longer matches the list's item type, or null when it is current. */
  staleTemplate(document: vscode.TextDocument, root: AxamlNode, listPath: string): { expected: string; current: string } | null {
    const dt = this.findTemplateNode(root, listPath);
    const itemType = this.expectedItemType(document, root, listPath);
    if (!dt || !itemType) return null;
    const r = this.resolveItemDataType(document, root, itemType);
    const current = getAttr(dt, 'x:DataType')?.value ?? '';
    if (!r.dataType || r.error || r.dataType === current) return null;
    return { expected: shortTypeName(itemType), current: current.includes(':') ? current.slice(current.indexOf(':') + 1) : current || 'none' };
  }

  /** Points the template at the list's current item type and moves default {Binding .} bindings to a sensible field. */
  async retypeTemplate(document: vscode.TextDocument, listPath: string, chosen?: string): Promise<void> {
    const root = parseAxaml(document.getText()).root;
    const itemType = chosen || (root ? this.expectedItemType(document, root, listPath) : undefined);
    if (!root || !itemType) {
      this.toast(document, 'Pick the item type, or bind the list ItemsSource to a collection property.');
      return;
    }
    const r = this.resolveItemDataType(document, root, itemType);
    if (r.error || !r.dataType) {
      this.toast(document, r.error ?? 'Cannot write x:DataType for ' + itemType + '.');
      return;
    }
    if (Object.keys(r.nsChanges).length) await this.applyEditsToDoc(document, setAttrs(document.getText(), root, r.nsChanges));
    const fresh = parseAxaml(document.getText()).root;
    const dt = fresh ? this.findTemplateNode(fresh, listPath) : null;
    if (!fresh || !dt) return;
    const text = document.getText();
    const edits: TextEdit[] = setAttrs(text, dt, { 'x:DataType': r.dataType });
    let moved = 0;
    if (r.members?.length) {
      const strings = r.members.filter((m) => m.kind === 'string');
      const prop = strings.find((m) => /^(title|name|text|label|header|caption)$/i.test(m.name))?.name ?? strings[0]?.name ?? r.members[0].name;
      const visit = (n: AxamlNode) => {
        for (const a of n.attrs) {
          const m = /^\{\s*(?:Reflection)?Binding\s+\.\s*([,}][\s\S]*)$/.exec(a.value);
          if (m) {
            edits.push(...setAttrs(text, n, { [a.name]: '{Binding ' + prop + m[1] }));
            moved++;
          }
        }
        n.children.forEach(visit);
      };
      dt.children.forEach(visit);
    }
    await this.applyEditsToDoc(document, edits);
    this.toast(document, 'Template now uses ' + shortTypeName(itemType) + (moved ? ', and ' + moved + ' binding' + (moved > 1 ? 's' : '') + ' moved from the item to a field' : '. Rebind the controls to its fields') + '.');
  }

  /**
   * Writes a gradient brush as the property element of each control, such as <Border.Background>, replacing a value
   * written as an attribute or as another element. With no xml the property is cleared.
   */
  async setGradient(document: vscode.TextDocument, paths: string[], prop: string, xml: string): Promise<void> {
    if (!/^[A-Za-z_]\w*$/.test(prop) || !paths.length) return;
    xml = xml.trim();
    const problem = xml ? gradientProblem(xml) : null;
    if (problem) {
      this.toast(document, problem);
      return;
    }
    // the last control in the file first, so the paths of the others stay right
    const nodes = paths.map((p) => ({ p, n: nodeAtPath(parseAxaml(document.getText()).root, pathFromString(p)) })).filter((x) => x.n).sort((a, b) => b.n!.start - a.n!.start);
    for (const { p } of nodes) {
      const text = document.getText();
      const root = parseAxaml(text).root;
      const node = root ? nodeAtPath(root, pathFromString(p)) : null;
      if (!node) continue;
      const edits: TextEdit[] = [];
      const old = node.children.find((c) => localName(c.name).split('.')[1] === prop && c.name.includes('.'));
      if (old) edits.push(...removeNode(text, old));
      if (node.attrs.some((a) => a.name === prop)) edits.push(...setAttrs(text, node, { [prop]: null }));
      if (!(await this.applyEditsToDoc(document, edits))) return;
      if (!xml) continue;
      const fresh = parseAxaml(document.getText()).root;
      const target = fresh ? nodeAtPath(fresh, pathFromString(p)) : null;
      if (!target) continue;
      const name = target.name + '.' + prop;
      const cur = document.getText();
      const eol = eolOf(cur);
      const inner = xml.split(/\r?\n/).map((l) => indentUnit(cur) + l).join(eol);
      await this.applyEditsToDoc(document, insertChild(cur, target, `<${name}>${eol}${inner}${eol}</${name}>`, 0));
    }
  }

  /** Writes (or clears, with no type) the Design.DataContext of an element: sample data for the designer only. */
  async setDesignData(document: vscode.TextDocument, nodePathStr: string, itemType: string, values: Record<string, unknown>): Promise<void> {
    let root = parseAxaml(document.getText()).root;
    let node = root ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
    if (!root || !node) return;
    let snippet = '';
    if (itemType) {
      const res = this.resolveItemDataType(document, root, itemType);
      if (res.error || !res.dataType) {
        this.toast(document, res.error ?? 'Could not find the class ' + itemType + '.');
        return;
      }
      if (Object.keys(res.nsChanges).length) await this.applyEditsToDoc(document, setAttrs(document.getText(), root, res.nsChanges));
      const attrs = Object.entries(values).filter(([k, v]) => /^[A-Za-z_]\w*$/.test(k) && typeof v === 'string' && v !== '').map(([k, v]) => ' ' + k + '="' + encodeAttr(v as string) + '"').join('');
      snippet = ['<Design.DataContext>', '    <' + res.dataType + attrs + ' />', '</Design.DataContext>'].join('\n');
      root = parseAxaml(document.getText()).root;
      node = root ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
      if (!node) return;
    }
    const old = node.children.find((c) => /^(?:[\w.]+:)?Design\.DataContext$/.test(c.name));
    const text = document.getText();
    if (old) {
      const edits: TextEdit[] = snippet ? [{ start: old.start, end: old.end, text: snippet.split('\n').join(eolOf(text) + text.slice(text.lastIndexOf('\n', old.start) + 1, old.start).replace(/\S.*$/, '')) }] : [{ start: old.start, end: old.end, text: '' }];
      await this.applyEditsToDoc(document, edits);
    } else if (snippet) {
      await this.applyEditsToDoc(document, insertChild(text, node, snippet, 0));
    }
  }

  async createItemTemplate(document: vscode.TextDocument, nodePathStr: string, itemType: string, itemProp?: string, control?: { tag?: unknown; ns?: unknown }): Promise<void> {
    const parsed = parseAxaml(document.getText());
    const root = parsed.root;
    const node = root ? nodeAtPath(root, pathFromString(nodePathStr)) : null;
    if (!root || !node) return;
    if (node.children.some((c) => /\.ItemTemplate$/.test(c.name))) {
      this.toast(document, 'This control already has an ItemTemplate. Edit it in the AXAML source.');
      return;
    }
    // no item type: a blank item to design before there is any data class. Plain text, so it builds with compiled bindings.
    const blank = !itemType;
    const short = blank ? 'the items' : shortTypeName(itemType);
    const res = blank ? { dataType: undefined, nsChanges: {} as Record<string, string>, members: undefined, error: undefined } : this.resolveItemDataType(document, root, itemType);
    if (res.error) {
      this.toast(document, res.error);
      return;
    }
    const dataType = res.dataType;
    const nsChanges = res.nsChanges;
    let content: string;
    if (blank) {
      content = '<TextBlock Text="Item" />';
    } else if (!res.members) {
      content = dataType ? '<TextBlock Text="{Binding .}" />' : '<TextBlock Text="{ReflectionBinding .}" />';
    } else {
      const strings = res.members.filter((m) => m.kind === 'string');
      const prop = itemProp || strings.find((m) => /^(title|name|text|label|header|caption)$/i.test(m.name))?.name || strings[0]?.name || res.members[0]?.name;
      if (!prop) {
        this.toast(document, short + ' has no public properties to show.');
        return;
      }
      content = '<TextBlock Text="{Binding ' + prop + '}" />';
    }
    // a control of the project shows each item: it gets the item as its DataContext from the template
    const ctlTag = control && typeof control.tag === 'string' && /^[A-Za-z_]\w*$/.test(control.tag) ? control.tag : '';
    const ctlNs = control && typeof control.ns === 'string' ? control.ns : '';
    // the control's prefix is chosen knowing the one the item type is about to get, so the two never share a name
    const withPending = { ...root, attrs: [...root.attrs, ...Object.entries(nsChanges).map(([name, value]) => ({ name, value }))] } as AxamlNode;
    const ctl = ctlTag && ctlNs ? nsPrefixFor(withPending, ctlNs) : undefined;
    if (ctl) { content = '<' + ctl.prefix + ':' + ctlTag + ' />'; Object.assign(nsChanges, ctl.changes); }
    if (Object.keys(nsChanges).length) await this.applyEditsToDoc(document, setAttrs(document.getText(), root, nsChanges));
    const fresh = parseAxaml(document.getText());
    const target = fresh.root ? nodeAtPath(fresh.root, pathFromString(nodePathStr)) : null;
    if (!target) return;
    const snippet = ctl ? [`<${target.name}.ItemTemplate>`, `    <DataTemplate${dataType ? ' x:DataType="' + dataType + '"' : ''}>`, `        ${content}`, '    </DataTemplate>', `</${target.name}.ItemTemplate>`].join('\n') : [`<${target.name}.ItemTemplate>`, `    <DataTemplate${dataType ? ' x:DataType="' + dataType + '"' : ''}>`, '        <StackPanel Spacing="4">', `            ${content}`, '        </StackPanel>', '    </DataTemplate>', `</${target.name}.ItemTemplate>`].join('\n');
    await this.applyEditsToDoc(document, insertChild(document.getText(), target, snippet, 0));
    this.toast(document, blank ? 'Created a blank ItemTemplate. Design the item, then bind its fields.' : 'Created an ItemTemplate for ' + short + '.');
  }

  // ------------------------------------------------------------------ messages

  private docMessage(document: vscode.TextDocument, selectPath?: string | null, tpl?: TemplateRef) {
    const text = document.getText();
    const parsed = parseAxaml(text);
    const errors = parsed.errors.map((e) => ({ message: e.message, line: document.positionAt(e.offset).line + 1 }));
    if (tpl) {
      // the tree is the DataTemplate subtree; its paths stay absolute so edits go to the right place in the file
      const dt = parsed.root ? this.findTemplateNode(parsed.root, tpl.listPath) : null;
      const list = parsed.root ? nodeAtPath(parsed.root, pathFromString(tpl.listPath)) : null;
      // while the template is missing (for example mid edit in the code) keep the last design and say why
      if (!dt || !list) return { type: 'doc', tree: null, errors: errors.length ? errors : [{ message: 'This ItemTemplate is no longer in the file.', line: 0 }], kind: 'DataTemplate', selectPath: null, file: path.basename(document.uri.fsPath) };
      const typeAttr = getAttr(dt, 'x:DataType')?.value ?? '';
      return {
        type: 'doc',
        tree: toWebviewTree(dt),
        errors,
        kind: 'DataTemplate',
        selectPath: selectPath === undefined ? null : selectPath,
        file: path.basename(document.uri.fsPath),
        template: { listLocal: localName(list.name), itemType: typeAttr.includes(':') ? typeAttr.slice(typeAttr.indexOf(':') + 1) : typeAttr, stale: parsed.root ? this.staleTemplate(document, parsed.root, tpl.listPath) : null },
      };
    }
    return {
      type: 'doc',
      tree: parsed.root ? toWebviewTree(parsed.root) : null,
      sizeRules: readSizeRules(parsed.root),
      errors,
      kind: parsed.root ? localName(parsed.root.name) : 'Window',
      selectPath: selectPath === undefined ? null : selectPath,
      file: path.basename(document.uri.fsPath),
      component: this.componentFor(document, parsed.root),
    };
  }

  // ------------------------------------------------------------------ Create component (work in progress)

  /** What the designer needs to know about a component: its name, prefix, file and the states of its own. */
  private componentFor(document: vscode.TextDocument, root: AxamlNode | null): Record<string, unknown> | undefined {
    if (!root || !isComponentText(document.getText())) return undefined;
    const info = componentInfo(root);
    if (!info) return undefined;
    const cs = this.codeBehindText(document);
    const csproj = findProjectFor(document.uri.fsPath);
    const source = csproj ? path.relative(path.dirname(csproj), document.uri.fsPath) : path.basename(document.uri.fsPath);
    return { name: info.name, ns: info.ns, prefix: info.prefix, source, states: cs === undefined ? [] : componentStates(cs), hasCode: cs !== undefined };
  }

  /** The code-behind as the editor has it, unsaved typing included, or undefined when there is none. */
  private codeBehindText(document: vscode.TextDocument): string | undefined {
    const uri = this.codeBehindUri(document);
    const open = vscode.workspace.textDocuments.find((d) => d.uri.fsPath.toLowerCase() === uri.fsPath.toLowerCase());
    if (open) return open.getText();
    try {
      return fs.readFileSync(uri.fsPath, 'utf8');
    } catch {
      return undefined;
    }
  }

  private async replaceText(document: vscode.TextDocument, text: string): Promise<boolean> {
    const old = document.getText();
    if (text === old) return true;
    const we = new vscode.WorkspaceEdit();
    we.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(old.length)), text);
    return applyAndSave(we);
  }

  private postResources(document: vscode.TextDocument): void {
    const items = this.resourcesFor(document);
    for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'resources', items });
  }

  /**
   * Records changes into a state of the component (msg.pc, '' for the look its states start from). Returns the path to
   * select when the element moved in the file (its Styles were added above it), else undefined.
   */
  async compRecord(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<string | undefined> {
    const pc = String(msg.pc ?? '');
    const items = (Array.isArray(msg.items) ? msg.items : []).map((i: Record<string, unknown>) => ({
      path: String(i?.path ?? ''),
      property: String(i?.property ?? ''),
      value: i?.value === null || i?.value === undefined ? '' : String(i.value),
    }));
    if (!items.length) return undefined;
    const res = recordState(document.getText(), pc, items);
    if (res.error !== undefined || res.text === undefined) {
      this.toast(document, res.error ?? 'Could not record that change.');
      return undefined;
    }
    await this.replaceText(document, res.text);
    this.postResources(document);
    return res.selectPath !== undefined && res.selectPath !== items[items.length - 1].path ? res.selectPath : undefined;
  }

  /** "Design this TextBox": a class of the component for the part, which the designer then opens. */
  async compClass(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<{ type: string; cls: string; path: string } | undefined> {
    const res = createComponentClass(document.getText(), String(msg.path ?? ''));
    if (res.error !== undefined || res.text === undefined || !res.type || !res.cls) {
      this.toast(document, res.error ?? 'Could not make a class for that control.');
      return undefined;
    }
    await this.replaceText(document, res.text);
    this.postResources(document);
    const name = componentInfo(parseAxaml(res.text).root)?.name ?? 'the component';
    if (!res.existed) {
      const moved = res.moved?.length ? ' It starts from the look the ' + res.type + ' had (' + res.moved.join(', ') + ').' : '';
      this.toast(document, 'Made ' + res.type + '.' + res.cls + ', a class that only reaches inside ' + name + '.' + moved);
    }
    return { type: res.type, cls: res.cls, path: res.selectPath ?? String(msg.path ?? '') };
  }

  /** A state of its own (Loading): IsLoading and :loading in the code-behind. Returns the pseudo-class. */
  async compAddState(document: vscode.TextDocument, label: string): Promise<string | undefined> {
    const info = componentInfo(parseAxaml(document.getText()).root);
    const uri = this.codeBehindUri(document);
    if (!info || !fs.existsSync(uri.fsPath)) {
      this.toast(document, 'A state of its own needs the code-behind ' + path.basename(uri.fsPath) + '.');
      return undefined;
    }
    const csDoc = await vscode.workspace.openTextDocument(uri);
    const src = csDoc.getText();
    const res = addComponentState(src, info.name, label);
    if (res.error !== undefined || res.text === undefined || !res.state) {
      this.toast(document, res.error ?? 'Could not add that state.');
      return undefined;
    }
    const we = new vscode.WorkspaceEdit();
    we.replace(uri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(src.length)), res.text);
    await applyAndSave(we);
    this.toast(document, 'Added ' + res.state.prop + ' and :' + res.state.pc + ' to ' + info.name + '. Recording ' + res.state.label + ': what you change now applies only while ' + res.state.label.toLowerCase() + '.');
    return res.state.pc;
  }

  /** Removes a state of its own: its property, its pseudo-class line and every style it recorded. */
  async compRemoveState(document: vscode.TextDocument, pc: string): Promise<boolean> {
    const info = componentInfo(parseAxaml(document.getText()).root);
    const uri = this.codeBehindUri(document);
    if (!info || !fs.existsSync(uri.fsPath)) return false;
    const csDoc = await vscode.workspace.openTextDocument(uri);
    const src = csDoc.getText();
    const res = removeComponentState(src, info.name, pc);
    if (res.error !== undefined || res.text === undefined) {
      this.toast(document, res.error ?? 'Could not remove that state.');
      return false;
    }
    const we = new vscode.WorkspaceEdit();
    we.replace(uri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(src.length)), res.text);
    await applyAndSave(we);
    const rules = removeStateRules(document.getText(), pc);
    if (rules.text !== undefined) await this.replaceText(document, rules.text);
    this.postResources(document);
    this.toast(document, 'Removed ' + res.prop + ', :' + pc + ' and the styles it recorded.');
    return true;
  }

  private async applyEditsToDoc(document: vscode.TextDocument, edits: TextEdit[]): Promise<boolean> {
    if (edits.length === 0) return true;
    // validate: edits must not overlap
    try {
      applyEdits(document.getText(), edits);
    } catch {
      return false;
    }
    const we = new vscode.WorkspaceEdit();
    for (const e of edits) {
      we.replace(document.uri, new vscode.Range(document.positionAt(e.start), document.positionAt(e.end)), e.text);
    }
    return applyAndSave(we);
  }

  /** Apply designer operations to the document. Returns the path to select afterwards (undefined keeps the selection). */
  /**
   * Resources defined in the project's AXAML dictionaries (App.axaml and any ResourceDictionary or Styles file),
   * then the Fluent theme keys. Unsaved editor content is used where a file is open.
   */
  resourcesFor(document: vscode.TextDocument): ResourceInfo[] {
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) return fluentResources();
    const dir = path.dirname(csproj);
    const open = new Map<string, string>();
    for (const d of vscode.workspace.textDocuments) if (d.fileName.endsWith('.axaml')) open.set(path.normalize(d.fileName).toLowerCase(), d.getText());
    const out: ResourceInfo[] = [];
    const seen = new Set<string>();
    const kindOf = (local: string): ResourceInfo['kind'] => {
      if (local.endsWith('Brush')) return 'brush';
      const map: Record<string, ResourceInfo['kind']> = { Color: 'color', CornerRadius: 'corner', Thickness: 'thickness', Double: 'number', FontFamily: 'font' };
      return map[local] ?? 'other';
    };
    // this view first: its own resources are the nearest, so they win over a project key with the same name
    const self = path.normalize(document.uri.fsPath).toLowerCase();
    const files = listFiles(dir, (n) => n.toLowerCase().endsWith('.axaml'));
    files.sort((a, b) => (path.normalize(a).toLowerCase() === self ? -1 : path.normalize(b).toLowerCase() === self ? 1 : 0));
    for (const f of files) {
      let text = open.get(path.normalize(f).toLowerCase());
      if (text === undefined) {
        try {
          text = fs.readFileSync(f, 'utf8');
        } catch {
          continue;
        }
      }
      const root = parseAxaml(text).root;
      if (!root) continue;
      const isDictionary = ['ResourceDictionary', 'Styles', 'Application'].includes(localName(root.name));
      // a view's resources only reach that view, so only the open view's <X.Resources> and <X.Styles> are listed
      if (!isDictionary && path.normalize(f).toLowerCase() !== self) continue;
      const rel = path.relative(dir, f);
      const visit = (n: AxamlNode, theme?: string) => {
        // <ResourceDictionary.ThemeDictionaries>: each keyed dictionary inside holds the values of one variant
        if (/\.ThemeDictionaries$/.test(localName(n.name))) {
          for (const d of n.children) {
            const variant = getAttr(d, 'x:Key')?.value;
            d.children.forEach((c) => visit(c, variant));
          }
          return;
        }
        // a style (such as Button.primary) is listed by its selector, with what it sets
        const selector = localName(n.name) === 'Style' ? getAttr(n, 'Selector')?.value : undefined;
        if (selector) {
          // a Setter holding an element (a Template) has no Value: it is marked, not offered as text
          const setters = n.children.filter((c) => localName(c.name) === 'Setter').map((c) => ({ property: getAttr(c, 'Property')?.value ?? '', value: getAttr(c, 'Value')?.value ?? '', ...(c.children.length ? { element: true } : {}) }));
          out.push({ key: selector, kind: 'style', value: setters.filter((x) => !x.element).map((x) => x.property + ': ' + x.value).join(', '), source: rel, setters, ...readRuleMotion(n) });
        }
        const key = getAttr(n, 'x:Key')?.value;
        if (key && theme) {
          const own = n.texts.map((t) => t.value).join('').trim();
          const g = parseGradient(n) ?? undefined;
          const tv = { value: g ? localName(n.name) : (getAttr(n, 'Color')?.value ?? getAttr(n, 'Brush')?.value ?? getAttr(n, 'Value')?.value ?? own), ...(g ? { gradient: g } : {}) };
          const have = out.find((r) => r.key === key && r.kind !== 'style');
          if (have) (have.themes = have.themes ?? {})[theme] = tv;
          else {
            seen.add(key);
            out.push({ key, kind: kindOf(localName(n.name)), value: tv.value, source: rel, themes: { [theme]: tv }, ...(g ? { gradient: g } : {}) });
          }
        } else if (key && !seen.has(key)) {
          seen.add(key);
          const text = n.texts.map((t) => t.value).join('').trim();
          const value = getAttr(n, 'Color')?.value ?? getAttr(n, 'Brush')?.value ?? getAttr(n, 'Value')?.value ?? text;
          const gradient = parseGradient(n) ?? undefined;
          out.push({ key, kind: kindOf(localName(n.name)), value: gradient ? localName(n.name) : value, source: rel, ...(gradient ? { gradient } : {}) });
        }
        n.children.forEach((c) => visit(c, theme));
      };
      if (isDictionary) visit(root);
      else {
        const holders = (n: AxamlNode) => {
          if (/\.(Resources|Styles)$/.test(localName(n.name))) visit(n);
          else n.children.forEach(holders);
        };
        holders(root);
      }
    }
    return [...out, ...fluentResources().filter((r) => !seen.has(r.key))];
  }

  async applyOps(document: vscode.TextDocument, msg: OpsMessage): Promise<string | null | undefined> {
    const text = document.getText();
    const parsed = parseAxaml(text);
    if (!parsed.root) {
      this.toast(document, 'Fix the AXAML errors before editing in the designer.');
      return undefined;
    }
    const all: TextEdit[] = [];
    const hints: OpResult['selectHint'][] = [];
    let removedFirst: string | undefined;
    const renames: { from: string; to: string }[] = [];

    for (const op of msg.ops) {
      if (op.type === 'setProps' && Object.prototype.hasOwnProperty.call(op.changes, 'Name')) {
        for (const p of op.paths) {
          const n = nodeAtPath(parsed.root, pathFromString(p));
          const old = n ? (getAttr(n, 'Name') ?? getAttr(n, 'x:Name'))?.value : undefined;
          const next = op.changes.Name;
          if (old && next && old !== next) renames.push({ from: old, to: next });
        }
      }
      if (op.type === 'remove' && op.paths.length) removedFirst = op.paths[0];
      const res = applyOp(text, parsed, op);
      if (res.error) {
        this.toast(document, res.error);
        continue;
      }
      all.push(...res.edits);
      if (res.selectHint) hints.push(res.selectHint);
    }

    for (const r of renames) all.push(...referenceEdits(text, parsed.root, r.from, r.to));

    if (all.length === 0) return undefined;
    const ok = await this.applyEditsToDoc(document, all);
    if (!ok) {
      this.toast(document, 'Could not apply that change (overlapping edits). Try again with one control at a time.');
      return undefined;
    }
    for (const r of renames) await this.renameInCodeBehind(document, r.from, r.to);

    const fresh = parseAxaml(document.getText());
    if (msg.selectParent && removedFirst !== undefined) {
      const parts = pathFromString(removedFirst);
      parts.pop();
      return pathToString(parts);
    }
    if (hints.length && !msg.keepSelection) {
      const paths = hints.map((h) => resolveHint(fresh.root, h)).filter((p): p is string => !!p);
      if (paths.length) return paths.join('|');
    }
    return undefined;
  }

  private toast(document: vscode.TextDocument, message: string): void {
    for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'toast', message });
  }

  // ------------------------------------------------------------------ code-behind

  private codeBehindUri(document: vscode.TextDocument): vscode.Uri {
    return vscode.Uri.file(document.uri.fsPath + '.cs');
  }

  private async renameInCodeBehind(document: vscode.TextDocument, from: string, to: string): Promise<void> {
    const uri = this.codeBehindUri(document);
    if (!fs.existsSync(uri.fsPath)) return;
    if (!vscode.workspace.getConfiguration('avaloniamaker').get<boolean>('renameInCodeBehind', true)) return;
    const cs = await vscode.workspace.openTextDocument(uri);
    const before = cs.getText();
    const after = renameIdentifier(before, from, to);
    if (after === before) return;
    const we = new vscode.WorkspaceEdit();
    we.replace(uri, new vscode.Range(cs.positionAt(0), cs.positionAt(before.length)), after);
    await applyAndSave(we);
    void vscode.window.showInformationMessage(`Renamed "${from}" to "${to}" in ${path.basename(uri.fsPath)}. Use Undo in that file to revert.`);
  }

  /** Types offered for a new property. A name such as TodoTask also works when it is in the code-behind's namespace. */
  static readonly PROPERTY_TYPES = ['string', 'string?', 'bool', 'int', 'double', 'decimal', 'DateTime'];

  /**
   * Adds a public property with INotifyPropertyChanged to the view's code-behind class, so it can be bound from
   * the Binding tab. Uses the same generator as the binding action, so the result matches what binding writes.
   */
  async addProperty(document: vscode.TextDocument, name: string, valueType: string): Promise<boolean> {
    const root = parseAxaml(document.getText()).root;
    const xClass = root ? getAttr(root, 'x:Class')?.value : undefined;
    const csUri = this.codeBehindUri(document);
    if (!root || !xClass || !fs.existsSync(csUri.fsPath)) {
      this.toast(document, 'This view has no x:Class code-behind (expected ' + path.basename(csUri.fsPath) + ').');
      return false;
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !validIdentifier(name)) {
      this.toast(document, '"' + name + '" is not a valid C# property name.');
      return false;
    }
    // a plain type, or a generic collection of one (ObservableCollection<NavItem>)
    const collection = /^(?:[A-Za-z_][\w.]*\.)?(ObservableCollection|List|BindingList|AvaloniaList)<\s*[A-Za-z_][\w.]*\??\s*>$/.test(valueType);
    if (!collection && !/^[A-Za-z_][\w.]*\??$/.test(valueType)) {
      this.toast(document, '"' + valueType + '" is not a type name this designer can write.');
      return false;
    }
    const cls = shortClassName(xClass);
    const csDoc = await vscode.workspace.openTextDocument(csUri);
    const src = csDoc.getText();
    const body = findClassBody(src, cls);
    if (!body) {
      this.toast(document, 'Could not find class ' + cls + ' in ' + path.basename(csUri.fsPath) + '.');
      return false;
    }
    const masked = maskCSharp(src);
    const classText = masked.slice(body.open + 1, body.close);
    // a declaration of the same name: a property, field, method or nested type
    if (new RegExp('[\\w>\\]?]\\s+' + name + '\\s*(\\{|=>|;|=|\\()').test(classText)) {
      this.toast(document, cls + ' already has a member called ' + name + '.');
      return false;
    }
    const proj = findProjectFor(document.uri.fsPath);
    const nullable = proj ? (readProject(proj)?.nullable ?? true) : true;
    const eol = eolOf(src);
    const unit = indentUnit(src);
    const ls = src.lastIndexOf('\n', body.classStart - 1) + 1;
    const ind = /^[ \t]*/.exec(src.slice(ls))![0] + unit;
    // a non-nullable string or reference type needs an initializer, or the compiler warns (CS8618)
    // the initializer is written here so the INPC generator can move it onto the backing field
    // a collection is created once and only filled: a read-only property that starts empty, so a bound list is never null
    const init = collection ? ' = new();' : valueType === 'string' ? ' = "";' : nullable && !valueType.endsWith('?') && !VALUE_TYPES.has(valueType) ? ' = default!;' : '';
    const decl = `${ind}public ${valueType} ${name} { get; ${collection ? '' : 'set; '}}${init}`;
    // insert before the closing brace of the class, on its own line
    const closeLine = src.lastIndexOf('\n', body.close - 1) + 1;
    // a blank line separates the new property from the member above it, unless the class has just opened
    const before = src.slice(0, closeLine);
    const lead = /(\n[ \t]*\n|\{[ \t]*\r?\n)$/.test(before) || before.length === 0 ? '' : eol;
    const withProp = before + lead + decl + eol + eol + src.slice(closeLine);
    const res = collection ? { text: withProp, notes: [] as string[] } : makeReactive(withProp, cls, name, { setDataContext: false, nullable, notify: true });
    if (!res) {
      this.toast(document, 'Could not add ' + name + ' to ' + cls + '.');
      return false;
    }
    const we = new vscode.WorkspaceEdit();
    // the BCL types used by the property types offered here need their namespace (the project may not use implicit usings)
    let text = SYSTEM_TYPES.has(valueType.replace(/\?$/, '')) ? ensureUsing(res.text, 'System') : res.text;
    if (/^ObservableCollection</.test(valueType)) text = ensureUsing(text, 'System.Collections.ObjectModel');
    else if (/^(List|BindingList)</.test(valueType)) text = ensureUsing(text, /^List</.test(valueType) ? 'System.Collections.Generic' : 'System.ComponentModel');
    // a type that lives in another folder (and namespace) of the project: the code-behind needs its using
    {
      const inner = /<\s*([A-Za-z_][\w.]*)/.exec(valueType)?.[1] ?? valueType.replace(/\?$/, '');
      const decl = classNamespaceInProject(document, shortTypeName(inner));
      if (decl && decl !== namespaceOf(text)) text = ensureUsing(text, decl);
    }
    we.replace(csUri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(src.length)), text);
    await applyAndSave(we);
    this.refreshBindables(document);
    this.toast(document, 'Added ' + valueType + ' ' + name + ' to ' + cls + '.' + (res.notes.length ? ' ' + res.notes.join(' ') : ''));
    return true;
  }

  /**
   * Adds a styled property (usable in XAML and animations) or an attached property (set on child elements with
   * local:View.Name) to the view's code-behind class.
   */
  async addAvaloniaProperty(document: vscode.TextDocument, name: string, valueType: string, kind: 'styled' | 'attached', twoWay = false, initial?: string): Promise<boolean> {
    const root = parseAxaml(document.getText()).root;
    const xClass = root ? getAttr(root, 'x:Class')?.value : undefined;
    const csUri = this.codeBehindUri(document);
    if (!root || !xClass || !fs.existsSync(csUri.fsPath)) {
      this.toast(document, 'This view has no x:Class code-behind (expected ' + path.basename(csUri.fsPath) + ').');
      return false;
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !validIdentifier(name)) {
      this.toast(document, '"' + name + '" is not a valid C# name.');
      return false;
    }
    if (!/^[A-Za-z_][\w.]*\??$/.test(valueType)) {
      this.toast(document, '"' + valueType + '" is not a type name this designer can write.');
      return false;
    }
    const cls = shortClassName(xClass);
    const csDoc = await vscode.workspace.openTextDocument(csUri);
    const src = csDoc.getText();
    const proj = findProjectFor(document.uri.fsPath);
    const nullable = proj ? (readProject(proj)?.nullable ?? true) : true;
    const text0 = addAvaloniaPropertyMember(src, cls, name, valueType, kind, nullable, twoWay, initial);
    if (text0 === null) {
      this.toast(document, 'Could not add ' + name + ' to ' + cls + ': the class is missing or already has that member.');
      return false;
    }
    const text = SYSTEM_TYPES.has(valueType.replace(/\?$/, '')) ? ensureUsing(text0, 'System') : text0;
    const we = new vscode.WorkspaceEdit();
    we.replace(csUri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(src.length)), text);
    await applyAndSave(we);
    this.refreshBindables(document);
    const usage = kind === 'styled'
      ? 'Bind a control to it with its Bind list, or set it where the control is used.'
      : 'Set it on a child with local:' + cls + '.' + name + '="...".';
    this.toast(document, 'Added ' + (kind === 'styled' ? 'styled' : 'attached') + ' property ' + name + ' to ' + cls + '. ' + usage);
    return true;
  }

  /**
   * Adds a command to the view's code-behind: `public ICommand {Name}Command` backed by a RelayCommand, and an
   * empty `{Name}()` method that runs when the command executes. RelayCommand.cs is written beside the code-behind
   * when it does not exist yet, and the code-behind gets a using for its namespace when they differ.
   */
  async addCommand(document: vscode.TextDocument, name: string): Promise<boolean> {
    const root = parseAxaml(document.getText()).root;
    const xClass = root ? getAttr(root, 'x:Class')?.value : undefined;
    const csUri = this.codeBehindUri(document);
    if (!root || !xClass || !fs.existsSync(csUri.fsPath)) {
      this.toast(document, 'This view has no x:Class code-behind (expected ' + path.basename(csUri.fsPath) + ').');
      return false;
    }
    // "Save" and "SaveCommand" both give SaveCommand with a Save() method
    const base = name.replace(/Command$/, '');
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(base) || !validIdentifier(base)) {
      this.toast(document, '"' + name + '" is not a valid C# name for a command.');
      return false;
    }
    const cls = shortClassName(xClass);
    const csDoc = await vscode.workspace.openTextDocument(csUri);
    const src = csDoc.getText();
    const proj = findProjectFor(document.uri.fsPath);
    const nullable = proj ? (readProject(proj)?.nullable ?? true) : true;
    const withMember = addCommandMember(src, cls, base, nullable);
    if (withMember === null) {
      this.toast(document, cls + ' already has a member called ' + base + 'Command or ' + base + '.');
      return false;
    }
    const eol = eolOf(src);
    const relayPath = path.join(path.dirname(csUri.fsPath), 'RelayCommand.cs');
    let text = withMember;
    if (!fs.existsSync(relayPath)) {
      fs.writeFileSync(relayPath, relayCommandSource(namespaceOf(src), nullable, eol, indentUnit(src)) + eol);
    } else {
      const relayNs = namespaceOf(fs.readFileSync(relayPath, 'utf8'));
      if (relayNs && relayNs !== namespaceOf(src)) text = ensureUsing(text, relayNs);
    }
    const we = new vscode.WorkspaceEdit();
    we.replace(csUri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(src.length)), text);
    await applyAndSave(we);
    this.refreshBindables(document);
    this.toast(document, 'Added ' + base + 'Command to ' + cls + '. Bind a button with Command="{Binding ' + base + 'Command}".');
    return true;
  }

  /** Public members of the view's class that no code or binding in the view refers to. */
  private unusedFor(document: vscode.TextDocument, className: string): string[] {
    const csUri = this.codeBehindUri(document);
    if (!fs.existsSync(csUri.fsPath)) return [];
    const src = fs.readFileSync(csUri.fsPath, 'utf8');
    const names = publicProperties(src, className).map((m) => m.name);
    return unusedMembers(src, className, document.getText(), names);
  }

  /** The classes declared in the project's .cs files (any folder), with where they are, for the Code-behind list. */
  projectClassList(document: vscode.TextDocument): { name: string; ns: string; folder: string; file: string; props: number }[] {
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) return [];
    const dir = path.dirname(csproj);
    const out: { name: string; ns: string; folder: string; file: string; props: number }[] = [];
    for (const f of listFiles(dir, (n) => /\.cs$/i.test(n) && !/\.(axaml|designer|g|g\.i)\.cs$/i.test(n), 8).slice(0, 800)) {
      let text: string;
      try { if (fs.statSync(f).size > 400_000) continue; text = fs.readFileSync(f, 'utf8'); } catch { continue; }
      const masked = maskCSharp(text);
      const ns = namespaceOf(text);
      const rel = path.relative(dir, f).split(path.sep).join('/');
      const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
      const re = /\bpublic\s+(?:sealed\s+|abstract\s+|partial\s+)*(?:class|record|struct)\s+([A-Za-z_]\w*)\b(?!\s*<)/g;
      for (let m = re.exec(masked); m; m = re.exec(masked)) {
        let props = 0;
        try { props = publicProperties(text, m[1]).length; } catch { /* none */ }
        out.push({ name: m[1], ns, folder, file: rel, props });
      }
    }
    return out.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
  }

  /**
   * Writes a plain model class (an item type, such as NavItem) in a folder of the project, in the namespace .NET gives
   * that folder, with the properties asked for ("Title:string, Icon:string"). Refuses to overwrite a file or a class.
   */
  async addModelClass(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const name = String(msg.name ?? '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !validIdentifier(name)) { this.toast(document, '"' + name + '" is not a valid C# class name.'); return false; }
    const csproj = findProjectFor(document.uri.fsPath);
    const proj = csproj ? readProject(csproj) : undefined;
    if (!csproj || !proj) { this.toast(document, 'No project found for this view.'); return false; }
    const folder = String(msg.folder ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const fp = folderProblem(folder);
    if (fp) { this.toast(document, fp); return false; }
    if (classNamespaceInProject(document, name) !== undefined) { this.toast(document, 'A class named ' + name + ' already exists in the project.'); return false; }
    const types = PROP_TYPES as readonly string[];
    const props: ControlProp[] = [];
    const asked: Array<{ name: string; type?: string }> = Array.isArray(msg.props)
      ? (msg.props as Array<Record<string, unknown>>).map((r) => ({ name: String(r.name ?? '').trim(), type: String(r.type ?? 'string') }))
      : String(msg.props ?? '').split(',').map((part) => { const [n, t] = part.split(':').map((x) => x.trim()); return { name: n, type: t }; });
    const seen = new Set<string>();
    for (const { name: n, type: t } of asked) {
      if (n && seen.has(n)) { this.toast(document, 'The property ' + n + ' is on the list twice.'); return false; }
      seen.add(n);
      if (!n) continue;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) || !validIdentifier(n)) { this.toast(document, '"' + n + '" is not a valid property name.'); return false; }
      props.push({ name: n, type: t && types.includes(t) ? t : 'string' });
    }
    const dir = ensureFolder(path.dirname(csproj), folder);
    if (!dir) { this.toast(document, 'That folder is not inside the project.'); return false; }
    const file = path.join(dir, name + '.cs');
    if (fs.existsSync(file)) { this.toast(document, name + '.cs already exists in ' + (folder || 'the project folder') + '.'); return false; }
    const ns = folderNamespace(rootNamespace(proj), folder);
    fs.writeFileSync(file, modelCs({ name, ns, model: { mode: 'new', name, ns, observable: msg.observable === true, props } }));
    this.toast(document, 'Created ' + (folder ? folder + '/' : '') + name + '.cs (namespace ' + ns + ').');
    this.refreshBindables(document);
    return true;
  }

  /**
   * Writes a new control class (a .cs file next to the project) that derives from an Avalonia control and raises
   * events for pointer input. Refuses to overwrite an existing file.
   */
  async addControlClass(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const name = String(msg.name ?? '').trim();
    const base = String(msg.base ?? '');
    const events = Array.isArray(msg.events) ? msg.events.map(String) : [];
    const problem = validateClassName(name);
    if (problem) { this.toast(document, problem); return false; }
    if (!(CONTROL_BASES as readonly string[]).includes(base)) { this.toast(document, '"' + base + '" is not a base this designer can write.'); return false; }
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) { this.toast(document, 'No project found for this view.'); return false; }
    const folder = String(msg.folder ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    { const fp = folderProblem(folder); if (fp) { this.toast(document, fp); return false; } }
    const targetDir = ensureFolder(path.dirname(csproj), folder);
    if (!targetDir) { this.toast(document, 'That folder is not inside the project.'); return false; }
    const file = path.join(targetDir, name + '.cs');
    if (fs.existsSync(file)) { this.toast(document, name + '.cs already exists in ' + (folder || 'the project folder') + '.'); return false; }
    // the class joins the namespace of the view when it has one, otherwise the project's namespace
    const cbPath = this.codeBehindUri(document).fsPath;
    const ns = folder ? folderNamespace((readProject(csproj)?.name ? rootNamespace(readProject(csproj)!) : path.basename(csproj, '.csproj')), folder) : fs.existsSync(cbPath) ? namespaceOf(fs.readFileSync(cbPath, 'utf8')) : path.basename(csproj, '.csproj');
    const nullable = readProject(csproj)?.nullable ?? true;
    fs.writeFileSync(file, controlClassSource(ns, name, base, events, nullable));
    this.toast(document, 'Created ' + name + '.cs (' + (events.length ? events.length + ' event' + (events.length === 1 ? '' : 's') : 'no events') + ').');
    return true;
  }

  /**
   * Sets, changes or removes one setter of a style rule (or removes the whole rule), in the file the rule came from.
   * The selector can be a hover rule, such as Button.primary:pointerover.
   */
  /** The classes of this view's project a form can be made from, read from its .cs files. */
  private formModels(document: vscode.TextDocument): ModelInfo[] {
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) return [];
    const dir = path.dirname(csproj);
    const files = listFiles(dir, (n) => /\.cs$/i.test(n) && !/\.(axaml|designer|g|g\.i)\.cs$/i.test(n), 8).slice(0, 800);
    const sources: Array<{ file: string; text: string }> = [];
    for (const f of files) {
      try {
        if (fs.statSync(f).size > 400_000) continue;
        sources.push({ file: path.relative(dir, f), text: fs.readFileSync(f, 'utf8') });
      } catch {
        /* unreadable files are left out */
      }
    }
    return findModels(sources);
  }

  /** Creates the form view the wizard describes: the class and each field's settings come from the webview, the types from the source. */
  async createForm(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const model = (msg.model ?? {}) as { name?: unknown; ns?: unknown };
    const found = this.formModels(document).find((m) => m.name === String(model.name ?? '') && m.ns === String(model.ns ?? ''));
    if (!found) { this.toast(document, 'That class is no longer in the project.'); return false; }
    const asked = Array.isArray(msg.fields) ? (msg.fields as Array<Record<string, unknown>>) : [];
    const fields: FormField[] = [];
    for (const a of asked) {
      const base = found.fields.find((f) => f.member === String(a.member ?? ''));
      if (!base || fields.some((f) => f.member === base.member)) continue;
      const want = String(a.kind ?? base.kind) as FormKind;
      const kind = (FORM_KINDS as string[]).includes(want) && compatibleKinds(base.kind).includes(want) ? want : base.kind;
      fields.push(Object.assign({}, base, {
        kind,
        label: String(a.label ?? '').trim() || base.label,
        required: !!a.required && kind !== 'readonly',
        span: a.span === 2 ? (2 as const) : (1 as const),
        placeholder: String(a.placeholder ?? ''),
      }));
    }
    if (!fields.length) { this.toast(document, 'Pick at least one property for the form.'); return false; }
    const csproj = findProjectFor(document.uri.fsPath);
    const proj = csproj ? readProject(csproj) : undefined;
    const folder = String(msg.folder ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    { const fp = folderProblem(folder); if (fp) { this.toast(document, fp); return false; } }
    const spec = {
      name: String(msg.name ?? '').trim(),
      ns: folder ? folderNamespace(proj ? rootNamespace(proj) : 'App', folder) : namespaceOfView(document.uri.fsPath) ?? (proj ? rootNamespace(proj) : 'App'),
      folder,
      model: { name: found.name, ns: found.ns },
      title: String(msg.title ?? '').trim() || humanize(found.name),
      columns: msg.columns === 1 ? (1 as const) : (2 as const),
      fields,
      buttons: msg.buttons !== false,
    };
    const file = await vscode.commands.executeCommand<string | undefined>('avaloniamaker.createForm', spec, document.uri);
    return !!file;
  }

  /** Creates the control the wizard describes. The model of an existing class is read from the source, not trusted from the webview. */
  async createControl(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const csproj = findProjectFor(document.uri.fsPath);
    const proj = csproj ? readProject(csproj) : undefined;
    const clean = (v: unknown) => String(v ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const folder = clean(msg.folder);
    const asked = (msg.model ?? {}) as Record<string, unknown>;
    const modelFolder = asked.folder !== undefined ? clean(asked.folder) : folder;
    for (const f of [folder, modelFolder]) { const fp = folderProblem(f); if (fp) { this.toast(document, fp); return false; } }
    const rootNs = proj ? rootNamespace(proj) : 'App';
    const ns = folder ? folderNamespace(rootNs, folder) : namespaceOfView(document.uri.fsPath) ?? rootNs;
    const mode = asked.mode === 'existing' ? 'existing' : asked.mode === 'none' ? 'none' : 'new';
    const spec: ControlSpec = { name: String(msg.name ?? '').trim(), ns, folder, modelFolder, model: { mode, name: '', ns: mode === 'new' && modelFolder !== folder ? folderNamespace(rootNs, modelFolder) : ns, observable: asked.observable !== false, props: [] } };
    if (mode === 'new') {
      spec.model.name = String(asked.name ?? '').trim();
      const types = PROP_TYPES as readonly string[];
      const props: ControlProp[] = [];
      for (const r of Array.isArray(asked.props) ? (asked.props as Array<Record<string, unknown>>) : []) {
        const name = String(r.name ?? '').trim();
        const type = String(r.type ?? 'string');
        props.push({ name, type: types.includes(type) ? type : 'string' });
      }
      spec.model.props = props;
    } else if (mode === 'existing') {
      const all = this.formModels(document);
      const same = all.filter((m) => m.name === String(asked.name ?? ''));
      const found = same.find((m) => m.ns === String(asked.ns ?? '')) ?? (same.length === 1 ? same[0] : undefined);
      if (!found) { this.toast(document, 'The class ' + String(asked.name ?? '') + ' was not found in the project. Pick it again from the list.'); return false; }
      spec.model.name = found.name;
      spec.model.ns = found.ns;
      spec.model.props = found.fields.filter((f) => validIdentifier(f.member)).map((f) => ({ name: f.member, type: f.type, readOnly: f.kind === 'readonly' }));
    }
    if (mode === 'new' && this.formModels(document).some((m) => m.name === spec.model.name)) {
      this.toast(document, `A class named ${spec.model.name} already exists in the project.`);
      return false;
    }
    const problem = specProblem(spec);
    if (problem) { this.toast(document, problem); return false; }
    const file = await vscode.commands.executeCommand<string | undefined>('avaloniamaker.createControl', spec, document.uri);
    return !!file;
  }

  private iconCache: unknown[] | undefined;

  /** The icon set the picker browses: [name, path data, aliases] rows, read once from media/icons.json. */
  private icons(): unknown[] {
    if (!this.iconCache) {
      try {
        const raw = fs.readFileSync(path.join(this.ctx.extensionUri.fsPath, 'media', 'icons.json'), 'utf8');
        const rows = JSON.parse(raw);
        this.iconCache = Array.isArray(rows) ? rows : [];
      } catch {
        this.iconCache = [];
      }
    }
    return this.iconCache;
  }
  /**
   * editStyle with several setters at once (Paste of a state's properties): one edit to the file. Setters of the
   * same property are replaced, the rule's other setters are kept.
   */
  async editStyle(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) return false;
    const source = String(msg.source ?? 'App.axaml');
    const file = path.join(path.dirname(csproj), source);
    if (!fs.existsSync(file) || path.relative(path.dirname(csproj), file).startsWith('..')) { this.toast(document, 'Cannot find ' + source + ' in the project.'); return false; }
    const uri = vscode.Uri.file(file);
    const doc = await vscode.workspace.openTextDocument(uri);
    const original = doc.getText();
    const selector = String(msg.selector ?? '');
    // a component's state rule names the component with its prefix, which must be declared
    const text = ensureComponentPrefix(original, selector);
    const res = msg.itemsBare !== undefined
      ? setListItemsBare(text, selector, !!msg.itemsBare)
      : msg.bare !== undefined
      ? setBareLook(text, selector, !!msg.bare)
      : Array.isArray(msg.transitions)
      ? setClassTransitions(text, selector, (msg.transitions as Record<string, unknown>[]).map((r) => ({ property: String(r.property ?? ''), ms: Number(r.ms) || 200, easing: String(r.easing ?? 'CubicEaseOut') })))
      : 'animation' in msg
      ? setRuleAnimation(text, selector, msg.animation ? { preset: String((msg.animation as Record<string, unknown>).preset ?? ''), ms: Number((msg.animation as Record<string, unknown>).ms) || 600, iter: Number((msg.animation as Record<string, unknown>).iter) } : null)
      : msg.remove
      ? removeStyleRule(text, selector)
      : Array.isArray(msg.setters)
      ? setManySetters(text, selector, msg.setters as Record<string, unknown>[])
      : editStyleRule(text, selector, String(msg.property ?? ''), msg.value === null ? '' : String(msg.value ?? ''));
    if (res.error !== undefined || res.text === undefined) { this.toast(document, res.error ?? 'Could not change the style.'); return false; }
    if (res.text === original) return true;
    const we = new vscode.WorkspaceEdit();
    we.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(original.length)), res.text);
    await applyAndSave(we);
    const items = this.resourcesFor(document);
    for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'resources', items });
    return true;
  }

  /**
   * Saves the colour a class property has as a brush resource with a Light and a Dark tone in App.axaml, and points the
   * property at it with {DynamicResource Name}. The resource goes first so the rule never points at a missing key.
   */
  async saveColorResource(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const name = String(msg.name ?? '').trim();
    const light = String(msg.light ?? '').trim();
    const dark = String(msg.dark ?? '').trim();
    if (!/^[A-Za-z_][\w]*$/.test(name)) { this.toast(document, 'Use a name of letters and digits, such as PrimaryBackground.'); return false; }
    const ok = await this.addResources(document, { kind: 'brush', items: [{ name, value: light, theme: 'Light' }, { name, value: dark, theme: 'Dark' }] });
    if (!ok) return false;
    return this.editStyle(document, { source: msg.source, selector: msg.selector, property: msg.property, value: '{DynamicResource ' + name + '}' });
  }

  /** Changes the Light or Dark colour of a brush resource, in the file that holds it. */
  async setBrushToneIn(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) return false;
    const source = String(msg.source ?? 'App.axaml');
    const file = path.join(path.dirname(csproj), source);
    if (!fs.existsSync(file) || path.relative(path.dirname(csproj), file).startsWith('..')) { this.toast(document, 'Cannot find ' + source + ' in the project.'); return false; }
    const theme = msg.theme === 'Dark' ? 'Dark' : 'Light';
    const uri = vscode.Uri.file(file);
    const doc = await vscode.workspace.openTextDocument(uri);
    const text = doc.getText();
    const res = setBrushTone(text, String(msg.key ?? ''), theme, String(msg.value ?? '').trim());
    if (res.error !== undefined || res.text === undefined) { this.toast(document, res.error ?? 'Could not change the colour.'); return false; }
    if (res.text === text) return true;
    const we = new vscode.WorkspaceEdit();
    we.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(text.length)), res.text);
    await applyAndSave(we);
    const items = this.resourcesFor(document);
    for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'resources', items });
    return true;
  }

  /**
   * Deletes a whole style class: its rule, its state rules and their template part rules, in every project file that
   * holds them (msg.sources, defaulting to App.axaml). Each file is changed in one edit.
   */
  async removeStyleClass(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const base = String(msg.base ?? '').trim();
    if (!/^(?:[A-Za-z_][\w]*)?(?:\.[A-Za-z_][\w-]*)?$/.test(base) || !base) { this.toast(document, 'That is not a style class.'); return false; }
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) { this.toast(document, 'No project found for this view.'); return false; }
    const dir = path.dirname(csproj);
    const sources = [...new Set((Array.isArray(msg.sources) && msg.sources.length ? msg.sources : ['App.axaml']).map(String))];
    if (msg.confirm) {
      const ok = await vscode.window.showWarningMessage('Delete the class ' + base + '?', { modal: true, detail: 'Its rule and all its states are removed from ' + sources.join(', ') + '. Controls keep the class name but lose its look.' }, 'Delete');
      if (ok !== 'Delete') return false;
    }
    let removed = 0;
    for (const source of sources) {
      const file = path.join(dir, source);
      if (!fs.existsSync(file) || path.relative(dir, file).startsWith('..')) continue;
      const uri = vscode.Uri.file(file);
      const doc = await vscode.workspace.openTextDocument(uri);
      const text = doc.getText();
      const res = removeStyleClass(text, base);
      if (res.error !== undefined || res.text === undefined) { this.toast(document, source + ': ' + res.error); continue; }
      if (res.text === text) continue;
      const we = new vscode.WorkspaceEdit();
      we.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(text.length)), res.text);
      await applyAndSave(we);
      removed += res.removed ?? 0;
    }
    const items = this.resourcesFor(document);
    for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'resources', items });
    this.toast(document, removed ? 'Deleted ' + base + ' (' + removed + (removed === 1 ? ' rule' : ' rules') + ').' : 'No rules of ' + base + ' were found.');
    return removed > 0;
  }

  /**
   * Deletes a resource, a style class or a style rule from the file that holds it, after asking. The question says
   * where the project still uses the key, since those uses stop resolving once it is gone.
   * msg: { what: 'resource' | 'class' | 'style', key, source }.
   */
  async deleteResource(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const what = String(msg.what ?? 'resource');
    const key = String(msg.key ?? '').trim();
    const source = String(msg.source ?? '');
    if (!key || !source || source === 'Fluent theme') { this.toast(document, 'Only your own resources can be deleted.'); return false; }
    const csproj = findProjectFor(document.uri.fsPath);
    if (!csproj) { this.toast(document, 'No project found for this view.'); return false; }
    const dir = path.dirname(csproj);
    const file = path.resolve(dir, source);
    if (path.relative(dir, file).startsWith('..') || !fs.existsSync(file)) { this.toast(document, source + ' was not found.'); return false; }
    if (what === 'class') return this.removeStyleClass(document, { base: key, sources: [source], confirm: true });
    // where the key is still used: {DynamicResource Key} or {StaticResource Key} in the project's AXAML files
    let uses = 0;
    if (what === 'resource') {
      const ref = new RegExp('\\{\\s*(?:Dynamic|Static)Resource\\s+(?:ResourceKey=)?' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\}', 'g');
      const open = new Map<string, string>();
      for (const d of vscode.workspace.textDocuments) open.set(path.normalize(d.fileName).toLowerCase(), d.getText());
      for (const f of listFiles(dir, (n) => n.toLowerCase().endsWith('.axaml'))) {
        let t = open.get(path.normalize(f).toLowerCase());
        if (t === undefined) { try { t = fs.readFileSync(f, 'utf8'); } catch { continue; } }
        uses += (t.match(ref) ?? []).length;
      }
    }
    const label = what === 'style' ? 'the style ' + key : key;
    const detail = uses ? 'It is used ' + uses + (uses === 1 ? ' time' : ' times') + ' in this project. Those uses will no longer find it.' : 'This edits ' + source + '. Undo there brings it back.';
    const ok = await vscode.window.showWarningMessage('Delete ' + label + ' from ' + source + '?', { modal: true, detail }, 'Delete');
    if (ok !== 'Delete') return false;
    const uri = vscode.Uri.file(file);
    const doc = await vscode.workspace.openTextDocument(uri);
    const text = doc.getText();
    const res = what === 'style' ? removeStyleRule(text, key) : removeResource(text, key);
    if (res.error !== undefined || res.text === undefined) { this.toast(document, source + ': ' + res.error); return false; }
    if (res.text === text) { this.toast(document, key + ' was not found in ' + source + '.'); return false; }
    const we = new vscode.WorkspaceEdit();
    we.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(text.length)), res.text);
    await applyAndSave(we);
    const items = this.resourcesFor(document);
    for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'resources', items });
    this.toast(document, 'Deleted ' + label + ' from ' + source + '.');
    return true;
  }

  /**
   * Moves values set on one control into the style of one of its classes: each property is set on the class rule
   * (in the file that holds it, else App.axaml) and then removed from the control, so every control with the class
   * gets it. The two edits run one after the other, never interleaved.
   */
  /** Where a control is after a Styles block was added before it: the same path, or one further when it shifted. */
  private findMovedNode(root: AxamlNode, was: AxamlNode, wasPath: string): string | null {
    const same = (n: AxamlNode | null) => !!n && n.name === was.name && (getAttr(n, 'Classes')?.value ?? '') === (getAttr(was, 'Classes')?.value ?? '');
    const parts = pathFromString(wasPath);
    if (same(nodeAtPath(root, parts))) return wasPath;
    if (parts.length) {
      const shifted = [parts[0] + 1, ...parts.slice(1)];
      if (same(nodeAtPath(root, shifted))) return shifted.join('.');
    }
    return null;
  }

  async moveToClass(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const cls = String(msg.cls ?? '');
    const nodePath = String(msg.path ?? '');
    const props = Array.isArray(msg.props) ? msg.props.map(String) : [];
    if (!/^[A-Za-z_][\w-]*$/.test(cls) || !props.length) return false;
    const root = parseAxaml(document.getText()).root;
    const node = root ? nodeAtPath(root, pathFromString(nodePath)) : null;
    if (!node) { this.toast(document, 'That control is no longer in the file.'); return false; }
    const selector = localName(node.name) + '.' + cls;
    const values: Record<string, string> = {};
    for (const property of props) {
      const value = getAttr(node, property)?.value;
      if (value !== undefined && value !== '') values[property] = value;
    }
    const names = Object.keys(values);
    if (!names.length) return false;
    // the file the class editor writes to: a component's own class stays in the component, an app class in the file
    // of its rules (App.axaml when it has none)
    const given = typeof msg.source === 'string' && msg.source ? msg.source : '';
    const rule = this.resourcesFor(document).find((r) => r.kind === 'style' && r.key === selector && r.source);
    const source = given || rule?.source || 'App.axaml';
    // off the control first: writing the style can add a Styles block to this same file, which moves the paths
    const changes: Record<string, null> = {};
    for (const p of names) changes[p] = null;
    await this.applyOps(document, { type: 'ops', ops: [{ type: 'setProps', paths: [nodePath], changes }] } as unknown as OpsMessage);
    const moved: string[] = [];
    const failed: Record<string, string> = {};
    for (const property of names) {
      const ok = await this.editStyle(document, { source, selector, property, value: values[property] });
      if (ok) moved.push(property);
      else failed[property] = values[property];
    }
    // a value the class could not take goes back on the control
    if (Object.keys(failed).length) {
      const root2 = parseAxaml(document.getText()).root;
      const back = root2 ? this.findMovedNode(root2, node, nodePath) : null;
      if (back) await this.applyOps(document, { type: 'ops', ops: [{ type: 'setProps', paths: [back], changes: failed }] } as unknown as OpsMessage);
    }
    if (!moved.length) return false;
    this.toast(document, 'Moved ' + moved.join(', ') + ' into ' + selector + (source === 'App.axaml' ? '' : ' in ' + path.basename(source)) + '.');
    return true;
  }

  /**
   * Adds a resource (colour, brush, corner radius, thickness, number) or a style (control or class) to the project's
   * App.axaml. The edit is unsaved like the other designer edits, and the Resources panels are refreshed.
   */
  /**
   * Adds a list of colours or brushes to App.axaml in one edit, for one theme or for always. A name that is taken or a
   * value that is not a colour is skipped and reported, the rest are still added.
   */
  async addResources(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const kind = msg.kind === 'color' ? 'color' : msg.kind === 'brush' ? 'brush' : msg.kind === 'font' ? 'font' : '';
    const theme = msg.theme === 'Light' || msg.theme === 'Dark' ? msg.theme : undefined;
    const items = Array.isArray(msg.items) ? (msg.items as unknown[]).slice(0, 300) : [];
    if (!kind || !items.length) return false;
    const csproj = findProjectFor(document.uri.fsPath);
    const appPath = csproj ? path.join(path.dirname(csproj), 'App.axaml') : '';
    if (!appPath || !fs.existsSync(appPath)) { this.toast(document, 'This project has no App.axaml to add resources to.'); return false; }
    const appUri = vscode.Uri.file(appPath);
    const appDoc = await vscode.workspace.openTextDocument(appUri);
    const original = appDoc.getText();
    let text = original;
    let added = 0;
    const skipped: string[] = [];
    for (const it of items) {
      const o = (it ?? {}) as { name?: unknown; value?: unknown; theme?: unknown };
      const own = o.theme === 'Light' || o.theme === 'Dark' ? o.theme : theme;
      const key = String(o.name ?? '').trim();
      const value = String(o.value ?? '').trim();
      if (kind === 'font' ? !FONT_VALUE.test(value) : !/^#[0-9a-fA-F]{3,8}$/.test(value) && !/^[A-Za-z]+$/.test(value)) { skipped.push(key || value); continue; }
      const res = addResourceToApp(text, own ? { kind, key, value, theme: own } : { kind, key, value });
      if (res.text === undefined) { skipped.push(key); continue; }
      text = res.text;
      added++;
    }
    if (added) {
      const we = new vscode.WorkspaceEdit();
      we.replace(appUri, new vscode.Range(appDoc.positionAt(0), appDoc.positionAt(original.length)), text);
      await applyAndSave(we);
      const items2 = this.resourcesFor(document);
      for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'resources', items: items2 });
    }
    const where = theme ? ' to the ' + theme + ' theme in App.axaml' : ' to App.axaml';
    const pairs = items.filter((i) => (i as { theme?: unknown })?.theme === 'Light' || (i as { theme?: unknown })?.theme === 'Dark').length;
    const noun = kind === 'brush' ? (added === 1 ? ' brush' : ' brushes') : kind === 'font' ? (added === 1 ? ' font' : ' fonts') : (added === 1 ? ' colour' : ' colours');
    this.toast(document, added ? 'Added ' + added + noun + where + (pairs ? ', ' + pairs + ' of them for one theme' : '') + (skipped.length ? ', skipped ' + skipped.join(', ') : '') + '.' : 'Nothing was added' + (skipped.length ? ': skipped ' + skipped.join(', ') : '') + '.');
    return added > 0;
  }

  async addResource(document: vscode.TextDocument, msg: Record<string, unknown>): Promise<boolean> {
    const kind = String(msg.kind ?? '');
    if (!(RESOURCE_KINDS as readonly string[]).includes(kind)) { this.toast(document, 'Unknown resource kind "' + kind + '".'); return false; }
    // App.axaml is only needed when the resource or style goes there, not for one page or one control
    const appFile = (): string | undefined => {
      const csproj = findProjectFor(document.uri.fsPath);
      if (!csproj) { this.toast(document, 'No project found for this view.'); return undefined; }
      const p = path.join(path.dirname(csproj), 'App.axaml');
      if (!fs.existsSync(p)) { this.toast(document, 'This project has no App.axaml to add resources to.'); return undefined; }
      return p;
    };
    const spec = (kind === 'styleClass' || kind === 'styleType'
      ? { kind, control: String(msg.control ?? 'Button').trim(), cls: String(msg.name ?? '').trim(), property: String(msg.property ?? ''), value: String(msg.value ?? '') }
      : { kind, key: String(msg.name ?? '').trim(), value: String(msg.value ?? '') }) as ResourceSpec;
    if (spec.kind === 'styleClass' || spec.kind === 'styleType') {
      const problem = validateSpec(spec);
      if (problem) { this.toast(document, problem); return false; }
      // the class already has a rule somewhere in the project: the property goes on that rule, in its file
      const selector = styleSelector(spec);
      const rule = this.resourcesFor(document).find((r) => r.kind === 'style' && r.key === selector && r.source);
      const source = rule?.source ?? 'App.axaml';
      if (source === 'App.axaml' && !appFile()) return false;
      const ok = await this.editStyle(document, { source, selector, property: spec.property, value: spec.value });
      if (ok) this.toast(document, 'Set ' + spec.property + ' on ' + selector + (source === 'App.axaml' ? '' : ' in ' + source) + '.');
      return ok;
    }
    // where the resource lives: App.axaml (the whole app), this view (<Root.Resources>) or one control
    const scope = String(msg.scope ?? 'app');
    const key = (spec as { key: string }).key;
    // a value for one theme variant lives in the ThemeDictionaries of App.axaml
    const theme = msg.theme === 'Light' || msg.theme === 'Dark' ? msg.theme : undefined;
    if (theme) {
      if (String(msg.scope ?? 'app') !== 'app') { this.toast(document, 'A Light or Dark value goes to App.axaml.'); return false; }
      spec.theme = theme;
    }
    const applyTo = (msg.applyTo ?? null) as { paths?: unknown; prop?: unknown } | null;
    const applyPaths = applyTo && Array.isArray(applyTo.paths) ? applyTo.paths.map(String) : [];
    const applyProp = applyTo ? String(applyTo.prop ?? '') : '';
    const refresh = () => {
      const items = this.resourcesFor(document);
      for (const p of this.panels.get(document.uri.toString()) ?? []) void p.webview.postMessage({ type: 'resources', items });
    };
    const appliedNote = applyPaths.length && applyProp ? ' and set ' + applyProp + ' to use it' : '';
    if (scope === 'page' || scope === 'control') {
      const text = document.getText();
      const elementPath = scope === 'page' ? [] : pathFromString(String(msg.targetPath ?? ''));
      const res = addResourceToElement(text, elementPath, spec, applyPaths.length && applyProp ? { paths: applyPaths.map(pathFromString), prop: applyProp } : undefined);
      if (res.error !== undefined || res.text === undefined) { this.toast(document, res.error ?? 'Could not add the resource.'); return false; }
      const we = new vscode.WorkspaceEdit();
      we.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), res.text);
      await applyAndSave(we);
      refresh();
      this.toast(document, 'Added ' + key + (scope === 'page' ? ' to this page' : ' to the control') + appliedNote + '.');
      return true;
    }
    const appPath = appFile();
    if (!appPath) return false;
    const appUri = vscode.Uri.file(appPath);
    const appDoc = await vscode.workspace.openTextDocument(appUri);
    const text = appDoc.getText();
    const res = addResourceToApp(text, spec);
    if (res.error !== undefined || res.text === undefined) { this.toast(document, res.error ?? 'Could not add the resource.'); return false; }
    const we = new vscode.WorkspaceEdit();
    we.replace(appUri, new vscode.Range(appDoc.positionAt(0), appDoc.positionAt(text.length)), res.text);
    await applyAndSave(we);
    // the property edit is attributes only, so the paths the webview sent are still right
    if (applyPaths.length && /^[A-Za-z_][\w.]*$/.test(applyProp)) {
      const changes: Record<string, string> = { [applyProp]: '{DynamicResource ' + key + '}' };
      await this.applyOps(document, { type: 'ops', ops: [{ type: 'setProps', paths: applyPaths, changes }] } as OpsMessage);
    }
    refresh();
    this.toast(document, 'Added ' + key + ' to App.axaml' + appliedNote + '.');
    return true;
  }

  /**
   * Sets (or, with an empty value, clears) a state style such as the pointer-over background of a control. The edit
   * goes to the view's AXAML as one WorkspaceEdit, left unsaved like the other designer edits.
   */
  /** Sets values for one size range only; returns the new paths of the controls to keep them selected. */
  async setSizeProps(document: vscode.TextDocument, paths: string[], range: string, changes: Record<string, string | null>): Promise<string | undefined> {
    const text = document.getText();
    const res = setSizeProps(text, paths, range, changes);
    if (res.error !== undefined || res.text === undefined) { this.toast(document, res.error ?? 'That change could not be made for this size.'); return undefined; }
    if (res.text === text) return undefined;
    const we = new vscode.WorkspaceEdit();
    we.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), res.text);
    await applyAndSave(we);
    return res.paths && res.paths.length ? res.paths.join('|') : undefined;
  }

  async setStateStyle(document: vscode.TextDocument, path: string, state: string, property: string, value: string): Promise<boolean> {
    const text = document.getText();
    const out = setStateStyle(text, path, state, property, value);
    if (out === null) { this.toast(document, 'That state style could not be written for this control.'); return false; }
    if (out === text) return true;
    const we = new vscode.WorkspaceEdit();
    we.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), out);
    await applyAndSave(we);
    this.toast(document, value.trim() === '' ? 'Cleared the ' + state + ' ' + property + ' style.' : 'Set the ' + state + ' ' + property + ' style.');
    return true;
  }

  /**
   * Renames a view's own member: the declaration and uses in the code-behind, and the binding paths in the AXAML.
   * Both files are edited in one WorkspaceEdit, left unsaved like the other designer edits.
   */
  async renameMember(document: vscode.TextDocument, from: string, to: string): Promise<boolean> {
    const info = this.bindables(document);
    if (!info || !info.ownClass) { this.toast(document, 'Only members of this view\'s own code-behind class can be renamed here.'); return false; }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(to) || !validIdentifier(to)) { this.toast(document, '"' + to + '" is not a valid C# name.'); return false; }
    const csUri = this.codeBehindUri(document);
    const csDoc = await vscode.workspace.openTextDocument(csUri);
    const src = csDoc.getText();
    const cls = info.className;
    const newSrc = renameMemberInCode(src, cls, from, to);
    if (newSrc === null) { this.toast(document, 'Could not rename ' + from + ': ' + to + ' is taken or ' + from + ' is not declared in ' + cls + '.'); return false; }
    const axaml = document.getText();
    const newAxaml = renameInBindings(axaml, from, to);
    const we = new vscode.WorkspaceEdit();
    we.replace(csUri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(src.length)), newSrc);
    if (newAxaml !== axaml) we.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(axaml.length)), newAxaml);
    await applyAndSave(we);
    this.refreshBindables(document);
    this.toast(document, 'Renamed ' + from + ' to ' + to + '.');
    return true;
  }

  /** Removes an unused member of the view's own code-behind class, with its backing field. */
  async removeMember(document: vscode.TextDocument, name: string): Promise<boolean> {
    const info = this.bindables(document);
    if (!info || !info.ownClass) return false;
    if (!(info.unused ?? []).includes(name)) { this.toast(document, name + ' is still used, so it was not removed.'); return false; }
    const csUri = this.codeBehindUri(document);
    const csDoc = await vscode.workspace.openTextDocument(csUri);
    const src = csDoc.getText();
    const out = removeMemberFromCode(src, info.className, name);
    if (out === null) return false;
    const we = new vscode.WorkspaceEdit();
    we.replace(csUri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(src.length)), out);
    await applyAndSave(we);
    this.refreshBindables(document);
    this.toast(document, 'Removed ' + name + ' from ' + info.className + '.');
    return true;
  }

  /** Sends the current bindable members to every designer panel of the document except the item template editors. */
  refreshBindables(document: vscode.TextDocument): void {
    const info = this.bindables(document);
    const templates = new Set(this.templatePanels.values());
    for (const p of this.panels.get(document.uri.toString()) ?? []) {
      if (templates.has(p)) continue;
      void p.webview.postMessage({ type: 'bindables', info });
    }
  }

  async wireEvent(document: vscode.TextDocument, nodePathStr: string, eventName: string, requested?: string): Promise<void> {
    const parsed = parseAxaml(document.getText());
    const node = parsed.root ? nodeAtPath(parsed.root, pathFromString(nodePathStr)) : null;
    if (!parsed.root || !node) return;
    const xClass = getAttr(parsed.root, 'x:Class')?.value;
    const csUri = this.codeBehindUri(document);
    if (!xClass || !fs.existsSync(csUri.fsPath)) {
      this.toast(document, 'This file has no x:Class code-behind (expected ' + path.basename(csUri.fsPath) + ').');
      return;
    }
    const local = localName(node.name);
    const evDef = eventsFor(local).find((e) => e.name === eventName);
    const argsFq = evDef?.args ?? 'Avalonia.Interactivity.RoutedEventArgs';
    const args = splitTypeName(argsFq);
    const csDoc = await vscode.workspace.openTextDocument(csUri);
    const csText = csDoc.getText();
    const existingAttr = getAttr(node, eventName)?.value;
    const base = (getAttr(node, 'Name') ?? getAttr(node, 'x:Name'))?.value ?? local;
    let handler = (requested && requested.trim()) || existingAttr || '';
    if (!handler) handler = uniqueMethodName(csText, `${base}_${eventName}`);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(handler) || !validIdentifier(handler)) {
      this.toast(document, `"${handler}" is not a valid C# method name.`);
      return;
    }
    const proj = findProjectFor(document.uri.fsPath);
    const nullable = proj ? (readProject(proj)?.nullable ?? true) : true;
    // a new handler uses the short args type name, with the namespace it needs as a using directive
    let csNew = csText;
    if (!findMethod(csText, handler)) {
      if (args.ns) csNew = ensureUsing(csNew, args.ns);
    }
    const stub = addHandlerStub(csNew, shortClassName(xClass), handler, args.name, nullable);
    if (!stub) {
      this.toast(document, `Could not find class "${shortClassName(xClass)}" in ${path.basename(csUri.fsPath)}.`);
      return;
    }
    if (existingAttr !== handler) {
      await this.applyEditsToDoc(document, setAttr(document.getText(), node, eventName, handler));
    }
    if (stub.added || csNew !== csText) {
      const we = new vscode.WorkspaceEdit();
      we.replace(csUri, new vscode.Range(csDoc.positionAt(0), csDoc.positionAt(csText.length)), stub.text);
      await applyAndSave(we);
    }
    // the code-behind already open in an editor is reused, never opened a second time beside it
    const open = (vscode.window.visibleTextEditors ?? []).find((ed) => ed.document.uri.toString() === csUri.toString());
    const shown = await vscode.window.showTextDocument(csDoc, { viewColumn: open?.viewColumn ?? vscode.ViewColumn.Beside, preview: false, preserveFocus: false });
    const pos = new vscode.Position(stub.line + (stub.added ? 2 : 0), 8);
    shown.selection = new vscode.Selection(pos, pos);
    shown.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  }

  // ------------------------------------------------------------------ clipboard

  async copy(document: vscode.TextDocument, paths: string[], cut: boolean, panel: vscode.WebviewPanel): Promise<void> {
    const text = document.getText();
    const parsed = parseAxaml(text);
    if (!parsed.root) return;
    const nodes = paths.map((p) => nodeAtPath(parsed.root, pathFromString(p))).filter((n): n is AxamlNode => !!n && !!n.parent);
    const top = nodes.filter((n) => !nodes.some((o) => o !== n && isInside(o, n)));
    if (!top.length) return;
    await vscode.env.clipboard.writeText(top.map((n) => nodeSnippet(text, n)).join('\n'));
    if (cut) {
      const res = applyOp(text, parsed, { type: 'remove', paths: top.map((n) => pathToString(nodePath(n))) });
      await this.applyEditsToDoc(document, res.edits);
      void panel.webview.postMessage({ type: 'selectPath', paths: [] });
    }
  }

  async paste(document: vscode.TextDocument, parentPath: string, index: number | undefined, panel: vscode.WebviewPanel): Promise<string | null | undefined> {
    const clip = (await vscode.env.clipboard.readText()).trim();
    if (!clip.startsWith('<')) {
      void panel.webview.postMessage({ type: 'toast', message: 'The clipboard does not contain AXAML controls.' });
      return undefined;
    }
    const wrapped = parseAxaml(`<__paste__>${clip}</__paste__>`);
    if (!wrapped.root || wrapped.errors.length || wrapped.root.children.length === 0) {
      void panel.webview.postMessage({ type: 'toast', message: 'The clipboard does not contain valid AXAML controls.' });
      return undefined;
    }
    const text = document.getText();
    const parsed = parseAxaml(text);
    if (!parsed.root) return undefined;
    const parent = nodeAtPath(parsed.root, pathFromString(parentPath));
    if (!parent) return undefined;
    const used = collectNames(parsed.root);
    const snippets = wrapped.root.children.map((c) => uniquifyNames(nodeSnippetFrom(`<__paste__>${clip}</__paste__>`, c), used));
    // one insertion of all snippets keeps their order and works for self-closing parents too
    const at = index !== undefined && index < parent.children.length ? index : undefined;
    const merged = insertChild(text, parent, snippets.join('\n'), at);
    const ok = await this.applyEditsToDoc(document, merged);
    if (!ok) {
      void panel.webview.postMessage({ type: 'toast', message: 'Could not paste here.' });
      return undefined;
    }
    const fresh = parseAxaml(document.getText());
    const p = nodeAtPath(fresh.root, pathFromString(parentPath));
    if (!p) return undefined;
    const ctrl = p.children.filter((c) => !localName(c.name).includes('.'));
    const start = index !== undefined ? Math.min(index, Math.max(0, ctrl.length - snippets.length)) : Math.max(0, ctrl.length - snippets.length);
    const sel = ctrl.slice(start, start + snippets.length).map((c) => pathToString(nodePath(c)));
    return sel.length ? sel.join('|') : undefined;
  }

  // ------------------------------------------------------------------ fonts

  /**
   * The fonts in the project's files (.ttf, .otf), one entry per family: the value a FontFamily resource takes
   * (avares://Assembly/Folder#Family), and the files as webview URLs so the canvas can draw them.
   */
  projectFonts(document: vscode.TextDocument, panel?: vscode.WebviewPanel): { family: string; value: string; files: string[] }[] {
    const csproj = findProjectFor(document.uri.fsPath);
    const proj = csproj ? readProject(csproj) : undefined;
    if (!proj) return [];
    const out = new Map<string, { family: string; value: string; files: string[] }>();
    const files = listFiles(proj.dir, (n) => /\.(ttf|otf)$/i.test(n), 6).filter((f) => !/[\\/](bin|obj|node_modules)[\\/]/i.test(path.relative(proj.dir, f)));
    for (const f of files.slice(0, 200)) {
      let family: string | null = null;
      try { family = fontFamilyName(fs.readFileSync(f)); } catch { continue; }
      if (!family) continue;
      const folder = path.relative(proj.dir, path.dirname(f)).split(path.sep).join('/');
      const value = `avares://${proj.assemblyName}/${folder ? folder + '/' : ''}#${family}`.replace('/#', '#');
      const key = value.toLowerCase();
      const have = out.get(key) ?? { family, value, files: [] };
      if (panel) have.files.push(panel.webview.asWebviewUri(vscode.Uri.file(f)).toString());
      out.set(key, have);
    }
    return [...out.values()].sort((a, b) => a.family.localeCompare(b.family));
  }

  /** Copies a font file into Assets/Fonts (making sure Assets is an AvaloniaResource) and tells the dialog its value. */
  async importFont(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const picked = await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: 'Import', filters: { Fonts: ['ttf', 'otf'] } });
    if (!picked || !picked.length) return;
    const csproj = findProjectFor(document.uri.fsPath);
    const proj = csproj ? readProject(csproj) : undefined;
    if (!proj) { this.toast(document, 'No .csproj found for this file, so the font cannot be imported.'); return; }
    const dir = path.join(proj.dir, 'Assets', 'Fonts');
    fs.mkdirSync(dir, { recursive: true });
    const families: { family: string; value: string }[] = [];
    const bad: string[] = [];
    for (const p of picked) {
      const bytes = fs.readFileSync(p.fsPath);
      const family = fontFamilyName(bytes);
      if (!family) { bad.push(path.basename(p.fsPath)); continue; }
      const dest = path.join(dir, path.basename(p.fsPath));
      if (!fs.existsSync(dest)) fs.copyFileSync(p.fsPath, dest);
      const value = `avares://${proj.assemblyName}/Assets/Fonts#${family}`;
      if (!families.some((x) => x.value === value)) families.push({ family, value });
    }
    if (families.length) await ensureAssetsIncluded(proj.csproj);
    void panel.webview.postMessage({ type: 'fontImported', items: families });
    this.toast(document, (families.length ? 'Imported ' + families.map((x) => x.family).join(', ') + ' into Assets/Fonts.' : 'No font was imported.') + (bad.length ? ' Could not read ' + bad.join(', ') + '.' : ''));
  }

  // ------------------------------------------------------------------ images

  async pickImage(document: vscode.TextDocument, paths: string[], prop: string, panel: vscode.WebviewPanel): Promise<void> {
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false,
      openLabel: 'Import',
      filters: { 'Images and icons': ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'ico', 'svg', 'webp'] },
    });
    if (!picked || !picked[0]) return;
    const projPath = findProjectFor(document.uri.fsPath);
    const proj = projPath ? readProject(projPath) : undefined;
    if (!proj) {
      void panel.webview.postMessage({ type: 'toast', message: 'No .csproj found for this file, so the image cannot be imported.' });
      return;
    }
    const assets = path.join(proj.dir, 'Assets');
    fs.mkdirSync(assets, { recursive: true });
    const src = picked[0].fsPath;
    let name = path.basename(src);
    const srcBytes = fs.readFileSync(src);
    let dest = path.join(assets, name);
    let n = 1;
    while (fs.existsSync(dest) && !fs.readFileSync(dest).equals(srcBytes)) {
      const ext = path.extname(name);
      name = `${path.basename(src, ext)}${n++}${ext}`;
      dest = path.join(assets, name);
    }
    if (!fs.existsSync(dest)) fs.copyFileSync(src, dest);
    await ensureAssetsIncluded(proj.csproj);
    const value = `avares://${proj.assemblyName}/Assets/${name}`;
    const text = document.getText();
    const parsed = parseAxaml(text);
    if (!parsed.root) return;
    const edits: TextEdit[] = [];
    for (const p of paths) {
      const node = nodeAtPath(parsed.root, pathFromString(p));
      if (node) edits.push(...setAttr(text, node, prop, value));
    }
    await this.applyEditsToDoc(document, edits);
    void panel.webview.postMessage({ type: 'toast', message: `Imported ${name} into Assets.` });
  }

  // ------------------------------------------------------------------ html

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const nonce = [...Array(24)].map(() => Math.floor(Math.random() * 36).toString(36)).join('');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'designer.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'designer.js'));
    const previews = webview.asWebviewUri(vscode.Uri.joinPath(media, 'toolPreviews.js'));
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; font-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${css}"><title>Avalonia UI Maker</title></head>
<body><script nonce="${nonce}" src="${previews}"></script><script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}

// ---------------------------------------------------------------------- helpers

function isInside(ancestor: AxamlNode, node: AxamlNode): boolean {
  for (let c: AxamlNode | null = node.parent; c; c = c.parent) if (c === ancestor) return true;
  return false;
}

function nodeSnippetFrom(source: string, node: AxamlNode): string {
  return nodeSnippet(source, node);
}

/** Edits that update `#name` element bindings and `ElementName=name` references when a control is renamed. */
export function referenceEdits(text: string, root: AxamlNode, from: string, to: string): TextEdit[] {
  const edits: TextEdit[] = [];
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hash = new RegExp(`(?<![\\w])#${esc}(?![\\w])`, 'g');
  const elementName = new RegExp(`(ElementName\\s*=\\s*)${esc}(?![\\w])`, 'g');
  const walk = (n: AxamlNode) => {
    for (const a of n.attrs) {
      if (a.name === 'Name' || a.name === 'x:Name') continue;
      if (!a.value.includes('{')) continue;
      const nv = a.value.replace(hash, `#${to}`).replace(elementName, `$1${to}`);
      if (nv !== a.value) edits.push(...setAttr(text, n, a.name, nv));
    }
    n.children.forEach(walk);
  };
  walk(root);
  return edits;
}

async function ensureAssetsIncluded(csproj: string): Promise<void> {
  try {
    const text = fs.readFileSync(csproj, 'utf8');
    if (/AvaloniaResource\s+Include="Assets/i.test(text) || /<AvaloniaResource\s+Include="Assets\\\*\*"/i.test(text)) return;
    const add = `  <ItemGroup>\n    <AvaloniaResource Include="Assets\\**" />\n  </ItemGroup>\n`;
    const idx = text.lastIndexOf('</Project>');
    if (idx < 0) return;
    fs.writeFileSync(csproj, text.slice(0, idx) + add + text.slice(idx));
  } catch {
    /* best effort */
  }
}

export function isDesignable(kind: string): boolean {
  return !!controlDef(kind) || kind === 'Window' || kind === 'UserControl' || kind === 'Page' || kind === 'ContentPage';
}
