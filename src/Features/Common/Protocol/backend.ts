/**
 * The backend contract: what the VS Code shell asks of whatever reads and writes the project (TypeScript in this
 * process today, a C# process later). Everything crossing it is plain JSON, and every call is async, so the same
 * interface works over a pipe. The backend never touches VS Code: it returns Effects and the shell carries them out.
 */
import type { HostMessage, HostToUi, UiMessageType, UiToHost } from './messages';

/** A change to a span of a file's text (offsets into the text before any of the change is made). */
export interface TextEdit { start: number; end: number; text: string }

/** The settings the backend needs from the editor. */
export interface BackendConfig {
  /** Saved files stay saved after a designer edit (the shell does the saving; the backend only words its messages). */
  autoSave: boolean;
  /** Renaming a control renames its uses in the code-behind. */
  renameInCodeBehind: boolean;
  gridSize: number;
  /** The Windows accent color, for previewing the Fluent accent resources. */
  accent?: string;
}

/** One open designer: the file it shows and, for an item template tab, the list whose template it edits. */
export interface Session {
  file: string;
  template?: { listPath: string };
  config: BackendConfig;
}

/**
 * Something the shell does for the backend, in order. Edits to a file go through the editor (undo, unsaved state);
 * write and copy go straight to disk, for new files and binary assets.
 */
export type Effect =
  | { kind: 'edit'; file: string; edits: TextEdit[] }
  | { kind: 'write'; file: string; text: string }
  | { kind: 'copy'; from: string; to: string }
  | { kind: 'post'; message: HostMessage }
  /** A short message in the designer of the session's file. */
  | { kind: 'toast'; message: string }
  /** A message in the editor's own notification area. */
  | { kind: 'notify'; message: string }
  /** The controls to select once the edit has reached the UI (paths joined with |, null for none). */
  | { kind: 'select'; path: string | null }
  /** Sends fresh data to the designers of the session's file. */
  | { kind: 'refresh'; what: RefreshKind[] }
  /** Opens a text file beside the designer, optionally at a line and column (0-based). */
  | { kind: 'openText'; file: string; line?: number; column?: number }
  /** Opens a view in the designer, in place of the session's page. */
  | { kind: 'openDesigner'; file: string }
  /** Opens a tab that edits the ItemTemplate of the list at listPath. */
  | { kind: 'openTemplate'; listPath: string; title: string }
  | { kind: 'clipboard'; text: string }
  /** Asks before going on: when the person agrees, the shell sends `then` back to the backend. */
  | { kind: 'confirm'; message: string; detail: string; button: string; then: BackendMessage }
  /**
   * Asks for a value: when the person gives one, the shell sends `then` back with the value in `field`.
   * The answer must match `pattern` (else `patternMessage`) and not be one of `taken` (else `takenMessage`).
   */
  | { kind: 'prompt'; title: string; prompt: string; value: string; pattern: string; patternMessage: string; taken: string[]; takenMessage: string; field: string; then: BackendMessage };

export type RefreshKind = 'doc' | 'resources' | 'bindables' | 'folders' | 'classes' | 'pages';

/** Requests the shell sends the backend besides the UI's own messages: the second half of a dialog it showed. */
export interface ShellToBackend {
  /** pickImage, after the file was picked. */
  importImage: { paths: string[]; prop: string; file: string };
  /** importFont, after the files were picked. */
  importFonts: { files: string[] };
  /** paste, with what the clipboard holds. */
  pasteText: { parent: string; index?: number; text: string };
}

/** The UI's messages the backend handles; the shell handles the rest (navigation, dialogs, undo). */
export type BackendUiType = Exclude<UiMessageType, ShellOnlyType>;
export type ShellOnlyType = 'ready' | 'selection' | 'undo' | 'redo' | 'pickImage' | 'importFont' | 'paste' | 'openPage' | 'openCode' | 'openClassFile' | 'newPage' | 'duplicatePage' | 'createComponent';
const SHELL_ONLY = {
  ready: 1, selection: 1, undo: 1, redo: 1, pickImage: 1, importFont: 1, paste: 1, openPage: 1, openCode: 1, openClassFile: 1, newPage: 1, duplicatePage: 1, createComponent: 1,
} satisfies Record<ShellOnlyType, 1>;
/** The UI's messages the shell handles itself, at run time. */
export const SHELL_ONLY_TYPES = Object.keys(SHELL_ONLY) as ShellOnlyType[];

/** Every request the backend answers, by type. */
export type BackendRequests = Pick<UiToHost, BackendUiType> & ShellToBackend;
export type BackendMessage = { [K in keyof BackendRequests]: { type: K } & BackendRequests[K] }[keyof BackendRequests];
export type BackendMessageOf<K extends keyof BackendRequests> = { type: K } & BackendRequests[K];

/** What the shell can ask the backend to describe, to send to the UI. */
export type SnapshotType = 'init' | 'doc' | 'bindables' | 'listItemTypes' | 'resources' | 'projectFonts' | 'projectFolders' | 'projectClasses' | 'pages' | 'projectControls' | 'systemFonts';
export type Snapshot<K extends SnapshotType> = { type: K } & HostToUi[K];

export interface DesignerBackend {
  /** The text of a file open in an editor (unsaved typing included), or null when it closed. */
  syncDocument(file: string, text: string | null): void;
  /** Answers one request with the effects the shell carries out, in order. */
  handle(session: Session, message: BackendMessage): Promise<Effect[]>;
  /** Describes part of the session's state, to send to the UI. */
  snapshot<K extends SnapshotType>(session: Session, type: K): Promise<Snapshot<K>>;
  /** Changes when the class the view's bindings reach changes, so the shell knows when to send bindables again. */
  dataTypeKey(session: Session): Promise<string>;
}
