/* The designer's own component kit: the building blocks the designer UI is made of (see intentions.md, phase 2).
 *
 *   import { h, Button } from './components';
 *   h('div', { class: 'row', onClick: go }, 'text', Button({ label: 'Save', variant: 'primary' }));
 *
 * A component is a function (props, ...children) -> HTMLElement. Its definition also lists its states, so the
 * gallery and the tests can draw every component in every state:
 *   - an interaction state (hover, pressed, focus) is forced with an is-<state> class, which the CSS styles
 *     exactly like the real pseudo-class;
 *   - any other state (disabled, checked, invalid...) is a set of props. */
import './core.css';

/** Anything h() and the components take as a child: nodes, text, numbers, nested lists; null, false and true are skipped. */
export type Child = Node | string | number | boolean | null | undefined | Child[];

/** What cx() takes: names, lists, and { name: condition } maps. */
export type ClassValue = string | null | undefined | false | ClassValue[] | Record<string, unknown>;

/** Joins class names. */
export function cx(...parts: ClassValue[]): string {
  const out: string[] = [];
  const add = (p: ClassValue): void => {
    if (!p) return;
    if (Array.isArray(p)) p.forEach(add);
    else if (typeof p === 'object') { for (const [k, v] of Object.entries(p)) if (v) out.push(k); }
    else out.push(p);
  };
  parts.forEach(add);
  return out.join(' ');
}

/** Adds children to an element. */
export function append<T extends Node>(parent: T, children: Child): T {
  const add = (c: Child): void => {
    if (c === null || c === undefined || c === false || c === true) return;
    if (Array.isArray(c)) c.forEach(add);
    else parent.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  add(children);
  return parent;
}

/**
 * Props h() understands: class (anything cx takes), style (object or string), dataset, ref (called with the
 * element), on<Event> (listener), and any attribute; true sets an empty attribute, false, null and undefined skip.
 * value, checked, disabled and the like are set as properties so they stay live.
 */
export interface HProps {
  class?: ClassValue;
  style?: string | Partial<CSSStyleDeclaration>;
  dataset?: Record<string, string>;
  ref?: (el: HTMLElement) => void;
  [attr: string]: unknown;
}

const AS_PROPERTY = new Set(['value', 'checked', 'disabled', 'selected', 'indeterminate', 'readOnly', 'tabIndex', 'hidden', 'htmlFor', 'textContent']);

/** Makes an element. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: HProps | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'class') { const c = cx(v as ClassValue); if (c) e.className = c; }
    else if (k === 'style') { if (typeof v === 'string') e.style.cssText = v; else Object.assign(e.style, v); }
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k === 'ref') (v as (el: HTMLElement) => void)(e);
    else if (/^on[A-Z]/.test(k) && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (AS_PROPERTY.has(k)) (e as unknown as Record<string, unknown>)[k] = v;
    else if (v === false) continue;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  return append(e, children);
}

let nextId = 0;
/** A unique id for label and aria links. */
export const uid = (prefix = 'ui'): string => prefix + '-' + ++nextId;

/** Small line icons, drawn with currentColor. */
export const ICONS = {
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7',
  minus: 'M6 12h12',
  plus: 'M12 5v14M5 12h14',
  chevronDown: 'M6 9l6 6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  search: 'M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM20 20l-4-4',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z',
  info: 'M12 8h.01M11 12h1v5h1M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z',
  warning: 'M12 9v4M12 17h.01M10.3 4.3L2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z',
} as const;
export type IconName = keyof typeof ICONS;
/** An icon prop: a name from ICONS, or any node. */
export type IconRef = IconName | Node;

export const isIconName = (x: unknown): x is IconName => typeof x === 'string' && Object.prototype.hasOwnProperty.call(ICONS, x);

const SVG = 'http://www.w3.org/2000/svg';
export function icon(name: IconRef, size = 16): Node {
  if (name instanceof Node) return name;
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, String(v));
  svg.classList.add('ui-icon');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', ICONS[name]);
  svg.appendChild(p);
  return svg;
}

/** Interaction states the CSS can be forced into with an is-<state> class. */
export const FORCED = ['hover', 'pressed', 'focus'] as const;

/** One example the gallery draws. props and children may be functions, so they are made when drawn. */
export interface Example<P> {
  label: string;
  props?: P | (() => P);
  children?: Child[] | (() => Child[]);
}

export interface ComponentDef<P> {
  /** What it is for. */
  description: string;
  create(props: P, children: Child[]): HTMLElement;
  /** Every state it can be drawn in, besides default: 'force' for an interaction state, else the props. */
  states: Record<string, 'force' | Partial<P>>;
  examples: Example<P>[];
  /** The element an is-<state> class goes on (default: the root). */
  forceTarget?(el: HTMLElement): HTMLElement;
}

export type Component<P> = (props?: P, ...children: Child[]) => HTMLElement;

/** Every component, by name. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const components = new Map<string, ComponentDef<any>>();

/** Registers a component and returns the function that makes it. */
export function define<P>(name: string, def: ComponentDef<P>): Component<P> {
  components.set(name, def);
  return (props?: P, ...children: Child[]) => def.create((props || {}) as P, children);
}

export const lazy = <T>(v: T | (() => T)): T => (typeof v === 'function' ? (v as () => T)() : v);

/** Draws a component in one of its states (the gallery and the tests use this). */
export function render(name: string, props: object, children: Child[], state?: string): HTMLElement {
  const def = components.get(name);
  if (!def) throw new Error('No component ' + name);
  const st = state && state !== 'default' ? def.states[state] : undefined;
  const el = def.create(Object.assign({}, props, st && st !== 'force' ? st : {}), children || []);
  if (st === 'force') (def.forceTarget ? def.forceTarget(el) : el).classList.add('is-' + state);
  return el;
}
