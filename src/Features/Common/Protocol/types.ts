/**
 * The data the designer protocol carries: what the backend tells the UI about the open file and its project.
 * Plain JSON shapes only, so any backend (TypeScript today, C# later) can produce them.
 */
import type { Gradient } from '../../../axaml/gradient';
import type { MemberInfo, MethodInfo } from '../../../axaml/codeBehind';
import type { FormKind, ModelInfo } from '../../../axaml/formGen';
import type { GridTrack, GridTracks, WNode } from '../../../axaml/model';
import type { SizeRules } from '../../../axaml/responsive';
import type { ProjectControl } from '../../../axaml/projectControls';
import type { buildWebviewCatalog } from '../../../axaml/catalog';

export type { MemberInfo, MethodInfo, ProjectControl, WNode, SizeRules, Gradient, GridTrack, GridTracks };

/** The control catalog and Avalonia facts the UI draws with (sent once, in init). */
export type Catalog = ReturnType<typeof buildWebviewCatalog>;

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

/** What a view's bindings can reach: the class of its data and that class's members. */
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
  /**
   * Elements below the root whose data is another class, by path: one with an x:DataType, or with
   * DataContext="{Binding Member}" whose member is a class. Bindings inside such an element read from that class.
   */
  scopes?: Record<string, BindScope>;
}

/** The data an element and its children bind to, when it is not the view's. */
export interface BindScope {
  className: string;
  /** 'x:DataType' when the element names the class, 'DataContext' when it is worked out from the binding only. */
  source: 'x:DataType' | 'DataContext';
  props: string[];
  members: MemberInfo[];
  types: Record<string, { ns: string; members: MemberInfo[] }>;
  methods?: MethodInfo[];
  /** The member path of the element's DataContext binding, such as SelectedTodo. */
  context?: string;
  /** The element's x:DataType as written, such as local:ListTodo. */
  dataType?: string;
}

/** A class the items of a list are (its ItemTemplate's x:DataType), with what the designer needs to write one in XAML. */
export interface ListItemType {
  name: string;
  ns: string;
  members: { name: string; type: string; kind: string; values?: string[] }[];
}

/** An enum of the project, for "Choose from enum values". */
export interface EnumRef { name: string; ns: string; values: string[] }

/** A view of the project, for the page bar. */
export interface PageInfo { file: string; name: string; kind: string; rel: string }

/** A class declared in the project's C# files, for the Code-behind list. */
export interface ProjectClass { name: string; ns: string; folder: string; file: string; props: number }

/** A font family the project ships. files are the font files, as URLs the webview can load. */
export interface ProjectFont { family: string; value: string; files: string[] }

/** A class a form can be made from, with the controls each field can use. */
export type FormModel = Omit<ModelInfo, 'fields'> & { fields: (ModelInfo['fields'][number] & { kinds: FormKind[] })[] };

/** A parse error, with its 1-based line (0 when it has no place). */
export interface DocError { message: string; line: number }

/** The component the open file is (Create component), with its own states. */
export interface ComponentInfo { name: string; ns: string; prefix: string | null; source: string; states: unknown[]; hasCode: boolean }

/** The open item template, in an item template tab. */
export interface TemplateInfo { listLocal: string; itemType: string; stale: { expected: string; current: string } | null }
