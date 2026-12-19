/**
 * Writes new resources into an App.axaml: colours, brushes, corner radii, thicknesses and numbers into
 * Application.Resources, and style classes or control styles into Application.Styles. Pure functions over the AXAML text.
 */
import { AxamlNode, getAttr, localName, nodeAtPath, parseAxaml, pathFromString } from './parser';
import { applyEdits, indentUnit, insertChild, removeNode, setAttr } from './edit';
import { gradientProblem, withKey } from './gradient';
import { FONT_VALUE } from './fontFile';
import { FLUENT_STATE_PARTS } from './fluentParts';
import { componentRuleIndex, componentStateParts } from './component';

export type ResourceSpec =
  | { kind: 'color' | 'brush' | 'corner' | 'thickness' | 'number' | 'font'; key: string; value: string; theme?: 'Light' | 'Dark' }
  | { kind: 'styleClass'; control: string; cls: string; property: string; value: string }
  | { kind: 'styleType'; control: string; property: string; value: string };

export const RESOURCE_KINDS = ['color', 'brush', 'corner', 'thickness', 'number', 'font', 'styleClass', 'styleType'] as const;

/** Setter properties offered for a new style. */
export const STYLE_PROPERTIES = ['Background', 'Foreground', 'BorderBrush', 'BorderThickness', 'CornerRadius', 'Padding', 'Margin', 'FontSize', 'FontWeight', 'Opacity'];

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A property a Setter can set: any property of the control (FontFamily, IsChecked, HorizontalAlignment...), or an
 * attached one such as Grid.Row. STYLE_PROPERTIES stays the short list offered first.
 */
export function isStyleProperty(p: string): boolean {
  return /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)?$/.test(p);
}

function xmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function xmlAttr(value: string): string {
  return xmlText(value).replace(/"/g, '&quot;');
}

/** Checks a spec before anything is written. Returns the problem, or null when it can be written. */
export function validateSpec(spec: ResourceSpec): string | null {
  if (spec.kind === 'styleClass' || spec.kind === 'styleType') {
    if (!/^[A-Za-z_][\w.:]*$/.test(spec.control)) return '"' + spec.control + '" is not a control name.';
    if (spec.kind === 'styleClass' && !IDENT.test(spec.cls)) return '"' + spec.cls + '" is not a valid class name.';
    if (!isStyleProperty(spec.property)) return spec.property + ' is not a property name.';
    if (!spec.value.trim()) return 'Give the style a value.';
    return null;
  }
  if (!IDENT.test(spec.key)) return '"' + spec.key + '" is not a valid key.';
  if (!spec.value.trim()) return 'Give the resource a value.';
  if (spec.kind === 'brush' && spec.value.trim().startsWith('<')) return gradientProblem(spec.value.trim());
  if (spec.kind === 'font' && !FONT_VALUE.test(spec.value.trim())) return '"' + spec.value + '" is not a font family.';
  return null;
}

/** The selector a style spec writes, such as Button.primary or TextBlock. */
export function styleSelector(spec: { kind: 'styleClass' | 'styleType'; control: string; cls?: string }): string {
  return spec.kind === 'styleClass' ? `${spec.control}.${spec.cls}` : spec.control;
}

/** Ensures a child element exists under the element at parentPath. Returns the text, the child and its index. */
function ensureChild(text: string, parentPath: number[], name: string): { text: string; index: number } | null {
  let parent = nodeAtPath(parseAxaml(text).root, parentPath);
  if (!parent) return null;
  if (!parent.children.some((c) => c.name === name)) {
    text = applyEdits(text, insertChild(text, parent, `<${name} />`, 0));
    parent = nodeAtPath(parseAxaml(text).root, parentPath);
    if (!parent) return null;
  }
  const index = parent.children.findIndex((c) => c.name === name);
  return index < 0 ? null : { text, index };
}

const FAIL = { error: 'Could not find where to add the resource in App.axaml.' };

/**
 * Adds the resource or style to the App.axaml text. Returns the new text, or an error message the designer can show.
 */
export function addResourceToApp(app: string, spec: ResourceSpec): { text?: string; error?: string } {
  const problem = validateSpec(spec);
  if (problem) return { error: problem };
  const root = parseAxaml(app).root;
  if (!root || localName(root.name) !== 'Application') return { error: 'App.axaml has no Application root to add resources to.' };
  const rootPath: number[] = [];

  if (spec.kind === 'styleClass' || spec.kind === 'styleType') {
    // a style is one rule per selector: a property for a class that already has a rule is set on that rule
    return editStyleRule(app, styleSelector(spec), spec.property, spec.value);
  }

  // a key must be unused in the file, or the dictionary would fail at load; a Light or Dark value only has to be unused in its own theme
  if (!spec.theme && new RegExp('x:Key="' + spec.key + '"').test(app)) return { error: spec.key + ' is already a resource in App.axaml.' };
  const res = ensureChild(app, rootPath, 'Application.Resources');
  if (!res) return FAIL;
  const resPath = [res.index];
  const dict = ensureChild(res.text, resPath, 'ResourceDictionary');
  if (!dict) return FAIL;
  let text = dict.text;
  if (!/xmlns:x=/.test(text)) text = applyEdits(text, setAttr(text, nodeAtPath(parseAxaml(text).root, rootPath)!, 'xmlns:x', 'http://schemas.microsoft.com/winfx/2006/xaml'));
  const dictNode = nodeAtPath(parseAxaml(text).root, [res.index, dict.index]);
  if (!dictNode) return FAIL;
  if (spec.theme) return addThemed(text, [res.index, dict.index], spec.theme, spec.kind, spec.key, spec.value.trim());
  return { text: applyEdits(text, insertChild(text, dictNode, resourceElement(spec.kind, spec.key, spec.value.trim()))) };
}

/**
 * Adds a resource to the Light or Dark dictionary of the dictionary at dictPath, inside its ThemeDictionaries, creating
 * what is missing. The same key can live in both, so only that theme's dictionary is checked for it.
 */
function addThemed(text: string, dictPath: number[], theme: 'Light' | 'Dark', kind: 'color' | 'brush' | 'corner' | 'thickness' | 'number' | 'font', key: string, value: string): { text?: string; error?: string } {
  const td = ensureChild(text, dictPath, 'ResourceDictionary.ThemeDictionaries');
  if (!td) return FAIL;
  text = td.text;
  const tdPath = [...dictPath, td.index];
  let tdNode = nodeAtPath(parseAxaml(text).root, tdPath);
  if (!tdNode) return FAIL;
  const keyed = (n: AxamlNode) => localName(n.name) === 'ResourceDictionary' && getAttr(n, 'x:Key')?.value === theme;
  if (!tdNode.children.some(keyed)) {
    text = applyEdits(text, insertChild(text, tdNode, `<ResourceDictionary x:Key="${theme}" />`));
    tdNode = nodeAtPath(parseAxaml(text).root, tdPath);
    if (!tdNode) return FAIL;
  }
  const themeNode = tdNode.children.find(keyed);
  if (!themeNode) return FAIL;
  if (themeNode.children.some((c) => getAttr(c, 'x:Key')?.value === key)) return { error: key + ' already has a ' + theme + ' value in App.axaml.' };
  return { text: applyEdits(text, insertChild(text, themeNode, resourceElement(kind, key, value))) };
}

/** The element a keyed resource is written as, such as <SolidColorBrush x:Key="AccentBrush" Color="#2D6CDF" />. */
function resourceElement(kind: 'color' | 'brush' | 'corner' | 'thickness' | 'number' | 'font', key: string, value: string): string {
  const item: Record<'color' | 'brush' | 'corner' | 'thickness' | 'number' | 'font', string> = {
    color: `<Color x:Key="${key}">${xmlText(value)}</Color>`,
    brush: value.startsWith('<') ? withKey(value, key) : `<SolidColorBrush x:Key="${key}" Color="${xmlAttr(value)}" />`,
    corner: `<CornerRadius x:Key="${key}">${xmlText(value)}</CornerRadius>`,
    thickness: `<Thickness x:Key="${key}">${xmlText(value)}</Thickness>`,
    number: `<x:Double x:Key="${key}">${xmlText(value)}</x:Double>`,
    font: `<FontFamily x:Key="${key}">${xmlText(value)}</FontFamily>`,
  };
  return item[kind];
}

/**
 * Adds a keyed resource to an element of a view, such as <ContentPage.Resources> for the whole page or
 * <Border.Resources> for one control, and optionally points a property of some controls at it with
 * {DynamicResource Key}. Paths count every element child, as nodePath does.
 *
 * The properties are set first: that edit only changes attributes, so the element path stays valid for the
 * second edit, which adds the resource (and may add a <X.Resources> child, shifting the paths after it).
 */
export function addResourceToElement(
  text: string,
  elementPath: number[],
  spec: ResourceSpec,
  apply?: { paths: number[][]; prop: string },
): { text?: string; error?: string } {
  const problem = validateSpec(spec);
  if (problem) return { error: problem };
  if (spec.kind === 'styleClass' || spec.kind === 'styleType') return { error: 'A style goes to App.axaml.' };
  const key = spec.key;
  if (new RegExp('x:Key="' + key + '"').test(text)) return { error: key + ' is already a resource in this file.' };
  let root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  if (!nodeAtPath(root, elementPath)) return { error: 'That control is no longer in the file.' };

  // 1. point the properties at the resource
  if (apply && apply.paths.length && /^[A-Za-z_][\w.]*$/.test(apply.prop)) {
    const edits = apply.paths.map((p) => nodeAtPath(root, p)).filter((n): n is AxamlNode => !!n).flatMap((n) => setAttr(text, n, apply.prop, '{DynamicResource ' + key + '}'));
    text = applyEdits(text, edits);
    root = parseAxaml(text).root!;
  }
  // x:Key needs the XAML namespace on the root
  if (!/xmlns:x=/.test(text)) {
    text = applyEdits(text, setAttr(text, root, 'xmlns:x', 'http://schemas.microsoft.com/winfx/2006/xaml'));
    root = parseAxaml(text).root!;
  }
  // 2. add the resource, in the element's existing Resources (or its ResourceDictionary) or a new one
  const host = nodeAtPath(root, elementPath);
  if (!host) return { error: 'That control is no longer in the file.' };
  const item = resourceElement(spec.kind, key, spec.value.trim());
  const propName = host.name + '.Resources';
  const holder = host.children.find((c) => c.name === propName);
  if (holder) {
    const dict = holder.children.find((c) => localName(c.name) === 'ResourceDictionary') ?? holder;
    return { text: applyEdits(text, insertChild(text, dict, item)) };
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const snippet = `<${propName}>${eol}${indentUnit(text)}${item}${eol}</${propName}>`;
  return { text: applyEdits(text, insertChild(text, host, snippet, 0)) };
}

// ---------------------------------------------------------------- editing a style rule

/** Every Style element whose Selector is `selector`, anywhere under the element. */
function findStyles(node: AxamlNode | null, selector: string): AxamlNode[] {
  const out: AxamlNode[] = [];
  const walk = (n: AxamlNode) => {
    if (localName(n.name) === 'Style' && getAttr(n, 'Selector')?.value === selector) out.push(n);
    n.children.forEach(walk);
  };
  if (node) walk(node);
  return out;
}

/**
 * For a state selector such as Button.primary:pressed, the last rule of the same class (Button.primary, or one of its
 * states) to put the new rule after. Null for a selector with no state, or a class with no rule yet.
 */
function familyAnchor(root: AxamlNode, selector: string): AxamlNode | null {
  const m = /^([^:/\s]+):[\w-]+$/.exec(selector);
  if (!m) return null;
  const base = m[1];
  let last: AxamlNode | null = null;
  const walk = (n: AxamlNode) => {
    const s = localName(n.name) === 'Style' ? getAttr(n, 'Selector')?.value : undefined;
    if (s !== undefined && (s === base || s.startsWith(base + ':') || s.startsWith(base + ' /template/'))) last = n;
    n.children.forEach(walk);
  };
  walk(root);
  return last;
}

/** True for a Style that holds only setters and has no attribute but its Selector, so it can be folded into another. */
function isPlainRule(n: AxamlNode): boolean {
  // a Setter holding an element (a Template) cannot be folded by its Value
  return n.attrs.every((a) => a.name === 'Selector') && n.children.every((c) => localName(c.name) === 'Setter' && !c.children.length);
}

/**
 * Folds rules with the same selector under the same parent into the first one, so the class reads as one rule with
 * its properties. A later rule's setter wins over an earlier one, as it does when Avalonia applies them.
 */
export function mergeDuplicateStyles(text: string, selector: string): string {
  for (let guard = 0; guard < 100; guard++) {
    const root = parseAxaml(text).root;
    const all = findStyles(root, selector).filter(isPlainRule);
    const first = all.find((a) => all.some((b) => b !== a && b.parent === a.parent));
    if (!first) return text;
    const dup = all.find((b) => b !== first && b.parent === first.parent)!;
    const setters = dup.children.map((c) => ({ property: getAttr(c, 'Property')?.value ?? '', value: getAttr(c, 'Value')?.value ?? '' }));
    // remove the duplicate first: it comes after the first rule, so the first rule's offsets stay valid
    text = applyEdits(text, removeNode(text, dup));
    for (const s of setters) {
      if (!s.property) continue;
      const target = findStyles(parseAxaml(text).root, selector).filter(isPlainRule).find((n) => n.start === first.start);
      if (!target) return text;
      const existing = target.children.find((c) => getAttr(c, 'Property')?.value === s.property);
      text = applyEdits(text, existing
        ? setAttr(text, existing, 'Value', s.value)
        : insertChild(text, target, `<Setter Property="${xmlAttr(s.property)}" Value="${xmlAttr(s.value)}" />`));
    }
  }
  return text;
}

/**
 * Sets one setter of a style rule, or removes it when the value is empty. A rule that does not exist yet is created
 * in Application.Styles. A rule left with no setters is removed.
 */
function editStyleRuleOnly(text: string, selector: string, property: string, value: string): { text?: string; error?: string } {
  if (!isStyleProperty(property)) return { error: property + ' is not a property name.' };
  const v = value.trim();
  if (parseAxaml(text).root) text = mergeDuplicateStyles(text, selector);
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  const style = findStyles(root, selector)[0];
  if (!style) {
    if (!v) return { text };
    const snippet = `<Style Selector="${xmlAttr(selector)}">\n${indentUnit(text)}<Setter Property="${property}" Value="${xmlAttr(v)}" />\n</Style>`;
    // a state rule (Button.primary:pointerover) goes right after the class's other rules, so they read together
    const family = familyAnchor(root, selector);
    if (family && family.parent) {
      const at = family.parent.children.indexOf(family) + 1;
      return { text: applyEdits(text, insertChild(text, family.parent, snippet, at)) };
    }
    // a Styles file takes the rule at its root; an Application takes it in Application.Styles
    if (localName(root.name) === 'Styles') return { text: applyEdits(text, insertChild(text, root, snippet)) };
    // a view (a component's own classes) keeps its rules in its own <UserControl.Styles>, classes before its states
    if (localName(root.name) !== 'Application') {
      const holder = ensureChild(text, [], root.name + '.Styles');
      if (!holder) return FAIL;
      const holderNode = nodeAtPath(parseAxaml(holder.text).root, [holder.index]);
      if (!holderNode) return FAIL;
      return { text: applyEdits(holder.text, insertChild(holder.text, holderNode, snippet, componentRuleIndex(holderNode, selector))) };
    }
    const styles = ensureChild(text, [], 'Application.Styles');
    if (!styles) return FAIL;
    const stylesNode = nodeAtPath(parseAxaml(styles.text).root, [styles.index]);
    if (!stylesNode) return FAIL;
    return { text: applyEdits(styles.text, insertChild(styles.text, stylesNode, snippet)) };
  }
  const setter = style.children.find((c) => localName(c.name) === 'Setter' && getAttr(c, 'Property')?.value === property);
  if (!v) {
    if (!setter) return { text };
    let out = applyEdits(text, removeNode(text, setter));
    const left = findStyles(parseAxaml(out).root, selector)[0];
    if (left && !left.children.some((c) => localName(c.name) === 'Setter')) out = applyEdits(out, removeNode(out, left));
    return { text: out };
  }
  if (setter) return { text: applyEdits(text, setAttr(text, setter, 'Value', v)) };
  return { text: applyEdits(text, insertChild(text, style, `<Setter Property="${property}" Value="${xmlAttr(v)}" />`)) };
}

/**
 * Controls whose look is a ContentPresenter: their class can drop the theme's look (see setBareLook).
 */
export const BARE_TYPES = ['Button', 'ToggleButton', 'RepeatButton', 'HyperlinkButton', 'ListBoxItem', 'ComboBoxItem', 'ContentControl', 'Label', 'TextBox', 'ComboBox'];

/** The values a bare look starts from: nothing drawn but the content. A TextBox also drops the theme's minimum size. */
function bareValues(type: string): [string, string][] {
  // a ComboBox keeps room around its text and arrow, the rest start from nothing
  const v: [string, string][] = [['Background', 'Transparent'], ['BorderThickness', '0'], ['Padding', type === 'ComboBox' ? '10,6' : '0'], ['CornerRadius', '0']];
  if (type === 'TextBox') v.push(['MinHeight', '0'], ['MinWidth', '0']);
  return v;
}

/** True when the rule for this selector replaces the control's template. */
export function isBare(root: AxamlNode | null, selector: string): boolean {
  return findStyles(root, selector).some((s) => s.children.some(isTemplateSetter));
}

function isTemplateSetter(c: AxamlNode): boolean {
  return localName(c.name) === 'Setter' && getAttr(c, 'Property')?.value === 'Template';
}

const tb = (names: string[]) => names.map((b) => b + '="{TemplateBinding ' + b + '}"').join(' ');

function bareTemplate(type: string, unit: string): string {
  const u2 = unit + unit;
  if (type === 'ComboBox') {
    // the ComboBox needs its popup and items presenter, by name; its parts have no name the theme's rules target,
    // except the popup's Border#PopupBorder, which the class's dropdown rule styles
    return [
      '<Setter Property="Template">',
      unit + '<!-- Bare look: the box, its text, the arrow and the dropdown; the theme draws hover and open on parts this template does not have -->',
      unit + '<ControlTemplate>',
      u2 + '<Grid ColumnDefinitions="*,Auto">',
      u2 + unit + '<Border Grid.ColumnSpan="2" ' + tb(['Background', 'BorderBrush', 'BorderThickness', 'CornerRadius']) + ' />',
      u2 + unit + '<TextBlock Margin="{TemplateBinding Padding}" VerticalAlignment="Center" Text="{TemplateBinding PlaceholderText}" Foreground="{TemplateBinding PlaceholderForeground}" IsVisible="{TemplateBinding SelectionBoxItem, Converter={x:Static ObjectConverters.IsNull}}" />',
      u2 + unit + '<ContentControl Margin="{TemplateBinding Padding}" VerticalAlignment="Center" HorizontalAlignment="{TemplateBinding HorizontalContentAlignment}" Content="{TemplateBinding SelectionBoxItem}" ContentTemplate="{TemplateBinding SelectionBoxItemTemplate}" />',
      u2 + unit + '<PathIcon Grid.Column="1" Width="12" Height="12" Margin="0,0,10,0" IsHitTestVisible="False" Foreground="{TemplateBinding Foreground}" Data="M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z" />',
      u2 + unit + '<Popup Name="PART_Popup" IsOpen="{TemplateBinding IsDropDownOpen, Mode=TwoWay}" MinWidth="{Binding $parent[ComboBox].Bounds.Width}" MaxHeight="{TemplateBinding MaxDropDownHeight}" IsLightDismissEnabled="True" InheritsTransform="True">',
      u2 + u2 + '<Border Name="PopupBorder" Background="{DynamicResource ComboBoxDropDownBackground}" BorderBrush="{DynamicResource ComboBoxDropDownBorderBrush}" BorderThickness="1" CornerRadius="4" Padding="4">',
      u2 + u2 + unit + '<ScrollViewer>',
      u2 + u2 + u2 + '<ItemsPresenter Name="PART_ItemsPresenter" ItemsPanel="{TemplateBinding ItemsPanel}" />',
      u2 + u2 + unit + '</ScrollViewer>',
      u2 + u2 + '</Border>',
      u2 + unit + '</Popup>',
      u2 + '</Grid>',
      unit + '</ControlTemplate>',
      '</Setter>',
    ].join('\n');
  }
  if (type === 'TextBox') {
    // the TextBox needs its scroll viewer and text presenter, by name; the theme's hover and focus rules target
    // Border#PART_BorderElement, which this template does not have
    return [
      '<Setter Property="Template">',
      unit + '<!-- Bare look: only the text and its placeholder; the theme draws hover and focus on a part this template does not have -->',
      unit + '<ControlTemplate>',
      u2 + '<Border ' + tb(['Background', 'BorderBrush', 'BorderThickness', 'CornerRadius', 'Padding']) + '>',
      u2 + unit + '<ScrollViewer Name="PART_ScrollViewer" HorizontalScrollBarVisibility="{TemplateBinding (ScrollViewer.HorizontalScrollBarVisibility)}" VerticalScrollBarVisibility="{TemplateBinding (ScrollViewer.VerticalScrollBarVisibility)}">',
      u2 + u2 + '<Panel>',
      u2 + u2 + unit + '<TextBlock Text="{TemplateBinding PlaceholderText}" Foreground="{TemplateBinding PlaceholderForeground}" IsVisible="{TemplateBinding Text, Converter={x:Static StringConverters.IsNullOrEmpty}}" HorizontalAlignment="{TemplateBinding HorizontalContentAlignment}" VerticalAlignment="{TemplateBinding VerticalContentAlignment}" />',
      u2 + u2 + unit + '<TextPresenter Name="PART_TextPresenter" Text="{TemplateBinding Text, Mode=TwoWay}" ' + tb(['CaretBlinkInterval', 'CaretIndex', 'SelectionStart', 'SelectionEnd', 'TextAlignment', 'TextWrapping', 'LineHeight', 'LetterSpacing', 'PasswordChar', 'RevealPassword', 'SelectionBrush', 'SelectionForegroundBrush', 'CaretBrush']) + ' HorizontalAlignment="{TemplateBinding HorizontalContentAlignment}" VerticalAlignment="{TemplateBinding VerticalContentAlignment}" />',
      u2 + u2 + '</Panel>',
      // as in the Fluent template: the text cursor over the whole field, not only over the text
      u2 + u2 + '<ScrollViewer.Styles>',
      u2 + u2 + unit + '<Style Selector="ScrollContentPresenter#PART_ContentPresenter">',
      u2 + u2 + u2 + '<Setter Property="Cursor" Value="IBeam" />',
      u2 + u2 + unit + '</Style>',
      u2 + u2 + '</ScrollViewer.Styles>',
      u2 + unit + '</ScrollViewer>',
      u2 + '</Border>',
      unit + '</ControlTemplate>',
      '</Setter>',
    ].join('\n');
  }
  return [
    '<Setter Property="Template">',
    unit + '<!-- Bare look: the theme draws hover, pressed and selected on a part it finds by name, and this presenter has none -->',
    unit + '<ControlTemplate>',
    u2 + '<ContentPresenter ' + tb(['Background', 'BorderBrush', 'BorderThickness', 'CornerRadius', 'Padding', 'Content', 'ContentTemplate', 'HorizontalContentAlignment', 'VerticalContentAlignment']) + ' />',
    unit + '</ControlTemplate>',
    '</Setter>',
  ].join('\n');
}

/**
 * Drops (or restores) the theme's look for a style class such as Button.plain: the class gets a template that is
 * only a ContentPresenter, so the Fluent theme's hover, pressed and selected rules, which target a named part of its
 * own template, have nothing to apply to; and Background, BorderThickness, Padding and CornerRadius start from
 * nothing. Values the class already sets are kept. Its own state rules (Button.plain:pointerover) still work, since
 * the presenter takes the control's values. Restoring takes the template out and the starting values it added.
 */
/** The states of a ListBoxItem the Fluent theme highlights, written for the items of one list class. */
const LIST_ITEM_HIGHLIGHT = [':pointerover', ':pressed', ':selected', ':selected:pointerover', ':selected:pressed', ':selected:focus'];
const listItemSelector = (listSelector: string, st: string) => listSelector + ' ListBoxItem' + st + ' /template/ ContentPresenter#PART_ContentPresenter';

/**
 * Drops (or restores) the theme highlight of the items of a ListBox class: a transparent Background for every state, on
 * the presenter the theme draws it on. Items made from ItemsSource are covered, as the rule is scoped to the list.
 */
export function setListItemsBare(text: string, listSelector: string, bare: boolean): { text?: string; error?: string } {
  if (!/^ListBox\.[\w-]+$/.test(listSelector.trim())) return { error: 'Only a class of a ListBox can drop the highlight of its items.' };
  let out = text;
  for (const st of LIST_ITEM_HIGHLIGHT) {
    const sel = listItemSelector(listSelector.trim(), st);
    const r = bare ? editStyleRuleOnly(out, sel, 'Background', 'Transparent') : removeStyleRule(out, sel);
    if (r.error !== undefined && bare) return r;
    if (r.text !== undefined) out = r.text;
  }
  // the theme also pads each item (ListBoxItemPadding): a bare list leaves all spacing to its own template
  const pad = editStyleRuleOnly(out, listSelector.trim() + ' ListBoxItem', 'Padding', bare ? '0' : '');
  if (pad.error !== undefined && bare) return pad;
  if (pad.text !== undefined) out = pad.text;
  return { text: out };
}

export function setBareLook(text: string, selector: string, bare: boolean): { text?: string; error?: string } {
  const type = /^([A-Za-z]\w*)/.exec(selector.trim())?.[1] ?? '';
  if (!BARE_TYPES.includes(type)) return { error: 'Only controls that show content can drop the default look: ' + BARE_TYPES.join(', ') + '.' };
  let out = text;
  if (bare) {
    // the TextBox template uses x:Static: the file needs the XAML namespace
    const top = parseAxaml(out).root;
    if ((type === 'TextBox' || type === 'ComboBox') && top && !top.attrs.some((a) => a.name === 'xmlns:x')) out = applyEdits(out, setAttr(out, top, 'xmlns:x', 'http://schemas.microsoft.com/winfx/2006/xaml'));
    for (const [p, v] of bareValues(type)) {
      const style = findStyles(parseAxaml(out).root, selector)[0];
      if (style && style.children.some((c) => localName(c.name) === 'Setter' && getAttr(c, 'Property')?.value === p)) continue;
      const r = editStyleRuleOnly(out, selector, p, v);
      if (r.error !== undefined || r.text === undefined) return r;
      out = r.text;
    }
    const style = findStyles(parseAxaml(out).root, selector)[0];
    if (!style) return { error: 'Could not find the rule ' + selector + '.' };
    if (!style.children.some(isTemplateSetter)) out = applyEdits(out, insertChild(out, style, bareTemplate(type, indentUnit(out))));
    return { text: out };
  }
  const style = findStyles(parseAxaml(out).root, selector)[0];
  const tpl = style && style.children.find(isTemplateSetter);
  if (!tpl) return { text };
  out = applyEdits(out, removeNode(out, tpl));
  for (const [p, v] of bareValues(type)) {
    const s = findStyles(parseAxaml(out).root, selector)[0];
    const setter = s && s.children.find((c) => localName(c.name) === 'Setter' && getAttr(c, 'Property')?.value === p);
    if (setter && getAttr(setter, 'Value')?.value === v) {
      const r = editStyleRuleOnly(out, selector, p, '');
      if (r.text !== undefined) out = r.text;
    }
  }
  return { text: out };
}

/**
 * The template part rules a state colour also needs: for TextBox.search:pointerover and Background, the rule
 * TextBox.search:pointerover /template/ Border#PART_BorderElement. Empty when the theme paints that colour on the
 * control itself, or for selectors that are not a control type with classes and one state.
 */
export function templatePartsFor(selector: string, property?: string): string[] {
  // the control may sit inside a class: ComboBox.pick ComboBoxItem:selected is a ComboBoxItem in its selected state
  // two states (ListBoxItem:selected:pointerover) take the parts of each, once
  const m = /^((?:[^\s/]+\s+)*)([A-Za-z]\w*)((?:\.[\w-]+)*)((?::[\w-]+)+)$/.exec(selector.trim());
  if (!m || /\/template\//.test(selector)) return [];
  const states = m[4].slice(1).split(':');
  const rules = states.length === 1 ? FLUENT_STATE_PARTS[m[2]]?.[states[0]] ?? [] : states.flatMap((st) => (FLUENT_STATE_PARTS[m[2]]?.[st] ?? []).filter(([part]) => !part.startsWith('@')));
  const out = rules
    .filter(([, props]) => property === undefined || props.includes(property))
    .map(([part]) => (part.startsWith('@') ? `${m[1]}${m[2]}${m[3]} /template/ ${part.slice(1)}` : `${selector.trim()} /template/ ${part}`));
  return [...new Set(out)];
}
/** True when a state colour of this rule must also be set on a template part. */
export function templatePartFor(selector: string, property: string): boolean {
  return templatePartsFor(selector, property).length > 0;
}

/**
 * Sets a setter of a style rule, and for a state colour the Fluent theme paints on a template part also the same
 * colour on that part. The part rules are written beside the state rule, so they stay in the same scope.
 */
export function editStyleRule(text: string, selector: string, property: string, value: string): { text?: string; error?: string } {
  const base = editStyleRuleOnly(text, selector, property, value);
  if (base.error !== undefined || base.text === undefined) return base;
  let out = base.text;
  const v = value.trim();
  // a class with a bare look has no theme parts to mirror the colour onto
  const owner = selector.trim().replace(/:[\w-]+$/, '');
  if (owner !== selector.trim() && isBare(parseAxaml(out).root, owner)) return { text: out };
  // a state of a component sets the colour on the part's template too (component.ts componentStateParts)
  const typeOfName = (nm: string): string | undefined => {
    let found: string | undefined;
    const walk = (n: AxamlNode) => { if (found) return; if ((getAttr(n, 'x:Name')?.value ?? getAttr(n, 'Name')?.value) === nm) found = localName(n.name); n.children.forEach(walk); };
    const r = parseAxaml(out).root;
    if (r) walk(r);
    return found;
  };
  for (const part of templatePartsFor(selector, property).concat(componentStateParts(selector, property, typeOfName))) {
    const root = parseAxaml(out).root;
    if (!root) return { error: 'The file has AXAML errors.' };
    if (!v || findStyles(root, part).length) {
      if (!findStyles(root, part).length) continue;
      const r = editStyleRuleOnly(out, part, property, v);
      if (r.text !== undefined) out = r.text;
      continue;
    }
    const anchor = findStyles(root, selector)[0];
    if (!anchor || !anchor.parent) continue;
    const snippet = `<Style Selector="${xmlAttr(part)}">\n${indentUnit(out)}<Setter Property="${property}" Value="${xmlAttr(v)}" />\n</Style>`;
    out = applyEdits(out, insertChild(out, anchor.parent, snippet));
  }
  return { text: out };
}

/** Sets several properties on one rule (made when missing), in order: the setters of a copied state pasted into another. */
export function setManySetters(text: string, selector: string, setters: Record<string, unknown>[]): { text?: string; error?: string } {
  let cur = text;
  let n = 0;
  for (const s of setters) {
    const property = String(s.property ?? '').trim();
    const value = String(s.value ?? '');
    if (!property || value === '') continue;
    const res = editStyleRule(cur, selector, property, value);
    if (res.error !== undefined || res.text === undefined) return res;
    cur = res.text;
    n++;
  }
  return n ? { text: cur } : { error: 'Nothing to paste.' };
}
/**
 * Removes a whole style class: every rule of the family, so Button.primary, its states (Button.primary:pointerover)
 * and their template part rules (Button.primary:pressed /template/ ContentPresenter#PART_ContentPresenter). Rules
 * that only mention the class among other selectors (StackPanel > Button.primary) are kept.
 */
export function removeStyleClass(text: string, base: string): { text?: string; error?: string; removed?: number } {
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const family = new RegExp('^' + esc + '(?::[A-Za-z][\\w-]*)?(?:\\s+/template/\\s.*)?$');
  const found: AxamlNode[] = [];
  const walk = (n: AxamlNode) => {
    // a matched rule is removed with everything inside it, so its children are not visited
    if (localName(n.name) === 'Style' && family.test((getAttr(n, 'Selector')?.value ?? '').trim())) { found.push(n); return; }
    n.children.forEach(walk);
  };
  walk(root);
  if (!found.length) return { text, removed: 0 };
  return { text: applyEdits(text, found.reverse().map((n) => removeNode(text, n)).flat()), removed: found.length };
}

/**
 * Removes the resource with this x:Key: the plain entry and its value in each theme dictionary. A theme dictionary
 * left empty is removed too, and so is ThemeDictionaries when it holds no theme any more.
 */
export function removeResource(text: string, key: string): { text?: string; error?: string; removed?: number } {
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  const found: AxamlNode[] = [];
  const emptied: AxamlNode[] = [];
  const isThemes = (n: AxamlNode) => /\.ThemeDictionaries$/.test(localName(n.name));
  const walk = (n: AxamlNode, parent?: AxamlNode) => {
    // the keyed dictionaries inside ThemeDictionaries (x:Key="Light") are containers, not resources
    const isThemeDict = !!parent && isThemes(parent);
    if (!isThemeDict && localName(n.name) !== 'Style' && getAttr(n, 'x:Key')?.value === key) { found.push(n); return; }
    n.children.forEach((c) => walk(c, n));
  };
  walk(root);
  if (!found.length) return { text, removed: 0 };
  // a theme dictionary whose only entries go, goes with them; then ThemeDictionaries if all its themes went
  const parentOf = (target: AxamlNode): AxamlNode | undefined => {
    let hit: AxamlNode | undefined;
    const look = (n: AxamlNode) => { if (n.children.includes(target)) hit = n; else n.children.forEach(look); };
    look(root);
    return hit;
  };
  const gone = new Set(found);
  const themesSeen = new Set<AxamlNode>();
  for (const n of found) {
    const dict = parentOf(n);
    const themes = dict ? parentOf(dict) : undefined;
    if (!dict || !themes || !isThemes(themes)) continue;
    if (dict.children.every((c) => gone.has(c))) { emptied.push(dict); themesSeen.add(themes); }
  }
  for (const d of emptied) for (const c of d.children) gone.delete(c);
  const removeThemes = [...themesSeen].filter((t) => t.children.every((d) => emptied.includes(d)));
  for (const t of removeThemes) for (const d of t.children) emptied.splice(emptied.indexOf(d), 1);
  const nodes = [...gone, ...emptied, ...removeThemes].sort((a, b) => b.start - a.start);
  return { text: applyEdits(text, nodes.map((n) => removeNode(text, n)).flat()), removed: found.length };
}

/** Removes every rule with this selector, and for a state also its template part rules. */
export function removeStyleRule(text: string, selector: string): { text?: string; error?: string } {
  const root = parseAxaml(text).root;
  if (!root) return { error: 'The file has AXAML errors.' };
  const found = [...findStyles(root, selector), ...templatePartsFor(selector).flatMap((p) => findStyles(root, p))];
  if (!found.length) return { text };
  return { text: applyEdits(text, found.reverse().map((n) => removeNode(text, n)).flat()) };
}
