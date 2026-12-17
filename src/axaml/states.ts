/**
 * Pseudo-class state styles: a `Style` with a `:pointerover` (and similar) selector inside the element's own
 * `<Element.Styles>`, with one Setter per property. Pure functions over the AXAML text, no VS Code dependency.
 */
import { AxamlNode, getAttr, localName, nodeAtPath, parseAxaml, pathFromString } from './parser';
import { editStyleRule, templatePartFor } from './resources';
import { applyEdits, insertChild, removeAttr, removeNode, setAttr } from './edit';

/** The states the designer offers, by their label. */
export const STATE_PSEUDO: Record<string, string> = {
  hover: ':pointerover',
  pressed: ':pressed',
  focus: ':focus',
  selected: ':selected',
  disabled: ':disabled',
};

/** Properties a state style can set. */
export const STATE_PROPERTIES = ['Background', 'Foreground', 'BorderBrush', 'Opacity'];

/** Items inside these controls are what the state applies to, so the selector targets the item type. */
const ITEM_TYPE: Record<string, string> = {
  ListBox: 'ListBoxItem',
  ComboBox: 'ComboBoxItem',
  TabControl: 'TabItem',
  TreeView: 'TreeViewItem',
  Menu: 'MenuItem',
};

/** The selector for a state of an element, such as `ListBoxItem:pointerover` for a ListBox. */
export function stateSelector(elementName: string, state: string): string | null {
  const pseudo = STATE_PSEUDO[state];
  if (!pseudo) return null;
  const local = elementName.includes(':') ? elementName.slice(elementName.indexOf(':') + 1) : elementName;
  return (ITEM_TYPE[local] ?? local) + pseudo;
}

function xmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function nodeFor(text: string, pathStr: string): AxamlNode | null {
  return nodeAtPath(parseAxaml(text).root, pathFromString(pathStr));
}

/**
 * Sets the state style for one property on the element at `pathStr`. An empty value removes that override (and the
 * Style, when nothing else is left in it). Returns the new text, or null when the element or state is not valid.
 *
 * A value set directly on the element (Background="..." in the tag) beats every style, so the state style would never
 * show. When that is the case the value is moved into a base Style for the element's type, which keeps the look the
 * same and lets the state style win on hover.
 */
function setStateStyleOnly(text: string, pathStr: string, state: string, property: string, value: string): string | null {
  const first = nodeFor(text, pathStr);
  if (!first || !STATE_PROPERTIES.includes(property)) return null;
  const selector = stateSelector(first.name, state);
  if (!selector) return null;
  const stylesName = first.name + '.Styles';
  const baseSelector = localName(first.name);
  const clear = value.trim() === '';
  const current = () => nodeFor(text_, pathStr)!;
  let text_ = text;
  const stylesOf = (): AxamlNode | undefined => current().children.find((c) => c.name === stylesName);
  const styleFor = (sel: string): AxamlNode | undefined => stylesOf()?.children.find((c) => c.name === 'Style' && getAttr(c, 'Selector')?.value === sel);
  const setterFor = (st: AxamlNode, prop: string): AxamlNode | undefined => st.children.find((c) => c.name === 'Setter' && getAttr(c, 'Property')?.value === prop);

  if (clear) {
    const style = styleFor(selector);
    const setter = style && setterFor(style, property);
    if (!style || !setter) return text;
    text_ = applyEdits(text_, removeNode(text_, setter));
    const left = styleFor(selector);
    if (left && !left.children.some((c) => c.name === 'Setter')) text_ = applyEdits(text_, removeNode(text_, left));
    return text_;
  }

  // 1. the element's Styles property element
  if (!stylesOf()) {
    text_ = applyEdits(text_, insertChild(text_, current(), `<${stylesName} />`, 0));
  }

  // 2. a local value would beat the state style: move it into a base Style for the element type
  const local = current().attrs.find((a) => a.name === property);
  if (local) {
    const v = local.value;
    text_ = applyEdits(text_, removeAttr(text_, current(), property));
    const base = styleFor(baseSelector);
    const baseSetter = base && setterFor(base, property);
    if (baseSetter) text_ = applyEdits(text_, setAttr(text_, baseSetter, 'Value', v));
    else if (base) text_ = applyEdits(text_, insertChild(text_, base, `<Setter Property="${property}" Value="${xmlAttr(v)}" />`));
    else text_ = applyEdits(text_, insertChild(text_, stylesOf()!, `<Style Selector="${baseSelector}"><Setter Property="${property}" Value="${xmlAttr(v)}" /></Style>`));
  }

  // 3. the Style for this state, and its Setter
  const setterXml = `<Setter Property="${property}" Value="${xmlAttr(value.trim())}" />`;
  const style = styleFor(selector);
  if (!style) {
    return applyEdits(text_, insertChild(text_, stylesOf()!, `<Style Selector="${selector}">${setterXml}</Style>`));
  }
  const setter = setterFor(style, property);
  if (setter) return applyEdits(text_, setAttr(text_, setter, 'Value', value.trim()));
  return applyEdits(text_, insertChild(text_, style, setterXml));
}

/**
 * Sets a state style on an element. A colour the Fluent theme paints on a template part in that state (a Button's
 * content presenter, a TextBox's border element) is set on that part too.
 */
export function setStateStyle(text: string, pathStr: string, state: string, property: string, value: string): string | null {
  const out = setStateStyleOnly(text, pathStr, state, property, value);
  if (out === null) return null;
  const first = nodeFor(text, pathStr);
  const selector = first ? stateSelector(first.name, state) : null;
  if (!selector || !templatePartFor(selector, property)) return out;
  const mirrored = editStyleRule(out, selector, property, value);
  return mirrored.error !== undefined || mirrored.text === undefined ? out : mirrored.text;
}
