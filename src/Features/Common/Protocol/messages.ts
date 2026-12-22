/**
 * The designer protocol: every message between the UI (ui/) and the host, typed. The UI depends on nothing else,
 * so a different backend only has to speak these messages (see intentions.md). Each map gives the fields of a
 * message by its type; UiMessage and HostMessage are the messages themselves ({ type, ...fields }).
 */
import type { Op } from '../../../axaml/model';
import type {
  BindInfo, Catalog, ComponentInfo, DocError, EnumRef, FormModel, ListItemType, PageInfo, ProjectClass, ProjectControl,
  ProjectFont, ResourceInfo, SizeRules, TemplateInfo, WNode,
} from './types';

/** Bumped when a message changes in a way an older UI or backend would misread. Sent in init. */
export const PROTOCOL_VERSION = 1;

/** A row the UI fills in for a new model class or a control's new model. */
export interface PropRow { name: string; type?: string }

/** Messages the UI sends, by type. */
export interface UiToHost {
  // lifecycle and selection
  ready: {};
  /** The controls selected on the canvas (paths). Nothing on the host acts on it yet. */
  selection: { paths: string[] };
  undo: {};
  redo: {};

  // edits to the open document
  ops: {
    ops: Op[];
    selectOnly?: boolean;
    keepSelection?: boolean;
    selectParent?: boolean;
    /** Property just bound with {Binding X}: make it notify and set up the data context. */
    bind?: string;
    /** Several properties bound at once. */
    binds?: string[];
  };
  setSizeProps: { paths: string[]; range: string; changes: Record<string, string | null>; ops?: Op[] };
  setGradient: { paths: string[]; prop: string; xml: string };
  /** The columns or rows of a Grid with their sizes and limits; a limit makes the host write definition elements. */
  setGridTracks: { path: string; prop: 'ColumnDefinitions' | 'RowDefinitions'; tracks: { size: string; min?: string; max?: string }[] };
  /** Binds an element's DataContext to a member of the data around it and sets its x:DataType; no member clears both. */
  setDataContext: { path: string; member?: string };
  setDesignData: { path: string; itemType: string; values: Record<string, unknown> };
  setItemType: { path: string; itemType: string };
  setStateStyle: { path: string; state: string; property: string; value: string };
  wireEvent: { path: string; event: string; handler?: string };
  copy: { paths: string[]; cut?: boolean };
  paste: { parent: string; index?: number };
  pickImage: { paths: string[]; prop: string };
  importFont: {};
  retypeTemplate: { path?: string };

  // styles, classes and resources
  editStyle: {
    source?: string;
    selector: string;
    property?: string;
    value?: string | null;
    /** Several setters at once (Paste of a state's properties). */
    setters?: { property: string; value: string }[];
    remove?: boolean;
    bare?: boolean;
    itemsBare?: boolean;
    transitions?: { property: string; ms?: number; easing?: string }[];
    animation?: { preset: string; ms?: number; iter?: number } | null;
  };
  /** Puts the setters of a rule in this order of property names; setters not named keep their order after them. */
  reorderStyle: { source?: string; selector: string; order: string[] };
  addControlClass: { name: string; base: string; events?: string[]; folder?: string };
  removeStyleClass: { base: string; sources?: string[]; confirm?: boolean };
  /** Renames a style class of a control type ('' for a bare class) and the controls that have it. Without `to` the host asks. */
  renameClass: { control: string; cls: string; to?: string };
  moveToClass: { path: string; cls: string; props: string[]; source?: string };
  addResource: {
    kind: string;
    name: string;
    value: string;
    control?: string;
    property?: string;
    scope?: 'app' | 'page' | 'control';
    theme?: 'Light' | 'Dark';
    targetPath?: string;
    applyTo?: { paths: string[]; prop: string } | null;
  };
  addResources: { kind: 'color' | 'brush' | 'font'; theme?: 'Light' | 'Dark'; items: { name: string; value: string; theme?: 'Light' | 'Dark' }[] };
  saveColorResource: { name: string; light: string; dark: string; source?: string; selector: string; property: string };
  setBrushTone: { key: string; theme: 'Light' | 'Dark'; value: string; source?: string };
  setResourceValue: { key: string; value: string; theme?: 'Light' | 'Dark'; source?: string };
  deleteResource: { what: 'resource' | 'class' | 'style'; key: string; source: string; /** Set by the host once the person agreed. */ confirmed?: boolean };
  /** Renames a resource key and the uses it reaches. Without `to` the host asks for the new key. */
  renameResource: { key: string; source: string; to?: string };
  fillWithEnum: { path: string; name: string; bind?: string };
  shareListItems: { path: string; /** The key of the new list resource, set by the host once the person gave one. */ key?: string };
  useListResource: { path: string; key: string };

  // code-behind and members
  renameMember: { from: string; to: string };
  removeMember: { name: string };
  addProperty: { name: string; valueType: string };
  addStyledProperty: { name: string; valueType: string; twoWay?: boolean };
  addAttachedProperty: { name: string; valueType: string };
  exposeProperty: { path: string; prop: string; name: string; valueType: string; twoWay?: boolean };
  addCommand: { name: string };

  // generators
  loadFormModels: {};
  createForm: {
    model: { name: string; ns: string };
    folder?: string;
    name: string;
    title?: string;
    columns?: 1 | 2;
    buttons?: boolean;
    fields: { member: string; kind?: string; label?: string; required?: boolean; span?: 1 | 2; placeholder?: string }[];
  };
  createControl: {
    name: string;
    folder?: string;
    model?: { mode?: 'new' | 'existing' | 'none'; name?: string; ns?: string; folder?: string; observable?: boolean; props?: PropRow[] };
  };
  createModelClass: { name: string; folder?: string; props: PropRow[] | string; observable?: boolean };
  createItemTemplate: { path: string; itemType: string; prop?: string; control?: { tag: string; ns: string }; edit?: boolean };
  loadIcons: {};

  // components
  createComponent: {};
  compRecord: { pc: string; items: { path: string; property: string; value: string | null }[] };
  compClass: { path: string };
  compAddState: { label: string };
  compRemoveState: { pc: string };

  // navigation between files
  openPage: { file: string };
  newPage: { kind: string };
  duplicatePage: {};
  openTemplate: { path: string };
  openClassFile: { file: string };
  openCode: {};
  /** Opens the AXAML with the cursor on the element at path. */
  goToCode: { path: string };
}

/** The document message: the open file as a tree, with what the UI needs around it. */
export interface DocMessage {
  tree: WNode | null;
  errors: DocError[];
  kind: string;
  selectPath: string | null;
  file: string;
  sizeRules?: SizeRules;
  component?: ComponentInfo;
  template?: TemplateInfo;
}

/** Messages the host sends, by type. */
export interface HostToUi {
  init: { protocol: number; catalog: Catalog; gridSize: number };
  doc: DocMessage;
  selectPath: { paths: string[] };
  toast: { message: string };
  /** The Windows accent color, or undefined for the designer's default blue. */
  accent: { color?: string };
  pages: { current: string; items: PageInfo[]; project: string };
  projectControls: { items: ProjectControl[]; trees: Record<string, WNode> };
  projectClasses: { items: ProjectClass[] };
  projectFolders: { items: string[]; root: string };
  projectFonts: { items: ProjectFont[] };
  systemFonts: { items: string[] };
  fontImported: { items: { family: string; value: string }[] };
  resources: { items: ResourceInfo[] };
  listItemTypes: { items: ListItemType[]; lists: { key: string; itemType: string }[]; enums: EnumRef[] };
  bindables: { info: BindInfo | null };
  formModels: { items: FormModel[] };
  icons: { items: unknown[] };
  compOpenClass: { ctlType: string; cls: string; path: string };
  compStateAdded: { pc: string };
}

type Tagged<M> = { [K in keyof M]: { type: K } & M[K] }[keyof M];
/** A message from the UI. */
export type UiMessage = Tagged<UiToHost>;
/** A message to the UI. */
export type HostMessage = Tagged<HostToUi>;
export type UiMessageType = keyof UiToHost;
export type HostMessageType = keyof HostToUi;
/** One message of a given type. */
export type UiMessageOf<K extends UiMessageType> = { type: K } & UiToHost[K];
export type HostMessageOf<K extends HostMessageType> = { type: K } & HostToUi[K];

/** Every message type, at run time. TypeScript keeps these lists complete: a missing or extra name fails to compile. */
const UI_NAMES = {
  ready: 1, selection: 1, undo: 1, redo: 1, ops: 1, setSizeProps: 1, setGradient: 1, setGridTracks: 1, setDataContext: 1, setDesignData: 1, setItemType: 1, setStateStyle: 1,
  wireEvent: 1, copy: 1, paste: 1, pickImage: 1, importFont: 1, retypeTemplate: 1, editStyle: 1, reorderStyle: 1, addControlClass: 1, removeStyleClass: 1,
  moveToClass: 1, renameClass: 1, addResource: 1, addResources: 1, saveColorResource: 1, setBrushTone: 1, setResourceValue: 1, deleteResource: 1, renameResource: 1,
  fillWithEnum: 1, shareListItems: 1, useListResource: 1, renameMember: 1, removeMember: 1, addProperty: 1, addStyledProperty: 1,
  addAttachedProperty: 1, exposeProperty: 1, addCommand: 1, loadFormModels: 1, createForm: 1, createControl: 1, createModelClass: 1,
  createItemTemplate: 1, loadIcons: 1, createComponent: 1, compRecord: 1, compClass: 1, compAddState: 1, compRemoveState: 1, openPage: 1,
  newPage: 1, duplicatePage: 1, openTemplate: 1, openClassFile: 1, openCode: 1, goToCode: 1,
} satisfies Record<UiMessageType, 1>;
const HOST_NAMES = {
  init: 1, doc: 1, selectPath: 1, toast: 1, accent: 1, pages: 1, projectControls: 1, projectClasses: 1, projectFolders: 1, projectFonts: 1,
  systemFonts: 1, fontImported: 1, resources: 1, listItemTypes: 1, bindables: 1, formModels: 1, icons: 1, compOpenClass: 1, compStateAdded: 1,
} satisfies Record<HostMessageType, 1>;

export const UI_TO_HOST = Object.keys(UI_NAMES) as UiMessageType[];
export const HOST_TO_UI = Object.keys(HOST_NAMES) as HostMessageType[];

/** True when a value from the webview is a message this protocol knows. */
export function isUiMessage(v: unknown): v is UiMessage {
  return !!v && typeof v === 'object' && typeof (v as { type?: unknown }).type === 'string' && Object.prototype.hasOwnProperty.call(UI_NAMES, (v as { type: string }).type);
}
