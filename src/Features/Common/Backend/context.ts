/**
 * The TypeScript backend's runtime: the files it reads (editor text first, then disk) and the context one request
 * runs in. A request reads and edits through its Ctx; each change is kept so later reads in the same request see
 * it, and is recorded as an Effect for the shell to carry out.
 */
import * as fs from 'fs';
import * as path from 'path';
import { applyEdits } from '../../../axaml/edit';
import type { BackendMessage, Effect, RefreshKind, Session, TextEdit } from '../Protocol/backend';
import type { HostMessage } from '../Protocol/messages';
import type { ProjectControl } from '../../../axaml/projectControls';
import { ProjectInfo, findProjectFor, listFiles, readProject } from '../Project/projectFiles';

const key = (file: string) => path.normalize(file).toLowerCase();

/** The text of the files open in the editor, as the shell syncs them. */
export class Workspace {
  private readonly open = new Map<string, string>();

  sync(file: string, text: string | null): void {
    if (text === null) this.open.delete(key(file));
    else this.open.set(key(file), text);
  }

  /** The editor's text of an open file, else the file on disk, else undefined. */
  read(file: string): string | undefined {
    const t = this.open.get(key(file));
    if (t !== undefined) return t;
    try {
      return fs.readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
  }

  isOpen(file: string): boolean {
    return this.open.has(key(file));
  }
}

/** What the backend keeps between requests: scans of the project that are only redone when a file changes. */
export class ProjectCache {
  readonly pageKinds = new Map<string, { mtime: number; kind: string; designable: boolean; xClass?: string; dataType?: string }>();
  readonly csControls = new Map<string, { mtime: number; items: ProjectControl[] }>();
  icons: unknown[] | undefined;
}

/** Everything a request can reach besides its session. */
export interface BackendEnv {
  ws: Workspace;
  cache: ProjectCache;
  /** The icon set the icon picker browses (media/icons.json). */
  iconsFile?: string;
}

/** One request: reads, the changes made so far, and the effects for the shell. */
export class Ctx {
  readonly out: Effect[] = [];
  private readonly changed = new Map<string, string>();
  private projectCache: { csproj?: string; info?: ProjectInfo } | undefined;

  constructor(readonly env: BackendEnv, readonly session: Session) {}

  get ws(): Workspace { return this.env.ws; }
  get cache(): ProjectCache { return this.env.cache; }

  /** The file the session shows. */
  get file(): string { return this.session.file; }
  get config() { return this.session.config; }

  /** The current text of a file (the session's file by default), with this request's changes. '' when unreadable. */
  text(file: string = this.file): string {
    return this.read(file) ?? '';
  }

  /** The current text of a file, or undefined when it cannot be read. */
  read(file: string): string | undefined {
    return this.changed.get(key(file)) ?? this.ws.read(file);
  }

  exists(file: string): boolean {
    return this.changed.has(key(file)) || this.ws.isOpen(file) || fs.existsSync(file);
  }

  /** Edits a file through the editor. False (and nothing done) when the edits overlap. */
  edit(edits: TextEdit[], file: string = this.file): boolean {
    if (!edits.length) return true;
    const before = this.text(file);
    let after: string;
    try {
      after = applyEdits(before, edits);
    } catch {
      return false;
    }
    this.changed.set(key(file), after);
    this.out.push({ kind: 'edit', file, edits });
    return true;
  }

  /** Replaces the whole text of a file through the editor (one edit, so one undo). */
  replace(text: string, file: string = this.file): boolean {
    const before = this.text(file);
    if (before === text) return true;
    return this.edit([{ start: 0, end: before.length, text }], file);
  }

  /** Writes a file straight to disk (a new file, or the .csproj). */
  write(file: string, text: string): void {
    this.changed.set(key(file), text);
    this.out.push({ kind: 'write', file, text });
  }

  copy(from: string, to: string): void { this.out.push({ kind: 'copy', from, to }); }
  post(message: HostMessage): void { this.out.push({ kind: 'post', message }); }
  toast(message: string): void { this.out.push({ kind: 'toast', message }); }
  notify(message: string): void { this.out.push({ kind: 'notify', message }); }
  select(path: string | null): void { this.out.push({ kind: 'select', path }); }
  refresh(...what: RefreshKind[]): void { this.out.push({ kind: 'refresh', what }); }
  openText(file: string, line?: number, column?: number): void { this.out.push({ kind: 'openText', file, line, column }); }
  openDesigner(file: string): void { this.out.push({ kind: 'openDesigner', file }); }
  openTemplate(listPath: string, title: string): void { this.out.push({ kind: 'openTemplate', listPath, title }); }
  clipboard(text: string): void { this.out.push({ kind: 'clipboard', text }); }
  confirm(message: string, detail: string, button: string, then: BackendMessage): void { this.out.push({ kind: 'confirm', message, detail, button, then }); }
  prompt(p: Omit<Extract<Effect, { kind: 'prompt' }>, 'kind'>): void { this.out.push({ kind: 'prompt', ...p }); }

  /** The .csproj that owns the session's file, if any. */
  csproj(): string | undefined {
    if (!this.projectCache) this.projectCache = { csproj: findProjectFor(this.file) };
    return this.projectCache.csproj;
  }

  /** The project that owns the session's file, read from its .csproj. */
  project(): ProjectInfo | undefined {
    const c = this.csproj();
    if (!c) return undefined;
    if (!this.projectCache!.info) this.projectCache!.info = readProject(c);
    return this.projectCache!.info;
  }

  /** The folder the project's files are looked for in: the project's, else the file's own. */
  projectDir(): string {
    const c = this.csproj();
    return c ? path.dirname(c) : path.dirname(this.file);
  }

  /** Nullable reference types are on in the project (the default when it cannot be read). */
  nullable(): boolean {
    return this.project()?.nullable ?? true;
  }

  /** The code-behind of the session's file (View.axaml.cs). */
  codeBehind(): string {
    return this.file + '.cs';
  }

  /** A project file named relative to the project folder, or undefined when it is outside the project or missing. */
  projectFile(rel: string): string | undefined {
    const dir = this.projectDir();
    const file = path.resolve(dir, rel);
    if (path.relative(dir, file).startsWith('..') || !this.exists(file)) return undefined;
    return file;
  }

  /** The text of every C# file of the project (editor text first). */
  csTexts(maxDepth = 8): string[] {
    const out: string[] = [];
    for (const f of listFiles(this.projectDir(), (n) => /\.cs$/i.test(n), maxDepth)) {
      const t = this.read(f);
      if (t !== undefined) out.push(t);
    }
    return out;
  }
}
