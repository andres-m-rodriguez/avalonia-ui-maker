/**
 * Gradient brushes: reading a LinearGradientBrush, RadialGradientBrush or ConicGradientBrush element into plain
 * data for the designer, and checking the text the designer writes before it goes into a file.
 */
import { AxamlNode, getAttr, isPropertyElement, localName, parseAxaml } from './parser';

export const GRADIENT_TAGS = ['LinearGradientBrush', 'RadialGradientBrush', 'ConicGradientBrush'] as const;

export interface GradientStop {
  color: string;
  offset: number;
}

export interface Gradient {
  kind: 'linear' | 'radial' | 'conic';
  /** The attributes of the brush element as written, such as StartPoint, EndPoint, Center, RadiusX, Angle. */
  attrs: Record<string, string>;
  stops: GradientStop[];
}

const KIND: Record<string, Gradient['kind']> = { LinearGradientBrush: 'linear', RadialGradientBrush: 'radial', ConicGradientBrush: 'conic' };

export function isGradientElement(node: AxamlNode): boolean {
  return Object.prototype.hasOwnProperty.call(KIND, localName(node.name));
}

/** The gradient an element is, or null when it is not a gradient brush. */
export function parseGradient(node: AxamlNode): Gradient | null {
  const kind = KIND[localName(node.name)];
  if (!kind) return null;
  const attrs: Record<string, string> = {};
  for (const a of node.attrs) if (!/^(xmlns|x:)/.test(a.name)) attrs[a.name] = a.value;
  const stopNodes: AxamlNode[] = [];
  for (const c of node.children) {
    if (localName(c.name) === 'GradientStop') stopNodes.push(c);
    else if (isPropertyElement(c) && /\.GradientStops$/.test(localName(c.name))) stopNodes.push(...c.children.filter((s) => localName(s.name) === 'GradientStop'));
  }
  const stops = stopNodes.map((s) => {
    const off = Number(getAttr(s, 'Offset')?.value ?? '0');
    return { color: getAttr(s, 'Color')?.value ?? '#00000000', offset: Number.isFinite(off) ? off : 0 };
  });
  return { kind, attrs, stops };
}

/** The gradient written as the property element Type.Prop of the node, such as <Border.Background>. */
export function gradientOfProperty(node: AxamlNode, prop: string): { holder: AxamlNode; gradient: Gradient } | null {
  const holder = node.children.find((c) => isPropertyElement(c) && localName(c.name).split('.')[1] === prop);
  const el = holder ? holder.children.find(isGradientElement) : undefined;
  const gradient = el ? parseGradient(el) : null;
  return holder && gradient ? { holder, gradient } : null;
}

/**
 * Checks text a designer sends as a gradient brush: it must be one gradient element, with only GradientStop children
 * and plain attributes, so nothing but a brush can be written into a file. Returns the problem, or null when it is fine.
 */
export function gradientProblem(xml: string): string | null {
  if (xml.length > 4000) return 'That gradient is too long.';
  const parsed = parseAxaml(xml);
  const root = parsed.root;
  if (parsed.errors.length || !root || !isGradientElement(root)) return 'That is not a gradient brush.';
  if (root.end < xml.trimEnd().length) return 'Only one brush can be written.';
  if (root.attrs.some((a) => !/^[A-Za-z]+$/.test(a.name) && a.name !== 'x:Key')) return 'That gradient has an attribute that is not allowed.';
  const stops = root.children;
  if (stops.length < 2) return 'A gradient needs at least two stops.';
  for (const s of stops) {
    if (localName(s.name) !== 'GradientStop' || s.children.length || s.attrs.some((a) => a.name !== 'Color' && a.name !== 'Offset')) return 'A gradient can only hold GradientStop elements with a Color and an Offset.';
  }
  return null;
}

/** The element text with x:Key set, for a brush stored as a resource. */
export function withKey(xml: string, key: string): string {
  return xml.replace(/^(\s*<[A-Za-z]+)/, '$1 x:Key="' + key + '"');
}
