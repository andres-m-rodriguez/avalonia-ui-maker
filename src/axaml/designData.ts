/**
 * Avalonia facts the designer UI needs to draw its panels, sent to it in init as catalog.design.
 * They live here, not in ui/, so the UI stays free of Avalonia knowledge (see intentions.md, rule 3).
 */
import { BARE_TYPES } from './resources';

/** Every state (pseudo-class) a style can target: [id, pseudo-class, label]. */
export const STATE_DEFS: [string, string, string][] = [
  ['normal', '', 'Normal'], ['hover', ':pointerover', 'Hover'], ['pressed', ':pressed', 'Pressed'], ['focus', ':focus', 'Focused'],
  ['selected', ':selected', 'Selected'], ['disabled', ':disabled', 'Disabled'],
  ['focusvisible', ':focus-visible', 'Keyboard focus'], ['focuswithin', ':focus-within', 'Focus inside'],
  ['checked', ':checked', 'Checked'], ['unchecked', ':unchecked', 'Unchecked'], ['indeterminate', ':indeterminate', 'Indeterminate'],
  ['expanded', ':expanded', 'Expanded'], ['dropdownopen', ':dropdownopen', 'Open'], ['open', ':open', 'Submenu open'],
  ['error', ':error', 'Has error'], ['empty', ':empty', 'Empty'],
];

const BUTTON_STATES = ['normal', 'hover', 'pressed', 'focusvisible', 'disabled'];
const CHECK_STATES = ['normal', 'hover', 'pressed', 'checked', 'unchecked', 'focusvisible', 'disabled'];
const ITEM_STATES = ['normal', 'hover', 'pressed', 'selected', 'focus', 'disabled'];
const INPUT_STATES = ['normal', 'hover', 'focus', 'error', 'disabled'];

/** The states each control has, in the order they are offered; a control not listed gets the ones by its kind. */
export const CONTROL_STATES: Record<string, string[]> = {
  Button: BUTTON_STATES, RepeatButton: BUTTON_STATES, HyperlinkButton: BUTTON_STATES, SplitButton: BUTTON_STATES, DropDownButton: BUTTON_STATES,
  ToggleButton: CHECK_STATES.concat(['indeterminate']), ToggleSplitButton: CHECK_STATES,
  CheckBox: CHECK_STATES.concat(['indeterminate']), RadioButton: CHECK_STATES, ToggleSwitch: CHECK_STATES,
  ListBoxItem: ITEM_STATES, ComboBoxItem: ITEM_STATES, TabItem: ITEM_STATES, ListViewItem: ITEM_STATES,
  TreeViewItem: ITEM_STATES.concat(['expanded', 'empty']),
  MenuItem: ['normal', 'hover', 'pressed', 'selected', 'open', 'checked', 'disabled'],
  TextBox: INPUT_STATES, MaskedTextBox: INPUT_STATES, AutoCompleteBox: INPUT_STATES, NumericUpDown: INPUT_STATES, DatePicker: INPUT_STATES, TimePicker: INPUT_STATES, CalendarDatePicker: INPUT_STATES,
  ComboBox: ['normal', 'hover', 'pressed', 'dropdownopen', 'focusvisible', 'error', 'disabled'],
  Expander: ['normal', 'hover', 'expanded', 'focusvisible', 'disabled'],
  Slider: ['normal', 'hover', 'pressed', 'focusvisible', 'disabled'],
  ProgressBar: ['normal', 'indeterminate', 'disabled'],
  ListBox: ['normal', 'hover', 'focuswithin', 'empty', 'disabled'], ItemsControl: ['normal', 'hover', 'empty', 'disabled'],
  TreeView: ['normal', 'hover', 'focuswithin', 'empty', 'disabled'], TabControl: ['normal', 'hover', 'focuswithin', 'disabled'],
};

/** The item type a list holds as fixed items: ListBoxItem in a ListBox, ComboBoxItem in a ComboBox. */
export const LIST_ITEM_TAG: Record<string, string> = { ListBox: 'ListBoxItem', ComboBox: 'ComboBoxItem', ItemsControl: 'ContentControl' };

/** One styleable part of a list class: [key, selector after the class, label, name stem for new resources, what it is]. */
export type ItemPart = [string, string, string, string, string];

/**
 * The parts the item panel of a ComboBox or ListBox class edits. The items' states also write the theme's part
 * rule (resources.ts templatePartsFor).
 */
export const ITEM_PARTS: Record<string, { title: string; item: string; parts: ItemPart[] }> = {
  ComboBox: { title: 'Dropdown', item: 'ComboBoxItem', parts: [
    ['list', ' /template/ Border#PopupBorder', 'List', 'Dropdown', 'The list that opens under the box.'],
    ['item', ' ComboBoxItem', 'Items', 'DropdownItem', 'Every item of the list.'],
    ['pointerover', ' ComboBoxItem:pointerover', 'Hover', 'DropdownItemHover', 'An item under the pointer.'],
    ['pressed', ' ComboBoxItem:pressed', 'Pressed', 'DropdownItemPressed', 'An item while it is pressed.'],
    ['selected', ' ComboBoxItem:selected', 'Selected', 'DropdownItemSelected', 'The item that is chosen.'],
  ] },
  // the list itself is the class's own states; this panel is its items
  ListBox: { title: 'Items', item: 'ListBoxItem', parts: [
    ['item', ' ListBoxItem', 'Items', 'Item', 'Every item of the list.'],
    ['pointerover', ' ListBoxItem:pointerover', 'Hover', 'ItemHover', 'An item under the pointer.'],
    ['pressed', ' ListBoxItem:pressed', 'Pressed', 'ItemPressed', 'An item while it is pressed.'],
    ['selected', ' ListBoxItem:selected', 'Selected', 'ItemSelected', 'The item that is chosen.'],
    ['selectedhover', ' ListBoxItem:selected:pointerover', 'Selected hover', 'ItemSelectedHover', 'The chosen item under the pointer. The theme gives it its own colour.'],
  ] },
};

/** What init sends as catalog.design. */
export function buildDesignData() {
  return {
    states: STATE_DEFS,
    controlStates: CONTROL_STATES,
    bareTypes: BARE_TYPES,
    listItemTag: LIST_ITEM_TAG,
    itemParts: ITEM_PARTS,
  };
}
