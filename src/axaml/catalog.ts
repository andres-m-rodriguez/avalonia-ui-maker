/**
 * Avalonia control catalog: toolbox sections, property metadata (types, enum
 * values, categories, defaults, descriptions) and events with their handler
 * signatures. This is the single source of truth for the designer webview,
 * the code-behind generator and the AXAML IntelliSense provider.
 */

import { buildDesignData } from './designData';
import { EXTRA_ATTACHED, EXTRA_PROPS } from './catalogExtra';

export type PropKind = 'string' | 'number' | 'bool' | 'tristate' | 'enum' | 'color' | 'thickness' | 'corner' | 'font' | 'image' | 'text';

export interface PropDef {
  name: string;
  kind: PropKind;
  category: string;
  desc: string;
  values?: string[];
  default?: string;
  attached?: boolean;
}

export interface EventDef {
  name: string;
  args: string; // fully qualified event args type for the generated handler
  desc: string;
}

export type ContainerKind = 'none' | 'grid' | 'stack' | 'wrap' | 'dock' | 'canvas' | 'uniform' | 'single' | 'tab' | 'items' | 'split' | 'relative';

export interface ControlDef {
  tag: string;
  section: string;
  desc: string;
  container: ContainerKind;
  props: PropDef[];
  events: EventDef[];
  snippet: string; // default AXAML inserted by the toolbox
  defaultEvent?: string;
  hAlign?: string; // Avalonia default HorizontalAlignment when not Stretch
  vAlign?: string; // Avalonia default VerticalAlignment when not Stretch (from THEME_VALIGN)
  contentProp?: string; // property that holds inline content (Content / Text / Header)
  note?: string; // extra requirement shown when dropped (e.g. NuGet package)
  base?: string;
}

const P = (
  name: string,
  kind: PropKind,
  category: string,
  desc: string,
  values?: string[],
  def?: string,
  attached?: boolean
): PropDef => ({ name, kind, category, desc, values, default: def, attached });

export const NAMED_COLORS: string[] = [
  'AliceBlue', 'AntiqueWhite', 'Aqua', 'Aquamarine', 'Azure', 'Beige', 'Bisque', 'Black', 'BlanchedAlmond', 'Blue', 'BlueViolet', 'Brown', 'BurlyWood', 'CadetBlue', 'Chartreuse', 'Chocolate', 'Coral', 'CornflowerBlue', 'Cornsilk', 'Crimson', 'Cyan', 'DarkBlue', 'DarkCyan', 'DarkGoldenrod', 'DarkGray', 'DarkGreen', 'DarkKhaki', 'DarkMagenta', 'DarkOliveGreen', 'DarkOrange', 'DarkOrchid', 'DarkRed', 'DarkSalmon', 'DarkSeaGreen', 'DarkSlateBlue', 'DarkSlateGray', 'DarkTurquoise', 'DarkViolet', 'DeepPink', 'DeepSkyBlue', 'DimGray', 'DodgerBlue', 'Firebrick', 'FloralWhite', 'ForestGreen', 'Fuchsia', 'Gainsboro', 'GhostWhite', 'Gold', 'Goldenrod', 'Gray', 'Green', 'GreenYellow', 'Honeydew', 'HotPink', 'IndianRed', 'Indigo', 'Ivory', 'Khaki', 'Lavender', 'LavenderBlush', 'LawnGreen', 'LemonChiffon', 'LightBlue', 'LightCoral', 'LightCyan', 'LightGoldenrodYellow', 'LightGray', 'LightGreen', 'LightPink', 'LightSalmon', 'LightSeaGreen', 'LightSkyBlue', 'LightSlateGray', 'LightSteelBlue', 'LightYellow', 'Lime', 'LimeGreen', 'Linen', 'Magenta', 'Maroon', 'MediumAquamarine', 'MediumBlue', 'MediumOrchid', 'MediumPurple', 'MediumSeaGreen', 'MediumSlateBlue', 'MediumSpringGreen', 'MediumTurquoise', 'MediumVioletRed', 'MidnightBlue', 'MintCream', 'MistyRose', 'Moccasin', 'NavajoWhite', 'Navy', 'OldLace', 'Olive', 'OliveDrab', 'Orange', 'OrangeRed', 'Orchid', 'PaleGoldenrod', 'PaleGreen', 'PaleTurquoise', 'PaleVioletRed', 'PapayaWhip', 'PeachPuff', 'Peru', 'Pink', 'Plum', 'PowderBlue', 'Purple', 'Red', 'RosyBrown', 'RoyalBlue', 'SaddleBrown', 'Salmon', 'SandyBrown', 'SeaGreen', 'SeaShell', 'Sienna', 'Silver', 'SkyBlue', 'SlateBlue', 'SlateGray', 'Snow', 'SpringGreen', 'SteelBlue', 'Tan', 'Teal', 'Thistle', 'Tomato', 'Transparent', 'Turquoise', 'Violet', 'Wheat', 'White', 'WhiteSmoke', 'Yellow', 'YellowGreen',
];

export const FONT_FAMILIES = ['Segoe UI', 'Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Inter', 'Cascadia Code'];
export const FONT_SIZES = ['8', '9', '10', '11', '12', '14', '16', '18', '20', '24', '28', '32', '36', '48', '72'];

const HALIGN = ['Left', 'Center', 'Right', 'Stretch'];
const VALIGN = ['Top', 'Center', 'Bottom', 'Stretch'];
const WEIGHTS = ['Thin', 'ExtraLight', 'Light', 'SemiLight', 'Normal', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black', 'ExtraBlack'];
const ORIENT = ['Horizontal', 'Vertical'];

// ------------------------------------------------------------------ property groups

/** Properties every Control has (Layoutable / Visual / InputElement / Control). */
export const COMMON_PROPS: PropDef[] = [
  P('Name', 'string', 'Design', 'The name used to reference the control from code-behind (becomes a field).'),
  P('Width', 'number', 'Layout', 'Fixed width in device-independent pixels. Leave empty for automatic sizing.', undefined, 'NaN'),
  P('Height', 'number', 'Layout', 'Fixed height in device-independent pixels. Leave empty for automatic sizing.', undefined, 'NaN'),
  P('MinWidth', 'number', 'Layout', 'Minimum width.', undefined, '0'),
  P('MinHeight', 'number', 'Layout', 'Minimum height.', undefined, '0'),
  P('MaxWidth', 'number', 'Layout', 'Maximum width.', undefined, 'Infinity'),
  P('MaxHeight', 'number', 'Layout', 'Maximum height.', undefined, 'Infinity'),
  P('Margin', 'thickness', 'Layout', 'Outer spacing: one value, "horizontal,vertical", or "left,top,right,bottom".', undefined, '0'),
  P('HorizontalAlignment', 'enum', 'Layout', 'Horizontal placement within the parent layout slot.', HALIGN, 'Stretch'),
  P('VerticalAlignment', 'enum', 'Layout', 'Vertical placement within the parent layout slot.', VALIGN, 'Stretch'),
  P('IsVisible', 'bool', 'Appearance', 'Whether the control is visible and takes part in layout.', undefined, 'True'),
  P('Opacity', 'number', 'Appearance', 'Opacity from 0 (transparent) to 1 (opaque).', undefined, '1'),
  P('ClipToBounds', 'bool', 'Appearance', 'Clip content that extends past the control bounds.', undefined, 'False'),
  P('ZIndex', 'number', 'Appearance', 'Drawing order among siblings; higher values draw on top.', undefined, '0'),
  P('IsEnabled', 'bool', 'Behavior', 'Whether the control responds to user input.', undefined, 'True'),
  P('Focusable', 'bool', 'Behavior', 'Whether the control can receive keyboard focus.', undefined, 'False'),
  P('IsTabStop', 'bool', 'Behavior', 'Whether the control is included in tab navigation.', undefined, 'True'),
  P('TabIndex', 'number', 'Behavior', 'Order of the control in tab navigation.', undefined, '0'),
  P('Cursor', 'enum', 'Behavior', 'Mouse cursor shown over the control.', ['Arrow', 'Hand', 'IBeam', 'Wait', 'Cross', 'Help', 'No', 'SizeAll', 'SizeWestEast', 'SizeNorthSouth', 'AppStarting', 'UpArrow', 'None']),
  P('Classes', 'string', 'Design', 'Space separated style classes, for example "accent large".'),
  P('Tag', 'string', 'Design', 'An arbitrary object associated with the control.'),
  P('ToolTip.Tip', 'string', 'Behavior', 'Tooltip text shown when the pointer hovers over the control.', undefined, undefined, true),
  P('FlowDirection', 'enum', 'Layout', 'Direction content flows in: RightToLeft mirrors the layout for languages such as Arabic.', ['LeftToRight', 'RightToLeft'], 'LeftToRight'),
  P('UseLayoutRounding', 'bool', 'Layout', 'Round sizes and positions to whole pixels for crisp edges.', undefined, 'True'),
  P('IsHitTestVisible', 'bool', 'Behavior', 'Whether the control can be hit by the pointer. False lets clicks pass through it.', undefined, 'True'),
  P('RenderTransform', 'string', 'Appearance', 'A transform drawn after layout, such as "rotate(15deg)", "scale(1.2)" or "translate(10px, 0)".'),
  P('RenderTransformOrigin', 'string', 'Appearance', 'Point the transform turns and scales around, such as "50%,50%" (the centre) or "0,0" (top left).', undefined, '50%,50%'),
  P('Effect', 'string', 'Appearance', 'A visual effect, such as "blur(4)" or "drop-shadow(0 4 8 #40000000)".'),
  P('OpacityMask', 'color', 'Brush', 'A brush whose transparency is applied to the control, usually a gradient to fade it out.'),
  P('DataContext', 'string', 'Data', 'The object bindings read from, usually {Binding Something} or set from code.'),
  P('Theme', 'string', 'Appearance', 'A ControlTheme that replaces the control\'s look, such as {StaticResource MyButtonTheme}.'),
];

export const ATTACHED_PROPS: Record<string, PropDef[]> = {
  grid: [
    P('Grid.Row', 'number', 'Layout', 'Row of the parent Grid that contains the control.', undefined, '0', true),
    P('Grid.Column', 'number', 'Layout', 'Column of the parent Grid that contains the control.', undefined, '0', true),
    P('Grid.RowSpan', 'number', 'Layout', 'Number of rows the control spans.', undefined, '1', true),
    P('Grid.ColumnSpan', 'number', 'Layout', 'Number of columns the control spans.', undefined, '1', true),
  ],
  canvas: [
    P('Canvas.Left', 'number', 'Layout', 'Distance from the left edge of the Canvas.', undefined, 'NaN', true),
    P('Canvas.Top', 'number', 'Layout', 'Distance from the top edge of the Canvas.', undefined, 'NaN', true),
    ...EXTRA_ATTACHED.canvas,
  ],
  dock: [P('DockPanel.Dock', 'enum', 'Layout', 'Side of the DockPanel the control is docked to.', ['Left', 'Top', 'Right', 'Bottom'], 'Left', true)],
  relative: [...EXTRA_ATTACHED.relative],
  stack: [],
  wrap: [],
  uniform: [],
  single: [],
  tab: [],
  items: [],
  split: [],
  none: [],
};

const TEMPLATED: PropDef[] = [
  P('Background', 'color', 'Brush', 'Background brush: a color name, #hex, or {DynamicResource ...}.'),
  P('Foreground', 'color', 'Brush', 'Foreground (text) brush.'),
  P('BorderBrush', 'color', 'Brush', 'Border brush.'),
  P('BorderThickness', 'thickness', 'Appearance', 'Border thickness.', undefined, '0'),
  P('CornerRadius', 'corner', 'Appearance', 'Corner radius: one value or "topLeft,topRight,bottomRight,bottomLeft".', undefined, '0'),
  P('Padding', 'thickness', 'Layout', 'Inner spacing between the border and the content.', undefined, '0'),
  P('FontFamily', 'font', 'Text', 'Font family name.'),
  P('FontSize', 'number', 'Text', 'Font size in device-independent pixels.', undefined, '12'),
  P('FontWeight', 'enum', 'Text', 'Font weight.', WEIGHTS, 'Normal'),
  P('FontStyle', 'enum', 'Text', 'Font style.', ['Normal', 'Italic', 'Oblique'], 'Normal'),
  P('FontStretch', 'enum', 'Text', 'How wide the letters are, for fonts that have condensed or expanded faces.', ['UltraCondensed', 'ExtraCondensed', 'Condensed', 'SemiCondensed', 'Normal', 'SemiExpanded', 'Expanded', 'ExtraExpanded', 'UltraExpanded'], 'Normal'),
  P('LetterSpacing', 'number', 'Text', 'Extra space between letters, in pixels.', undefined, '0'),
  P('BackgroundSizing', 'enum', 'Appearance', 'How far the background reaches under the border.', ['InnerBorderEdge', 'OuterBorderEdge', 'CenterBorder'], 'CenterBorder'),
];

const CONTENT: PropDef[] = [
  P('HorizontalContentAlignment', 'enum', 'Layout', 'Horizontal alignment of the content inside the control.', HALIGN, 'Left'),
  P('VerticalContentAlignment', 'enum', 'Layout', 'Vertical alignment of the content inside the control.', VALIGN, 'Top'),
];

// ------------------------------------------------------------------ events

const EV = (name: string, args: string, desc: string): EventDef => ({ name, args, desc });
const RE = 'Avalonia.Interactivity.RoutedEventArgs';

export const COMMON_EVENTS: EventDef[] = [
  EV('Loaded', RE, 'Occurs when the control is loaded into the visual tree.'),
  EV('Unloaded', RE, 'Occurs when the control is removed from the visual tree.'),
  EV('SizeChanged', 'Avalonia.Controls.SizeChangedEventArgs', 'Occurs when the control size changes.'),
  EV('PointerPressed', 'Avalonia.Input.PointerPressedEventArgs', 'Occurs when a pointer button is pressed over the control.'),
  EV('PointerReleased', 'Avalonia.Input.PointerReleasedEventArgs', 'Occurs when a pointer button is released over the control.'),
  EV('PointerMoved', 'Avalonia.Input.PointerEventArgs', 'Occurs when the pointer moves over the control.'),
  EV('PointerEntered', 'Avalonia.Input.PointerEventArgs', 'Occurs when the pointer enters the control.'),
  EV('PointerExited', 'Avalonia.Input.PointerEventArgs', 'Occurs when the pointer leaves the control.'),
  EV('PointerWheelChanged', 'Avalonia.Input.PointerWheelEventArgs', 'Occurs when the pointer wheel changes.'),
  EV('Tapped', 'Avalonia.Input.TappedEventArgs', 'Occurs when the control is tapped or clicked.'),
  EV('DoubleTapped', 'Avalonia.Input.TappedEventArgs', 'Occurs when the control is double tapped or double clicked.'),
  EV('KeyDown', 'Avalonia.Input.KeyEventArgs', 'Occurs when a key is pressed while the control has focus.'),
  EV('KeyUp', 'Avalonia.Input.KeyEventArgs', 'Occurs when a key is released while the control has focus.'),
  EV('GotFocus', 'Avalonia.Input.FocusChangedEventArgs', 'Occurs when the control receives focus.'),
  EV('LostFocus', RE, 'Occurs when the control loses focus.'),
  EV('GettingFocus', 'Avalonia.Input.FocusChangingEventArgs', 'Occurs just before the control receives focus; the change can be cancelled.'),
  EV('LosingFocus', 'Avalonia.Input.FocusChangingEventArgs', 'Occurs just before the control loses focus; the change can be cancelled.'),
  EV('TextInput', 'Avalonia.Input.TextInputEventArgs', 'Occurs when text is entered while the control has focus.'),
  EV('RightTapped', 'Avalonia.Input.TappedEventArgs', 'Occurs when the control is right clicked or right tapped.'),
  EV('Holding', 'Avalonia.Input.HoldingRoutedEventArgs', 'Occurs when the control is pressed and held (touch or pen).'),
  EV('ContextRequested', 'Avalonia.Input.ContextRequestedEventArgs', 'Occurs when a context menu is requested for the control.'),
  EV('ContextCanceled', RE, 'Occurs when a requested context menu is cancelled.'),
  EV('PointerCaptureLost', 'Avalonia.Input.PointerCaptureLostEventArgs', 'Occurs when the control loses pointer capture.'),
];

const SEL = 'Avalonia.Controls.SelectionChangedEventArgs';

/** Events of the pages that show one of their child pages at a time (TabbedPage, CarouselPage). */
const PAGE_SELECT_EVENTS: EventDef[] = [
  EV('SelectionChanged', 'Avalonia.Controls.PageSelectionChangedEventArgs', 'Occurs when another child page is selected.'),
  EV('CurrentPageChanged', 'System.EventArgs', 'Occurs when the page shown changes.'),
];

// ------------------------------------------------------------------ controls

function def(d: Partial<ControlDef> & Pick<ControlDef, 'tag' | 'section' | 'desc' | 'snippet'>): ControlDef {
  return { container: 'none', props: [], events: [], ...d };
}

const IS_CHECKED = P('IsChecked', 'tristate', 'Behavior', 'Checked state: True, False, or empty (indeterminate).', undefined, 'False');
const CHECK_EVENTS = [EV('IsCheckedChanged', RE, 'Occurs when the checked state changes.'), EV('Click', RE, 'Occurs when the control is clicked.')];
const RANGE_PROPS = [
  P('Minimum', 'number', 'Behavior', 'Minimum value.', undefined, '0'),
  P('Maximum', 'number', 'Behavior', 'Maximum value.', undefined, '100'),
  P('Value', 'number', 'Behavior', 'Current value.', undefined, '0'),
];
const TEXT_PROPS = [
  P('TextWrapping', 'enum', 'Text', 'How text wraps.', ['NoWrap', 'Wrap', 'WrapWithOverflow'], 'NoWrap'),
  P('TextAlignment', 'enum', 'Text', 'Horizontal alignment of the text.', ['Left', 'Center', 'Right', 'Justify'], 'Left'),
  P('TextTrimming', 'enum', 'Text', 'How overflowing text is trimmed.', ['None', 'CharacterEllipsis', 'WordEllipsis'], 'None'),
];

/**
 * What a page sets for the bar a NavigationPage draws above it (Avalonia 12): its title, and the back button the
 * bar adds once the user has navigated to the page. Attached properties of NavigationPage, set on the page.
 */
const PAGE_NAV_PROPS: PropDef[] = [
  P('Header', 'string', 'Navigation bar', 'Title shown in the navigation bar.'),
  P('NavigationPage.HasNavigationBar', 'bool', 'Navigation bar', 'Show the navigation bar above this page.', undefined, 'True'),
  P('NavigationPage.HasBackButton', 'bool', 'Navigation bar', 'Show the back arrow the bar adds after navigating to this page.', undefined, 'True'),
  P('NavigationPage.IsBackButtonEnabled', 'bool', 'Navigation bar', 'Let the back button be pressed. False shows it dimmed.', undefined, 'True'),
  P('NavigationPage.BackButtonContent', 'string', 'Navigation bar', 'What the back button shows in place of the arrow, such as "Back" or "Cancel".'),
  P('NavigationPage.BarHeightOverride', 'number', 'Navigation bar', 'Height of the bar on this page only. Empty uses the NavigationPage BarHeight (48).'),
  P('NavigationPage.BarLayoutBehavior', 'enum', 'Navigation bar', 'Inset puts the page below the bar; Overlay lets the page run behind it.', ['Inset', 'Overlay'], 'Inset'),
];
export const CONTROLS: ControlDef[] = [
  // ---- Common
  def({
    tag: 'Button', section: 'Common Controls', desc: 'A push button that raises a Click event.', container: 'single', contentProp: 'Content', defaultEvent: 'Click', hAlign: 'Left',
    snippet: '<Button Content="Button" />',
    props: [P('Content', 'text', 'Appearance', 'Text or content displayed in the button.'), P('Command', 'string', 'Behavior', 'Command invoked on click, e.g. {Binding SaveCommand}.'), P('IsDefault', 'bool', 'Behavior', 'Activated by Enter in a window.', undefined, 'False'), P('IsCancel', 'bool', 'Behavior', 'Activated by Escape in a window.', undefined, 'False'), P('HotKey', 'string', 'Behavior', 'Keyboard shortcut, e.g. Ctrl+S.'), ...CONTENT, ...TEMPLATED],
    events: [EV('Click', RE, 'Occurs when the button is clicked.')],
  }),
  def({
    tag: 'TextBlock', section: 'Common Controls', desc: 'Read-only text.', contentProp: 'Text',
    snippet: '<TextBlock Text="TextBlock" />',
    props: [P('Text', 'text', 'Appearance', 'The text to display.'), P('Foreground', 'color', 'Brush', 'Text brush.'), P('Background', 'color', 'Brush', 'Background brush.'), P('Padding', 'thickness', 'Layout', 'Inner spacing.', undefined, '0'), P('FontFamily', 'font', 'Text', 'Font family name.'), P('FontSize', 'number', 'Text', 'Font size.', undefined, '12'), P('FontWeight', 'enum', 'Text', 'Font weight.', WEIGHTS, 'Normal'), P('FontStyle', 'enum', 'Text', 'Font style.', ['Normal', 'Italic', 'Oblique'], 'Normal'), P('TextDecorations', 'enum', 'Text', 'Underline, strikethrough, etc.', ['Underline', 'Strikethrough', 'Overline', 'None']), ...TEXT_PROPS, P('MaxLines', 'number', 'Text', 'Maximum number of lines.', undefined, '0'), P('LineHeight', 'number', 'Text', 'Line height.')],
  }),
  def({
    tag: 'TextBox', section: 'Common Controls', desc: 'Editable text input.', defaultEvent: 'TextChanged', contentProp: 'Text',
    snippet: '<TextBox Text="" PlaceholderText="Enter text" />',
    props: [P('Text', 'text', 'Appearance', 'The text in the box.'), P('PlaceholderText', 'string', 'Appearance', 'Hint text shown when the box is empty.'), P('PlaceholderForeground', 'color', 'Brush', 'Colour of the placeholder text.'), P('PasswordChar', 'string', 'Behavior', 'Character used to mask input.'), P('AcceptsReturn', 'bool', 'Behavior', 'Allow multi-line input.', undefined, 'False'), P('AcceptsTab', 'bool', 'Behavior', 'Allow Tab characters.', undefined, 'False'), P('IsReadOnly', 'bool', 'Behavior', 'Prevent editing.', undefined, 'False'), P('MaxLength', 'number', 'Behavior', 'Maximum number of characters.', undefined, '0'), P('TextWrapping', 'enum', 'Text', 'How text wraps.', ['NoWrap', 'Wrap', 'WrapWithOverflow'], 'NoWrap'), P('TextAlignment', 'enum', 'Text', 'Text alignment.', ['Left', 'Center', 'Right', 'Justify'], 'Left'), P('CaretIndex', 'number', 'Behavior', 'Caret position.'), P('UseFloatingPlaceholder', 'bool', 'Appearance', 'Float the placeholder above the text.', undefined, 'False'), ...CONTENT, ...TEMPLATED],
    events: [EV('TextChanged', 'Avalonia.Controls.TextChangedEventArgs', 'Occurs after the text changed.'), EV('TextChanging', 'Avalonia.Controls.TextChangingEventArgs', 'Occurs before the text changes.')],
  }),
  def({
    tag: 'CheckBox', section: 'Common Controls', desc: 'A box that can be checked or unchecked.', container: 'single', contentProp: 'Content', defaultEvent: 'IsCheckedChanged', hAlign: 'Left',
    snippet: '<CheckBox Content="CheckBox" />',
    props: [P('Content', 'text', 'Appearance', 'Label of the check box.'), IS_CHECKED, P('IsThreeState', 'bool', 'Behavior', 'Allow an indeterminate state.', undefined, 'False'), ...CONTENT, ...TEMPLATED],
    events: CHECK_EVENTS,
  }),
  def({
    tag: 'RadioButton', section: 'Common Controls', desc: 'A button in a mutually exclusive group.', container: 'single', contentProp: 'Content', defaultEvent: 'IsCheckedChanged', hAlign: 'Left',
    snippet: '<RadioButton Content="RadioButton" GroupName="Group1" />',
    props: [P('Content', 'text', 'Appearance', 'Label of the radio button.'), IS_CHECKED, P('GroupName', 'string', 'Behavior', 'Radio buttons with the same group name are mutually exclusive.'), ...CONTENT, ...TEMPLATED],
    events: CHECK_EVENTS,
  }),
  def({
    tag: 'ToggleButton', section: 'Common Controls', desc: 'A button that stays pressed.', container: 'single', contentProp: 'Content', defaultEvent: 'IsCheckedChanged', hAlign: 'Left',
    snippet: '<ToggleButton Content="ToggleButton" />',
    props: [P('Content', 'text', 'Appearance', 'Content of the button.'), IS_CHECKED, P('IsThreeState', 'bool', 'Behavior', 'Allow an indeterminate state.', undefined, 'False'), ...CONTENT, ...TEMPLATED],
    events: CHECK_EVENTS,
  }),
  def({
    tag: 'ToggleSwitch', section: 'Common Controls', desc: 'An on/off switch.', defaultEvent: 'IsCheckedChanged', hAlign: 'Left', contentProp: 'Content',
    snippet: '<ToggleSwitch OnContent="On" OffContent="Off" />',
    props: [P('OnContent', 'string', 'Appearance', 'Text shown when on.'), P('OffContent', 'string', 'Appearance', 'Text shown when off.'), IS_CHECKED, ...TEMPLATED],
    events: CHECK_EVENTS,
  }),
  def({
    tag: 'ComboBox', section: 'Common Controls', desc: 'A drop-down list.', container: 'items', defaultEvent: 'SelectionChanged', hAlign: 'Left',
    snippet: '<ComboBox SelectedIndex="0">\n    <ComboBoxItem Content="Item 1" />\n    <ComboBoxItem Content="Item 2" />\n</ComboBox>',
    props: [P('SelectedIndex', 'number', 'Behavior', 'Index of the selected item.', undefined, '-1'), P('PlaceholderText', 'string', 'Appearance', 'Text shown when nothing is selected.'), P('PlaceholderForeground', 'color', 'Brush', 'Colour of the placeholder text.'), P('ItemsSource', 'string', 'Data', 'Bound items collection, e.g. {Binding Items}.'), P('MaxDropDownHeight', 'number', 'Layout', 'Maximum height of the drop-down.'), P('IsDropDownOpen', 'bool', 'Behavior', 'Whether the drop-down is open.', undefined, 'False'), ...CONTENT, ...TEMPLATED],
    events: [EV('SelectionChanged', SEL, 'Occurs when the selection changes.'), EV('DropDownOpened', 'System.EventArgs', 'Occurs when the drop-down opens.'), EV('DropDownClosed', 'System.EventArgs', 'Occurs when the drop-down closes.')],
  }),
  def({ tag: 'ComboBoxItem', section: '', desc: 'An item of a ComboBox.', container: 'single', contentProp: 'Content', snippet: '<ComboBoxItem Content="Item" />', props: [P('Content', 'text', 'Appearance', 'Item content.'), P('IsSelected', 'bool', 'Behavior', 'Whether the item is selected.', undefined, 'False'), ...CONTENT, ...TEMPLATED] }),
  def({
    tag: 'Label', section: 'Common Controls', desc: 'A text label that can target another control.', container: 'single', contentProp: 'Content',
    snippet: '<Label Content="Label" />',
    props: [P('Content', 'text', 'Appearance', 'Label text.'), P('Target', 'string', 'Behavior', 'Control that receives focus, e.g. {Binding #name}.'), ...CONTENT, ...TEMPLATED],
  }),
  def({
    tag: 'Image', section: 'Common Controls', desc: 'Displays an image.',
    snippet: '<Image Width="100" Height="100" Stretch="Uniform" />',
    props: [P('Source', 'image', 'Appearance', 'Image source, e.g. /Assets/logo.png or avares://Assembly/Assets/logo.png.'), P('Stretch', 'enum', 'Appearance', 'How the image fills its space.', ['None', 'Fill', 'Uniform', 'UniformToFill'], 'Uniform'), P('StretchDirection', 'enum', 'Appearance', 'When scaling applies.', ['UpOnly', 'DownOnly', 'Both'], 'Both')],
  }),
  def({
    tag: 'PathIcon', section: 'Common Controls', desc: 'An icon drawn from geometry path data.',
    snippet: '<PathIcon Width="16" Height="16" Data="M3,6H21V8H3V6M3,11H21V13H3V11M3,16H21V18H3V16Z" />',
    props: [
      P('Data', 'string', 'Appearance', 'Geometry data for the icon. Use the icon picker to browse icons.'),
      P('Foreground', 'color', 'Brush', 'Icon colour.'),
      P('Width', 'number', 'Layout', 'Icon width.', undefined, 'NaN'),
      P('Height', 'number', 'Layout', 'Icon height.', undefined, 'NaN'),
    ],
  }),
  def({
    tag: 'Slider', section: 'Common Controls', desc: 'Pick a value in a range.', defaultEvent: 'ValueChanged',
    snippet: '<Slider Minimum="0" Maximum="100" Value="50" Width="150" />',
    props: [...RANGE_PROPS, P('TickFrequency', 'number', 'Behavior', 'Distance between ticks.', undefined, '0'), P('TickPlacement', 'enum', 'Appearance', 'Where ticks are drawn.', ['None', 'TopLeft', 'BottomRight', 'Outside']), P('IsSnapToTickEnabled', 'bool', 'Behavior', 'Snap to tick marks.', undefined, 'False'), P('Orientation', 'enum', 'Layout', 'Slider orientation.', ORIENT, 'Horizontal'), P('IsDirectionReversed', 'bool', 'Behavior', 'Reverse the direction.', undefined, 'False')],
    events: [EV('ValueChanged', 'Avalonia.Controls.Primitives.RangeBaseValueChangedEventArgs', 'Occurs when the value changes.')],
  }),
  def({
    tag: 'ProgressBar', section: 'Common Controls', desc: 'Shows progress of an operation.',
    snippet: '<ProgressBar Minimum="0" Maximum="100" Value="50" Width="150" />',
    props: [...RANGE_PROPS, P('IsIndeterminate', 'bool', 'Behavior', 'Show an indeterminate animation.', undefined, 'False'), P('ShowProgressText', 'bool', 'Appearance', 'Show the percentage text.', undefined, 'False'), P('Orientation', 'enum', 'Layout', 'Bar orientation.', ORIENT, 'Horizontal'), ...TEMPLATED],
  }),
  def({
    tag: 'NumericUpDown', section: 'Common Controls', desc: 'A numeric spinner.', defaultEvent: 'ValueChanged',
    snippet: '<NumericUpDown Minimum="0" Maximum="100" Value="0" Width="120" />',
    props: [...RANGE_PROPS, P('Increment', 'number', 'Behavior', 'Step size.', undefined, '1'), P('PlaceholderText', 'string', 'Appearance', 'Hint text shown when empty.'), P('PlaceholderForeground', 'color', 'Brush', 'Colour of the placeholder text.'), P('FormatString', 'string', 'Appearance', 'Number format, e.g. N2.'), P('ShowButtonSpinner', 'bool', 'Appearance', 'Show the spinner buttons.', undefined, 'True'), P('AllowSpin', 'bool', 'Behavior', 'Allow changing with buttons/wheel.', undefined, 'True'), ...TEMPLATED],
    events: [EV('ValueChanged', 'Avalonia.Controls.NumericUpDownValueChangedEventArgs', 'Occurs when the value changes.')],
  }),
  def({
    tag: 'Separator', section: 'Common Controls', desc: 'A separator line.',
    snippet: '<Separator />', props: [P('Background', 'color', 'Brush', 'Line brush.')],
  }),
  // ---- Buttons
  def({
    tag: 'RepeatButton', section: 'Common Controls', desc: 'A button that repeats while pressed.', container: 'single', contentProp: 'Content', defaultEvent: 'Click', hAlign: 'Left',
    snippet: '<RepeatButton Content="Repeat" />',
    props: [P('Content', 'text', 'Appearance', 'Button content.'), P('Interval', 'number', 'Behavior', 'Repeat interval in milliseconds.'), P('Delay', 'number', 'Behavior', 'Delay before repeating.'), ...CONTENT, ...TEMPLATED],
    events: [EV('Click', RE, 'Occurs on each repeat.')],
  }),
  def({
    tag: 'SplitButton', section: 'Common Controls', desc: 'A button with a drop-down flyout.', container: 'single', contentProp: 'Content', defaultEvent: 'Click', hAlign: 'Left',
    snippet: '<SplitButton Content="Split" />',
    props: [P('Content', 'text', 'Appearance', 'Button content.'), ...CONTENT, ...TEMPLATED],
    events: [EV('Click', RE, 'Occurs when the primary button is clicked.')],
  }),
  // ---- Containers
  def({
    tag: 'Grid', section: 'Containers', desc: 'Lays out children in rows and columns.', container: 'grid',
    snippet: '<Grid RowDefinitions="*,*" ColumnDefinitions="*,*">\n</Grid>',
    props: [P('RowDefinitions', 'string', 'Layout', 'Comma separated row heights: Auto, *, 2*, or a number. Example: "Auto,*,50".'), P('ColumnDefinitions', 'string', 'Layout', 'Comma separated column widths: Auto, *, 2*, or a number.'), P('ShowGridLines', 'bool', 'Appearance', 'Draw grid lines for debugging.', undefined, 'False'), P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  def({
    tag: 'StackPanel', section: 'Containers', desc: 'Stacks children horizontally or vertically.', container: 'stack',
    snippet: '<StackPanel Spacing="8">\n</StackPanel>',
    props: [P('Orientation', 'enum', 'Layout', 'Stacking direction.', ORIENT, 'Vertical'), P('Spacing', 'number', 'Layout', 'Space between children.', undefined, '0'), P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  def({
    tag: 'WrapPanel', section: 'Containers', desc: 'Flows children and wraps to the next line.', container: 'wrap',
    snippet: '<WrapPanel>\n</WrapPanel>',
    props: [P('Orientation', 'enum', 'Layout', 'Flow direction.', ORIENT, 'Horizontal'), P('ItemWidth', 'number', 'Layout', 'Fixed width of every item.'), P('ItemHeight', 'number', 'Layout', 'Fixed height of every item.'), P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  def({
    tag: 'DockPanel', section: 'Containers', desc: 'Docks children to the edges.', container: 'dock',
    snippet: '<DockPanel LastChildFill="True">\n</DockPanel>',
    props: [P('LastChildFill', 'bool', 'Layout', 'The last child fills the remaining space.', undefined, 'True'), P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  def({
    tag: 'Canvas', section: 'Containers', desc: 'Positions children by absolute coordinates.', container: 'canvas',
    snippet: '<Canvas Width="300" Height="200">\n</Canvas>',
    props: [P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  def({
    tag: 'UniformGrid', section: 'Containers', desc: 'Equal-sized cells in a grid.', container: 'uniform',
    snippet: '<UniformGrid Rows="2" Columns="2">\n</UniformGrid>',
    props: [P('Rows', 'number', 'Layout', 'Number of rows (0 = automatic).', undefined, '0'), P('Columns', 'number', 'Layout', 'Number of columns (0 = automatic).', undefined, '0'), P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  def({
    tag: 'RelativePanel', section: 'Containers', desc: 'Lays out children relative to each other.', container: 'relative',
    snippet: '<RelativePanel>\n</RelativePanel>', props: [P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  def({
    tag: 'Border', section: 'Containers', desc: 'Draws a border and background around one child.', container: 'single',
    snippet: '<Border BorderBrush="Gray" BorderThickness="1" CornerRadius="4" Padding="8">\n</Border>',
    props: [P('Background', 'color', 'Brush', 'Background brush.'), P('BorderBrush', 'color', 'Brush', 'Border brush.'), P('BorderThickness', 'thickness', 'Appearance', 'Border thickness.', undefined, '0'), P('CornerRadius', 'corner', 'Appearance', 'Corner radius.', undefined, '0'), P('Padding', 'thickness', 'Layout', 'Inner spacing.', undefined, '0'), P('BoxShadow', 'string', 'Appearance', 'Shadow, e.g. "0 2 8 0 #40000000".')],
  }),
  def({
    tag: 'ContentControl', section: 'Containers', desc: 'Shows one thing: a view, a control or text. Bind Content to swap what it shows.', container: 'single', contentProp: 'Content',
    snippet: '<ContentControl>\n</ContentControl>',
    props: [P('Content', 'text', 'Common', 'What it shows: text, or a binding such as {Binding SelectedPage}. A child dropped inside is used instead.'), ...CONTENT, ...TEMPLATED],
  }),
  def({
    tag: 'ScrollViewer', section: 'Containers', desc: 'Scrolls its content.', container: 'single',
    snippet: '<ScrollViewer HorizontalScrollBarVisibility="Auto" VerticalScrollBarVisibility="Auto">\n</ScrollViewer>',
    props: [P('HorizontalScrollBarVisibility', 'enum', 'Behavior', 'Horizontal scroll bar visibility.', ['Disabled', 'Auto', 'Hidden', 'Visible'], 'Disabled'), P('VerticalScrollBarVisibility', 'enum', 'Behavior', 'Vertical scroll bar visibility.', ['Disabled', 'Auto', 'Hidden', 'Visible'], 'Auto'), P('AllowAutoHide', 'bool', 'Behavior', 'Hide scroll bars automatically.', undefined, 'True')],
  }),
  def({
    tag: 'Viewbox', section: 'Containers', desc: 'Scales its child to fit.', container: 'single',
    snippet: '<Viewbox Stretch="Uniform">\n</Viewbox>',
    props: [P('Stretch', 'enum', 'Appearance', 'How the content is scaled.', ['None', 'Fill', 'Uniform', 'UniformToFill'], 'Uniform'), P('StretchDirection', 'enum', 'Appearance', 'When scaling applies.', ['UpOnly', 'DownOnly', 'Both'], 'Both')],
  }),
  def({
    tag: 'Expander', section: 'Containers', desc: 'A collapsible section with a header.', container: 'single', contentProp: 'Header',
    snippet: '<Expander Header="Expander" IsExpanded="True">\n</Expander>',
    props: [P('Header', 'text', 'Appearance', 'Header text.'), P('IsExpanded', 'bool', 'Behavior', 'Whether the content is shown.', undefined, 'False'), P('ExpandDirection', 'enum', 'Layout', 'Direction the content expands.', ['Down', 'Up', 'Left', 'Right'], 'Down'), ...CONTENT, ...TEMPLATED],
  }),
  def({
    tag: 'TabControl', section: 'Containers', desc: 'Tabbed pages.', container: 'tab', defaultEvent: 'SelectionChanged',
    snippet: '<TabControl>\n    <TabItem Header="Tab 1">\n    </TabItem>\n    <TabItem Header="Tab 2">\n    </TabItem>\n</TabControl>',
    props: [P('SelectedIndex', 'number', 'Behavior', 'Index of the selected tab.', undefined, '0'), P('TabStripPlacement', 'enum', 'Layout', 'Side where the tab strip is shown.', ['Top', 'Bottom', 'Left', 'Right'], 'Top'), ...TEMPLATED],
    events: [EV('SelectionChanged', SEL, 'Occurs when the selected tab changes.')],
  }),
  def({
    tag: 'TabItem', section: '', desc: 'A page of a TabControl.', container: 'single', contentProp: 'Header',
    snippet: '<TabItem Header="Tab">\n</TabItem>',
    props: [P('Header', 'text', 'Appearance', 'Tab header text.'), P('IsSelected', 'bool', 'Behavior', 'Whether the tab is selected.', undefined, 'False'), ...TEMPLATED],
  }),
  def({
    tag: 'SplitView', section: 'Containers', desc: 'A pane next to the main content.', container: 'split',
    snippet: '<SplitView IsPaneOpen="True" DisplayMode="Inline" OpenPaneLength="200">\n    <SplitView.Pane>\n    </SplitView.Pane>\n</SplitView>',
    props: [P('IsPaneOpen', 'bool', 'Behavior', 'Whether the pane is open.', undefined, 'False'), P('DisplayMode', 'enum', 'Behavior', 'How the pane is displayed.', ['Overlay', 'Inline', 'CompactOverlay', 'CompactInline'], 'Overlay'), P('OpenPaneLength', 'number', 'Layout', 'Width of the open pane.', undefined, '320'), P('CompactPaneLength', 'number', 'Layout', 'Width of the compact pane.', undefined, '48'), P('PanePlacement', 'enum', 'Layout', 'Side of the pane.', ['Left', 'Right'], 'Left'), P('PaneBackground', 'color', 'Brush', 'Pane background brush.')],
  }),
  def({
    tag: 'GridSplitter', section: 'Containers', desc: 'Lets users resize Grid rows or columns.',
    snippet: '<GridSplitter Grid.Column="1" Width="5" />',
    props: [P('ResizeDirection', 'enum', 'Behavior', 'Which dimension is resized.', ['Auto', 'Columns', 'Rows'], 'Auto'), P('ResizeBehavior', 'enum', 'Behavior', 'Which neighbours are resized.', ['BasedOnAlignment', 'CurrentAndNext', 'PreviousAndCurrent', 'PreviousAndNext'], 'BasedOnAlignment'), P('Background', 'color', 'Brush', 'Background brush.')],
  }),
  // ---- Lists
  def({
    tag: 'ListBox', section: 'Lists', desc: 'A selectable list of items.', container: 'items', defaultEvent: 'SelectionChanged',
    snippet: '<ListBox SelectedIndex="0">\n    <ListBoxItem Content="Item 1" />\n    <ListBoxItem Content="Item 2" />\n    <ListBoxItem Content="Item 3" />\n</ListBox>',
    props: [P('SelectedIndex', 'number', 'Behavior', 'Index of the selected item.', undefined, '-1'), P('SelectionMode', 'enum', 'Behavior', 'How many items can be selected.', ['Single', 'Multiple', 'Toggle', 'AlwaysSelected'], 'Single'), P('ItemsSource', 'string', 'Data', 'Bound items collection.'), ...TEMPLATED],
    events: [EV('SelectionChanged', SEL, 'Occurs when the selection changes.')],
  }),
  def({ tag: 'ListBoxItem', section: 'Lists', desc: 'One fixed item of a ListBox. Drop it in a ListBox, then put text or controls inside it.', container: 'single', contentProp: 'Content', snippet: '<ListBoxItem Content="Item" />', props: [P('Content', 'text', 'Appearance', 'Item content.'), P('IsSelected', 'bool', 'Behavior', 'Whether the item is selected.', undefined, 'False'), ...CONTENT, ...TEMPLATED] }),
  def({
    tag: 'TreeView', section: 'Lists', desc: 'A hierarchical tree.', container: 'items', defaultEvent: 'SelectionChanged',
    snippet: '<TreeView>\n    <TreeViewItem Header="Node 1">\n        <TreeViewItem Header="Child" />\n    </TreeViewItem>\n    <TreeViewItem Header="Node 2" />\n</TreeView>',
    props: [P('SelectionMode', 'enum', 'Behavior', 'How many items can be selected.', ['Single', 'Multiple', 'Toggle', 'AlwaysSelected'], 'Single'), P('ItemsSource', 'string', 'Data', 'Bound items collection.'), ...TEMPLATED],
    events: [EV('SelectionChanged', SEL, 'Occurs when the selection changes.')],
  }),
  def({ tag: 'TreeViewItem', section: '', desc: 'A node of a TreeView.', container: 'items', contentProp: 'Header', snippet: '<TreeViewItem Header="Node" />', props: [P('Header', 'text', 'Appearance', 'Node text.'), P('IsExpanded', 'bool', 'Behavior', 'Whether the node is expanded.', undefined, 'False'), P('IsSelected', 'bool', 'Behavior', 'Whether the node is selected.', undefined, 'False'), ...TEMPLATED] }),
  def({ tag: 'DataTemplate', section: '', desc: 'Describes how one item of a list is shown.', container: 'single', snippet: '<DataTemplate>\n</DataTemplate>', props: [] }),
  def({
    tag: 'ItemsControl', section: 'Lists', desc: 'Displays a collection of items.', container: 'items',
    snippet: '<ItemsControl>\n</ItemsControl>', props: [P('ItemsSource', 'string', 'Data', 'Bound items collection.'), ...TEMPLATED],
  }),
  def({
    tag: 'DataGrid', section: 'Lists', desc: 'A table of data. Requires the Avalonia.Controls.DataGrid package.', container: 'none',
    note: 'DataGrid needs the Avalonia.Controls.DataGrid NuGet package and a StyleInclude for its theme in App.axaml.',
    snippet: '<DataGrid AutoGenerateColumns="True" IsReadOnly="True" Width="300" Height="150" />',
    props: [P('ItemsSource', 'string', 'Data', 'Bound items collection.'), P('AutoGenerateColumns', 'bool', 'Behavior', 'Create columns automatically.', undefined, 'False'), P('IsReadOnly', 'bool', 'Behavior', 'Prevent editing.', undefined, 'False'), P('CanUserSortColumns', 'bool', 'Behavior', 'Allow sorting by header.', undefined, 'True'), P('CanUserResizeColumns', 'bool', 'Behavior', 'Allow resizing columns.', undefined, 'False'), P('GridLinesVisibility', 'enum', 'Appearance', 'Which grid lines are shown.', ['None', 'Horizontal', 'Vertical', 'All'], 'None'), ...TEMPLATED],
  }),
  // ---- Menus
  def({
    tag: 'Menu', section: 'Menus', desc: 'A menu bar.', container: 'items',
    snippet: '<Menu>\n    <MenuItem Header="_File">\n        <MenuItem Header="_Open" />\n        <MenuItem Header="E_xit" />\n    </MenuItem>\n</Menu>',
    props: [...TEMPLATED],
  }),
  def({
    tag: 'MenuItem', section: 'Menus', desc: 'An item of a menu.', container: 'items', contentProp: 'Header', defaultEvent: 'Click',
    snippet: '<MenuItem Header="Item" />',
    props: [P('Header', 'text', 'Appearance', 'Item text. Use _ before the access key letter.'), P('InputGesture', 'string', 'Behavior', 'Shortcut text, e.g. Ctrl+O.'), P('Command', 'string', 'Behavior', 'Command invoked on click.'), P('IsChecked', 'bool', 'Behavior', 'Checked state (with ToggleType).', undefined, 'False'), P('ToggleType', 'enum', 'Behavior', 'Checkable behavior.', ['None', 'CheckBox', 'Radio'], 'None'), ...TEMPLATED],
    events: [EV('Click', RE, 'Occurs when the item is clicked.')],
  }),
  // ---- Date & time
  def({ tag: 'DatePicker', section: 'Date & Time', desc: 'Pick a date.', defaultEvent: 'SelectedDateChanged', snippet: '<DatePicker />', props: [P('SelectedDate', 'string', 'Behavior', 'Selected date.'), P('DayVisible', 'bool', 'Appearance', 'Show the day part.', undefined, 'True'), P('MonthVisible', 'bool', 'Appearance', 'Show the month part.', undefined, 'True'), P('YearVisible', 'bool', 'Appearance', 'Show the year part.', undefined, 'True'), P('Header', 'string', 'Appearance', 'Header text.')], events: [EV('SelectedDateChanged', 'Avalonia.Controls.DatePickerSelectedValueChangedEventArgs', 'Occurs when the date changes.')] }),
  def({ tag: 'TimePicker', section: 'Date & Time', desc: 'Pick a time.', defaultEvent: 'SelectedTimeChanged', snippet: '<TimePicker />', props: [P('SelectedTime', 'string', 'Behavior', 'Selected time.'), P('ClockIdentifier', 'enum', 'Appearance', '12 or 24 hour clock.', ['12HourClock', '24HourClock'], '12HourClock'), P('MinuteIncrement', 'number', 'Behavior', 'Minute step.', undefined, '1'), P('Header', 'string', 'Appearance', 'Header text.')], events: [EV('SelectedTimeChanged', 'Avalonia.Controls.TimePickerSelectedValueChangedEventArgs', 'Occurs when the time changes.')] }),
  def({ tag: 'CalendarDatePicker', section: 'Date & Time', desc: 'A date picker with a calendar drop-down.', defaultEvent: 'SelectedDateChanged', snippet: '<CalendarDatePicker />', props: [P('SelectedDate', 'string', 'Behavior', 'Selected date.'), P('PlaceholderText', 'string', 'Appearance', 'Hint text.'), P('PlaceholderForeground', 'color', 'Brush', 'Colour of the placeholder text.'), P('IsTodayHighlighted', 'bool', 'Appearance', 'Highlight today.', undefined, 'True')], events: [EV('SelectedDateChanged', 'Avalonia.Controls.SelectionChangedEventArgs', 'Occurs when the date changes.')] }),
  def({ tag: 'Calendar', section: 'Date & Time', desc: 'A month calendar.', defaultEvent: 'SelectedDatesChanged', snippet: '<Calendar />', props: [P('SelectionMode', 'enum', 'Behavior', 'Selection mode.', ['SingleDate', 'SingleRange', 'MultipleRange', 'None'], 'SingleDate'), P('DisplayMode', 'enum', 'Appearance', 'Month, year or decade view.', ['Month', 'Year', 'Decade'], 'Month'), P('IsTodayHighlighted', 'bool', 'Appearance', 'Highlight today.', undefined, 'True')], events: [EV('SelectedDatesChanged', 'Avalonia.Controls.SelectionChangedEventArgs', 'Occurs when the selection changes.')] }),
  // ---- Text extras
  def({ tag: 'SelectableTextBlock', section: 'Common Controls', desc: 'Read-only text the user can select.', contentProp: 'Text', snippet: '<SelectableTextBlock Text="Selectable text" />', props: [P('Text', 'text', 'Appearance', 'The text.'), P('Foreground', 'color', 'Brush', 'Text brush.'), P('FontSize', 'number', 'Text', 'Font size.', undefined, '12'), P('FontWeight', 'enum', 'Text', 'Font weight.', WEIGHTS, 'Normal'), ...TEXT_PROPS] }),
  def({ tag: 'AutoCompleteBox', section: 'Common Controls', desc: 'A text box with suggestions.', contentProp: 'Text', snippet: '<AutoCompleteBox PlaceholderText="Search" Width="150" />', props: [P('Text', 'text', 'Appearance', 'The text.'), P('PlaceholderText', 'string', 'Appearance', 'Hint text.'), P('PlaceholderForeground', 'color', 'Brush', 'Colour of the placeholder text.'), P('ItemsSource', 'string', 'Data', 'Suggestion source.'), P('MinimumPrefixLength', 'number', 'Behavior', 'Characters before suggesting.', undefined, '1'), ...TEMPLATED] }),
  def({ tag: 'MaskedTextBox', section: 'Common Controls', desc: 'A text box with an input mask.', contentProp: 'Text', snippet: '<MaskedTextBox Mask="(000) 000-0000" Width="150" />', props: [P('Mask', 'string', 'Behavior', 'Input mask.'), P('Text', 'text', 'Appearance', 'The text.'), P('PromptChar', 'string', 'Appearance', 'Placeholder character.'), P('PlaceholderText', 'string', 'Appearance', 'Hint text shown when the box is empty.'), P('PlaceholderForeground', 'color', 'Brush', 'Colour of the placeholder text.'), ...TEMPLATED] }),
  // ---- Shapes
  def({ tag: 'Rectangle', section: 'Shapes', desc: 'A rectangle shape.', snippet: '<Rectangle Fill="SteelBlue" Width="100" Height="60" />', props: [P('Fill', 'color', 'Brush', 'Fill brush.'), P('Stroke', 'color', 'Brush', 'Outline brush.'), P('StrokeThickness', 'number', 'Appearance', 'Outline thickness.', undefined, '0'), P('RadiusX', 'number', 'Appearance', 'Horizontal corner radius.', undefined, '0'), P('RadiusY', 'number', 'Appearance', 'Vertical corner radius.', undefined, '0')] }),
  def({ tag: 'Ellipse', section: 'Shapes', desc: 'An ellipse shape.', snippet: '<Ellipse Fill="Tomato" Width="80" Height="80" />', props: [P('Fill', 'color', 'Brush', 'Fill brush.'), P('Stroke', 'color', 'Brush', 'Outline brush.'), P('StrokeThickness', 'number', 'Appearance', 'Outline thickness.', undefined, '0')] }),
  def({ tag: 'Line', section: 'Shapes', desc: 'A line segment.', snippet: '<Line StartPoint="0,0" EndPoint="100,0" Stroke="Gray" StrokeThickness="2" />', props: [P('StartPoint', 'string', 'Appearance', 'Start point "x,y".'), P('EndPoint', 'string', 'Appearance', 'End point "x,y".'), P('Stroke', 'color', 'Brush', 'Line brush.'), P('StrokeThickness', 'number', 'Appearance', 'Line thickness.', undefined, '0')] }),
  // ---- Top level
  def({
    tag: 'Window', section: '', desc: 'A top level window.', container: 'single', defaultEvent: 'Opened',
    snippet: '<Window />',
    props: [P('Title', 'string', 'Appearance', 'Window title.'), P('Width', 'number', 'Layout', 'Window width.', undefined, 'NaN'), P('Height', 'number', 'Layout', 'Window height.', undefined, 'NaN'), P('MinWidth', 'number', 'Layout', 'Minimum width.', undefined, '0'), P('MinHeight', 'number', 'Layout', 'Minimum height.', undefined, '0'), P('WindowStartupLocation', 'enum', 'Window Style', 'Initial position.', ['Manual', 'CenterScreen', 'CenterOwner'], 'Manual'), P('CanResize', 'bool', 'Window Style', 'Allow resizing.', undefined, 'True'), P('SizeToContent', 'enum', 'Window Style', 'Size the window to its content.', ['Manual', 'Width', 'Height', 'WidthAndHeight'], 'Manual'), P('WindowState', 'enum', 'Window Style', 'Initial state.', ['Normal', 'Minimized', 'Maximized', 'FullScreen'], 'Normal'), P('Topmost', 'bool', 'Window Style', 'Keep above other windows.', undefined, 'False'), P('ShowInTaskbar', 'bool', 'Window Style', 'Show in the taskbar.', undefined, 'True'), P('Icon', 'image', 'Window Style', 'Window icon.'), P('ExtendClientAreaToDecorationsHint', 'bool', 'Window Style', 'Draw content into the title bar area.', undefined, 'False'), P('Background', 'color', 'Brush', 'Background brush.'), P('Padding', 'thickness', 'Layout', 'Inner spacing.', undefined, '0'), P('FontFamily', 'font', 'Text', 'Font family.'), P('FontSize', 'number', 'Text', 'Font size.', undefined, '14'), P('Name', 'string', 'Design', 'Name of the window.')],
    events: [EV('Opened', 'System.EventArgs', 'Occurs when the window is opened.'), EV('Closing', 'Avalonia.Controls.WindowClosingEventArgs', 'Occurs before the window closes.'), EV('Closed', 'System.EventArgs', 'Occurs after the window closed.'), EV('PositionChanged', 'Avalonia.Controls.PixelPointEventArgs', 'Occurs when the window moves.')],
  }),
  def({
    tag: 'ContentPage', section: '', desc: 'A page that shows one piece of content (Avalonia 12, hosted by NavigationPage).', container: 'single',
    snippet: '<ContentPage />',
    props: [P('Width', 'number', 'Layout', 'Page width.', undefined, 'NaN'), P('Height', 'number', 'Layout', 'Page height.', undefined, 'NaN'), P('Background', 'color', 'Brush', 'Background brush.'), P('Padding', 'thickness', 'Layout', 'Inner spacing.', undefined, '0'), P('Name', 'string', 'Design', 'Name of the page.'), ...PAGE_NAV_PROPS],
  }),
  def({
    tag: 'NavigationPage', section: 'Pages', desc: 'Stack navigation host (Avalonia 12). Put the root page inside; push and pop pages from code with Navigation.PushAsync and PopAsync.', container: 'single', contentProp: 'Content',
    snippet: '<NavigationPage>\n</NavigationPage>',
    props: [
      P('Name', 'string', 'Design', 'Name of the navigation host, used in code (x:Name).'),
      P('IsBackButtonVisible', 'bool', 'Navigation bar', 'Show the back button on pages pushed after the first. Each page can still hide its own with NavigationPage.HasBackButton.', undefined, 'True'),
      P('BarHeight', 'number', 'Navigation bar', 'Height of the navigation bar for every page.', undefined, '48'),
      P('HasShadow', 'bool', 'Navigation bar', 'Draw a shadow under the navigation bar.', undefined, 'False'),
      P('IsGestureEnabled', 'bool', 'Navigation bar', 'Let the user swipe from the edge to go back.', undefined, 'True'),
    ],
  }),
  def({
    tag: 'TabbedPage', section: 'Pages', desc: 'Shows its child pages as tabs (Avalonia 12). Each page\'s Header is its tab title.', container: 'tab', defaultEvent: 'SelectionChanged',
    snippet: '<TabbedPage>\n    <ContentPage Header="Tab 1">\n    </ContentPage>\n    <ContentPage Header="Tab 2">\n    </ContentPage>\n</TabbedPage>',
    props: [
      P('Name', 'string', 'Design', 'Name of the page, used in code (x:Name).'),
      P('SelectedIndex', 'number', 'Behavior', 'Index of the tab that is shown.', undefined, '0'),
      P('TabPlacement', 'enum', 'Appearance', 'Where the tab bar goes. Auto puts it at the bottom on iOS and Android and at the top everywhere else.', ['Auto', 'Top', 'Bottom', 'Left', 'Right'], 'Auto'),
      P('IsGestureEnabled', 'bool', 'Behavior', 'Let the user swipe between tabs.', undefined, 'False'),
      P('IsKeyboardNavigationEnabled', 'bool', 'Behavior', 'Let the keyboard switch tabs.', undefined, 'True'),
      P('Background', 'color', 'Brush', 'Background brush.'),
      ...PAGE_NAV_PROPS,
    ],
    events: PAGE_SELECT_EVENTS,
  }),
  def({
    tag: 'CarouselPage', section: 'Pages', desc: 'Shows its child pages one at a time, swiping between them (Avalonia 12). Good for onboarding screens.', container: 'tab', defaultEvent: 'SelectionChanged',
    snippet: '<CarouselPage>\n    <ContentPage Header="Page 1">\n    </ContentPage>\n    <ContentPage Header="Page 2">\n    </ContentPage>\n</CarouselPage>',
    props: [
      P('Name', 'string', 'Design', 'Name of the page, used in code (x:Name).'),
      P('SelectedIndex', 'number', 'Behavior', 'Index of the page that is shown.', undefined, '0'),
      P('IsGestureEnabled', 'bool', 'Behavior', 'Let the user swipe or scroll between pages.', undefined, 'True'),
      P('IsKeyboardNavigationEnabled', 'bool', 'Behavior', 'Let the arrow keys, Home and End move between pages.', undefined, 'True'),
      P('Background', 'color', 'Brush', 'Background brush.'),
      ...PAGE_NAV_PROPS,
    ],
    events: PAGE_SELECT_EVENTS,
  }),
  def({
    tag: 'DrawerPage', section: 'Pages', desc: 'A main page with a drawer that opens from an edge (Avalonia 12). Put the main page inside and the menu in the Drawer.', container: 'split', contentProp: 'Content', defaultEvent: 'Opened',
    snippet: '<DrawerPage>\n    <ContentPage Header="Home">\n    </ContentPage>\n</DrawerPage>',
    props: [
      P('Name', 'string', 'Design', 'Name of the page, used in code (x:Name).'),
      P('IsOpen', 'bool', 'Drawer', 'Whether the drawer is open when the page appears.', undefined, 'False'),
      P('DrawerPlacement', 'enum', 'Drawer', 'The edge the drawer comes from.', ['Left', 'Right', 'Top', 'Bottom'], 'Left'),
      P('DrawerLayoutBehavior', 'enum', 'Drawer', 'Overlay covers the page; Split pushes it aside; the Compact kinds keep a thin strip of icons when closed.', ['Overlay', 'Split', 'CompactOverlay', 'CompactInline'], 'Overlay'),
      P('DrawerBehavior', 'enum', 'Drawer', 'Auto follows DrawerLayoutBehavior; Flyout always overlays the page; Locked keeps it open for good; Disabled hides it.', ['Auto', 'Flyout', 'Locked', 'Disabled'], 'Auto'),
      P('DrawerLength', 'number', 'Drawer', 'Width of the open drawer (height for Top and Bottom).', undefined, '320'),
      P('CompactDrawerLength', 'number', 'Drawer', 'Width of the strip a Compact drawer keeps when closed.', undefined, '48'),
      P('DrawerBreakpointLength', 'number', 'Drawer', 'Below this page width the drawer overlays the page. 0 turns it off.', undefined, '0'),
      P('DrawerHeader', 'string', 'Drawer', 'Text at the top of the drawer.'),
      P('DrawerFooter', 'string', 'Drawer', 'Text at the bottom of the drawer.'),
      P('DrawerIcon', 'string', 'Drawer', 'What the button that opens the drawer shows. Empty shows the menu icon.'),
      P('IsGestureEnabled', 'bool', 'Behavior', 'Let the user swipe the drawer open and closed.', undefined, 'True'),
      P('DrawerBackground', 'color', 'Brush', 'Background of the drawer.'),
      P('DrawerHeaderBackground', 'color', 'Brush', 'Background of the drawer header.'),
      P('DrawerHeaderForeground', 'color', 'Brush', 'Text colour of the drawer header.'),
      P('DrawerFooterBackground', 'color', 'Brush', 'Background of the drawer footer.'),
      P('DrawerFooterForeground', 'color', 'Brush', 'Text colour of the drawer footer.'),
      P('BackdropBrush', 'color', 'Brush', 'The shade over the page while an overlay drawer is open.'),
      P('Background', 'color', 'Brush', 'Background brush.'),
      P('TopBarBackground', 'color', 'Brush', 'Background of the hamburger/top bar (sets NavigationControlNavBarBackground resource).'),
      ...PAGE_NAV_PROPS,
    ],
    events: [
      EV('Opened', RE, 'Occurs when the drawer opens.'),
      EV('Closing', 'Avalonia.Controls.DrawerClosingEventArgs', 'Occurs before the drawer closes. Set Cancel to keep it open.'),
      EV('Closed', RE, 'Occurs after the drawer closed.'),
    ],
  }),
  def({
    tag: 'UserControl', section: '', desc: 'A reusable composite control.', container: 'single',
    snippet: '<UserControl />',
    props: [P('Width', 'number', 'Layout', 'Control width.', undefined, 'NaN'), P('Height', 'number', 'Layout', 'Control height.', undefined, 'NaN'), P('Background', 'color', 'Brush', 'Background brush.'), P('Padding', 'thickness', 'Layout', 'Inner spacing.', undefined, '0'), P('Name', 'string', 'Design', 'Name of the control.')],
  }),
];

const BY_TAG = new Map<string, ControlDef>(CONTROLS.map((c) => [c.tag, c]));

/** The snippet for a tag (Avalonia 12 property names). */
export function snippetFor(tag: string): string | undefined {
  return BY_TAG.get(tag)?.snippet;
}

export function controlDef(tag: string): ControlDef | undefined {
  return BY_TAG.get(tag);
}

export function toolboxSections(): { section: string; items: { tag: string; desc: string }[] }[] {
  const order = ['Common Controls', 'Containers', 'Pages', 'Lists', 'Menus', 'Date & Time', 'Shapes'];
  const out: { section: string; items: { tag: string; desc: string }[] }[] = [];
  for (const s of order) {
    const items = CONTROLS.filter((c) => c.section === s).map((c) => ({ tag: c.tag, desc: c.desc }));
    if (items.length) out.push({ section: s, items });
  }
  return out;
}

/** Properties for a tag, with common properties merged in (type-specific definitions win). */
export function propsFor(tag: string): PropDef[] {
  const d = BY_TAG.get(tag);
  const listed = d ? d.props : [];
  const listedNames = new Set(listed.map((p) => p.name));
  // the reviewed additions, after the hand written entries (which win on a shared name)
  const own = [...listed, ...(EXTRA_PROPS[tag] ?? []).filter((p) => !listedNames.has(p.name))];
  const names = new Set(own.map((p) => p.name));
  // the alignment the theme gives this control, shown as the default in the panel
  const theme: Record<string, string | undefined> = { HorizontalAlignment: d?.hAlign ?? THEME_HALIGN[tag], VerticalAlignment: d?.vAlign ?? THEME_VALIGN[tag] };
  const common = COMMON_PROPS.filter((p) => !names.has(p.name)).map((p) => (theme[p.name] ? { ...p, default: theme[p.name] } : p));
  return [...own, ...common];
}

export function eventsFor(tag: string): EventDef[] {
  const d = BY_TAG.get(tag);
  const own = d ? d.events : [];
  const names = new Set(own.map((e) => e.name));
  return [...own, ...COMMON_EVENTS.filter((e) => !names.has(e.name))];
}

export function defaultEventFor(tag: string): string {
  return BY_TAG.get(tag)?.defaultEvent ?? 'Loaded';
}

export function containerKind(tag: string): ContainerKind {
  return BY_TAG.get(tag)?.container ?? 'none';
}

/** Everything the webview needs, computed once. */
/**
 * VerticalAlignment the Fluent theme gives these controls in Avalonia 12.2.1, read from the running theme. A Button
 * in a tall row is as high as its content and centered, not stretched.
 */
export const THEME_VALIGN: Record<string, string> = {
  Button: 'Center', CheckBox: 'Center', RadioButton: 'Center', ToggleButton: 'Center', ToggleSwitch: 'Center',
  RepeatButton: 'Center', SplitButton: 'Center', ComboBox: 'Top',
  DatePicker: 'Center', TimePicker: 'Center', CalendarDatePicker: 'Center', ProgressBar: 'Center', AutoCompleteBox: 'Top',
};

/** HorizontalAlignment the Fluent theme gives controls whose catalog entry does not say. */
export const THEME_HALIGN: Record<string, string> = { DatePicker: 'Left', TimePicker: 'Left', CalendarDatePicker: 'Left' };

export function buildWebviewCatalog() {
  const design = buildDesignData();
  const types: Record<string, {
    container: ContainerKind;
    props: PropDef[];
    events: EventDef[];
    defaultEvent: string;
    contentProp?: string;
    hAlign?: string;
    vAlign?: string;
    desc: string;
    note?: string
  }> = {};
  for (const c of CONTROLS) {
    types[c.tag] = {
      container: c.container,
      props: propsFor(c.tag),
      events: eventsFor(c.tag),
      defaultEvent: defaultEventFor(c.tag),
      contentProp: c.contentProp,
      hAlign: c.hAlign ?? THEME_HALIGN[c.tag],
      vAlign: c.vAlign ?? THEME_VALIGN[c.tag],
      desc: c.desc,
      note: c.note,
    };
  }
  return {
    types,
    toolbox: toolboxSections(),
    attached: ATTACHED_PROPS,
    commonProps: COMMON_PROPS,
    commonEvents: COMMON_EVENTS,
    snippets: Object.fromEntries(CONTROLS.map((c) => [c.tag, snippetFor(c.tag) ?? c.snippet])),
    namedColors: NAMED_COLORS,
    fontFamilies: FONT_FAMILIES,
    fontSizes: FONT_SIZES,
    design,
  };
}
