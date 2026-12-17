/**
 * Properties added from a per control review against Avalonia 12.2.1 (names, types, defaults and enum values read
 * from the assemblies). Merged into the catalog by propsFor; a name the control already lists keeps its entry.
 * Generated; edit by hand freely.
 */
import type { PropDef } from './catalog';

export const EXTRA_PROPS: Record<string, PropDef[]> = {
  "AutoCompleteBox": [
    {
      "name": "UseFloatingPlaceholder",
      "kind": "bool",
      "category": "Appearance",
      "desc": "Shows the placeholder as a small floating label above the text once the box has text.",
      "default": "False"
    },
    {
      "name": "IsDropDownOpen",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Opens the suggestion popup.",
      "default": "False"
    },
    {
      "name": "MaxDropDownHeight",
      "kind": "number",
      "category": "Layout",
      "desc": "Maximum height of the suggestion popup.",
      "default": "Infinity"
    },
    {
      "name": "FilterMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "How typed text is matched against the suggestions.",
      "values": [
        "None",
        "StartsWith",
        "StartsWithCaseSensitive",
        "StartsWithOrdinal",
        "StartsWithOrdinalCaseSensitive",
        "Contains",
        "ContainsCaseSensitive",
        "ContainsOrdinal",
        "ContainsOrdinalCaseSensitive",
        "Equals",
        "EqualsCaseSensitive",
        "EqualsOrdinal",
        "EqualsOrdinalCaseSensitive",
        "Custom"
      ],
      "default": "StartsWith"
    },
    {
      "name": "MinimumPopulateDelay",
      "kind": "string",
      "category": "Behavior",
      "desc": "Delay (TimeSpan) after typing before suggestions are populated.",
      "default": "00:00:00"
    },
    {
      "name": "IsTextCompletionEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Completes the text inline with the first matching suggestion.",
      "default": "False"
    },
    {
      "name": "ClearSelectionOnLostFocus",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Clears the selected item when the box loses focus.",
      "default": "True"
    },
    {
      "name": "MaxLength",
      "kind": "number",
      "category": "Behavior",
      "desc": "Maximum number of characters allowed, 0 means no limit.",
      "default": "0"
    },
    {
      "name": "SelectedItem",
      "kind": "string",
      "category": "Data",
      "desc": "The selected suggestion, usually a binding."
    },
    {
      "name": "ValueMemberBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that gets the display string from each item, for example {Binding Name}."
    },
    {
      "name": "InnerLeftContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the box at the left edge, for example an icon glyph or text."
    },
    {
      "name": "InnerRightContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the box at the right edge."
    }
  ],
  "Border": [
    {
      "name": "BackgroundSizing",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Sets how far the background extends under the border: to the inner edge, the outer edge, or the middle of the border.",
      "values": [
        "InnerBorderEdge",
        "OuterBorderEdge",
        "CenterBorder"
      ],
      "default": "CenterBorder"
    }
  ],
  "Button": [
    {
      "name": "ClickMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Whether Click is raised when the pointer is released or as soon as it is pressed.",
      "values": [
        "Release",
        "Press"
      ],
      "default": "Release"
    },
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Value passed to Command when the button is clicked, such as {Binding Id} or a literal."
    }
  ],
  "Calendar": [
    {
      "name": "FirstDayOfWeek",
      "kind": "enum",
      "category": "Appearance",
      "desc": "The day shown in the first column of the month grid.",
      "values": [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday"
      ],
      "default": "Sunday"
    },
    {
      "name": "IsWeekNumberVisible",
      "kind": "bool",
      "category": "Appearance",
      "desc": "Shows a column of week numbers left of the month grid.",
      "default": "False"
    },
    {
      "name": "WeekNumberRule",
      "kind": "enum",
      "category": "Appearance",
      "desc": "The rule used to calculate week numbers.",
      "values": [
        "FirstDay",
        "FirstFullWeek",
        "FirstFourDayWeek"
      ],
      "default": "FirstDay"
    },
    {
      "name": "HeaderBackground",
      "kind": "color",
      "category": "Brush",
      "desc": "The brush behind the month and year header."
    },
    {
      "name": "AllowTapRangeSelection",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Allows selecting a range by tapping a start and an end date.",
      "default": "True"
    },
    {
      "name": "SelectedDate",
      "kind": "string",
      "category": "Data",
      "desc": "The selected date, for example 3/14/2026 or a binding."
    },
    {
      "name": "DisplayDate",
      "kind": "string",
      "category": "Data",
      "desc": "The date whose month, year or decade is displayed."
    },
    {
      "name": "DisplayDateStart",
      "kind": "string",
      "category": "Data",
      "desc": "The first date the user can navigate to or select."
    },
    {
      "name": "DisplayDateEnd",
      "kind": "string",
      "category": "Data",
      "desc": "The last date the user can navigate to or select."
    }
  ],
  "CalendarDatePicker": [
    {
      "name": "DisplayDate",
      "kind": "string",
      "category": "Behavior",
      "desc": "The date shown in the drop-down calendar when no date is selected."
    },
    {
      "name": "DisplayDateStart",
      "kind": "string",
      "category": "Behavior",
      "desc": "First date the user may pick. Earlier dates are disabled."
    },
    {
      "name": "DisplayDateEnd",
      "kind": "string",
      "category": "Behavior",
      "desc": "Last date the user may pick. Later dates are disabled."
    },
    {
      "name": "FirstDayOfWeek",
      "kind": "enum",
      "category": "Behavior",
      "desc": "The day shown as the first column of the calendar.",
      "values": [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday"
      ],
      "default": "Sunday"
    },
    {
      "name": "IsDropDownOpen",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether the calendar drop-down is open.",
      "default": "False"
    },
    {
      "name": "SelectedDateFormat",
      "kind": "enum",
      "category": "Appearance",
      "desc": "How the selected date is written in the text area.",
      "values": [
        "Long",
        "Short",
        "Custom"
      ],
      "default": "Short"
    },
    {
      "name": "CustomDateFormatString",
      "kind": "string",
      "category": "Appearance",
      "desc": "The .NET format string used when SelectedDateFormat is Custom.",
      "default": "d"
    },
    {
      "name": "Text",
      "kind": "string",
      "category": "Appearance",
      "desc": "The text shown in the box. Parsed into SelectedDate at run time."
    },
    {
      "name": "UseFloatingPlaceholder",
      "kind": "bool",
      "category": "Appearance",
      "desc": "Shows the placeholder as a small label above the text once a date is entered.",
      "default": "False"
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the text inside the box.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the text inside the box.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    },
    {
      "name": "IsWeekNumberVisible",
      "kind": "bool",
      "category": "Appearance",
      "desc": "Shows a week number column in the calendar drop-down.",
      "default": "False"
    },
    {
      "name": "WeekNumberRule",
      "kind": "enum",
      "category": "Behavior",
      "desc": "The rule used to number weeks when week numbers are visible.",
      "values": [
        "FirstDay",
        "FirstFullWeek",
        "FirstFourDayWeek"
      ],
      "default": "FirstDay"
    }
  ],
  "CheckBox": [
    {
      "name": "ClickMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "When the click is raised: on button release or on press.",
      "values": [
        "Release",
        "Press"
      ],
      "default": "Release"
    },
    {
      "name": "Command",
      "kind": "string",
      "category": "Behavior",
      "desc": "Command invoked when the check box is clicked, usually a binding such as {Binding ToggleCmd}."
    },
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Parameter passed to Command."
    },
    {
      "name": "HotKey",
      "kind": "string",
      "category": "Behavior",
      "desc": "Keyboard gesture that toggles the control, for example Ctrl+B."
    },
    {
      "name": "IsDefault",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether Enter activates this control when it is on a form.",
      "default": "False"
    },
    {
      "name": "IsCancel",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether Escape activates this control when it is on a form.",
      "default": "False"
    }
  ],
  "ComboBox": [
    {
      "name": "IsEditable",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether the user can type text into the box instead of only picking an item.",
      "default": "False"
    },
    {
      "name": "Text",
      "kind": "string",
      "category": "Appearance",
      "desc": "The text shown in the box; used when IsEditable is True."
    },
    {
      "name": "SelectedItem",
      "kind": "string",
      "category": "Data",
      "desc": "The selected item, usually bound, e.g. {Binding Current}."
    },
    {
      "name": "SelectedValue",
      "kind": "string",
      "category": "Data",
      "desc": "The value of the selected item as read through SelectedValueBinding."
    },
    {
      "name": "SelectedValueBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that picks the value out of each item, e.g. {Binding Id}."
    },
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that picks the text shown for each item, e.g. {Binding Name}."
    },
    {
      "name": "AutoScrollToSelectedItem",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Scrolls the drop-down so the selected item is visible when it opens.",
      "default": "True"
    },
    {
      "name": "IsTextSearchEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Lets the user jump to an item by typing its first letters.",
      "default": "True"
    },
    {
      "name": "WrapSelection",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether keyboard selection wraps from the last item to the first.",
      "default": "False"
    }
  ],
  "ContentPage": [
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the page content inside the page.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the page content inside the page.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    },
    {
      "name": "AutomaticallyApplySafeAreaPadding",
      "kind": "bool",
      "category": "Layout",
      "desc": "Pad the page by the safe area (notches, system bars) reported by the platform.",
      "default": "True"
    },
    {
      "name": "SafeAreaPadding",
      "kind": "thickness",
      "category": "Layout",
      "desc": "The safe area inset the page reserves around its content.",
      "default": "0"
    }
  ],
  "DataGrid": [
    {
      "name": "CanUserReorderColumns",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Lets the user drag column headers to reorder columns.",
      "default": "False"
    },
    {
      "name": "ColumnHeaderHeight",
      "kind": "number",
      "category": "Layout",
      "desc": "Height of the column header row.",
      "default": "NaN"
    },
    {
      "name": "ColumnWidth",
      "kind": "string",
      "category": "Layout",
      "desc": "Default width of columns: a number, Auto, SizeToCells, SizeToHeader or a star such as 2*.",
      "default": "Avalonia.Controls.DataGridLength"
    },
    {
      "name": "FrozenColumnCount",
      "kind": "number",
      "category": "Behavior",
      "desc": "Number of columns on the left that stay visible while scrolling.",
      "default": "0"
    },
    {
      "name": "HeadersVisibility",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Which headers are shown.",
      "values": [
        "None",
        "Column",
        "Row",
        "All"
      ]
    },
    {
      "name": "HorizontalGridLinesBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Colour of the lines between rows."
    },
    {
      "name": "VerticalGridLinesBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Colour of the lines between columns."
    },
    {
      "name": "HorizontalScrollBarVisibility",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Visibility of the horizontal scroll bar.",
      "values": [
        "Disabled",
        "Auto",
        "Hidden",
        "Visible"
      ],
      "default": "Disabled"
    },
    {
      "name": "VerticalScrollBarVisibility",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Visibility of the vertical scroll bar.",
      "values": [
        "Disabled",
        "Auto",
        "Hidden",
        "Visible"
      ],
      "default": "Disabled"
    },
    {
      "name": "AreRowGroupHeadersFrozen",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Keeps group headers pinned while scrolling.",
      "default": "True"
    },
    {
      "name": "IsScrollInertiaEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Enables inertia when scrolling by touch.",
      "default": "True"
    },
    {
      "name": "MaxColumnWidth",
      "kind": "number",
      "category": "Layout",
      "desc": "Largest width a column can get.",
      "default": "Infinity"
    },
    {
      "name": "MinColumnWidth",
      "kind": "number",
      "category": "Layout",
      "desc": "Smallest width a column can get.",
      "default": "20"
    },
    {
      "name": "RowBackground",
      "kind": "color",
      "category": "Brush",
      "desc": "Background of every data row."
    },
    {
      "name": "RowHeight",
      "kind": "number",
      "category": "Layout",
      "desc": "Fixed height of data rows.",
      "default": "NaN"
    },
    {
      "name": "RowHeaderWidth",
      "kind": "number",
      "category": "Layout",
      "desc": "Width of the row header column.",
      "default": "NaN"
    },
    {
      "name": "SelectionMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Whether one or several rows can be selected.",
      "values": [
        "Extended",
        "Single"
      ],
      "default": "Extended"
    },
    {
      "name": "SelectedIndex",
      "kind": "number",
      "category": "Data",
      "desc": "Index of the selected row.",
      "default": "-1"
    },
    {
      "name": "SelectedItem",
      "kind": "string",
      "category": "Data",
      "desc": "The selected item, usually a binding."
    },
    {
      "name": "ClipboardCopyMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "What Ctrl+C copies from the grid.",
      "values": [
        "None",
        "ExcludeHeader",
        "IncludeHeader"
      ],
      "default": "ExcludeHeader"
    },
    {
      "name": "AreRowDetailsFrozen",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Keeps the row details from scrolling horizontally.",
      "default": "False"
    },
    {
      "name": "RowDetailsVisibilityMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "When the row details area is shown.",
      "values": [
        "VisibleWhenSelected",
        "Visible",
        "Collapsed"
      ],
      "default": "VisibleWhenSelected"
    }
  ],
  "DatePicker": [
    {
      "name": "DayFormat",
      "kind": "string",
      "category": "Appearance",
      "desc": "Format string for the day column, for example d or dd.",
      "default": "%d"
    },
    {
      "name": "MonthFormat",
      "kind": "string",
      "category": "Appearance",
      "desc": "Format string for the month column, for example MMMM, MMM or MM.",
      "default": "MMMM"
    },
    {
      "name": "YearFormat",
      "kind": "string",
      "category": "Appearance",
      "desc": "Format string for the year column, for example yyyy or yy.",
      "default": "yyyy"
    },
    {
      "name": "MinYear",
      "kind": "string",
      "category": "Behavior",
      "desc": "Earliest date the picker offers."
    },
    {
      "name": "MaxYear",
      "kind": "string",
      "category": "Behavior",
      "desc": "Latest date the picker offers."
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the date columns inside the button.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    }
  ],
  "DockPanel": [
    {
      "name": "HorizontalSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Horizontal gap, in device independent pixels, between children docked to the left or right and the next child.",
      "default": "0"
    },
    {
      "name": "VerticalSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Vertical gap, in device independent pixels, between children docked to the top or bottom and the next child.",
      "default": "0"
    }
  ],
  "Ellipse": [
    {
      "name": "StrokeDashArray",
      "kind": "string",
      "category": "Appearance",
      "desc": "Comma or space separated dash and gap lengths, in multiples of StrokeThickness, for example \"4,2\"."
    },
    {
      "name": "StrokeDashOffset",
      "kind": "number",
      "category": "Appearance",
      "desc": "Distance into the dash pattern where the outline starts.",
      "default": "0"
    },
    {
      "name": "StrokeLineCap",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Shape of the ends of each dash.",
      "values": [
        "Flat",
        "Round",
        "Square"
      ],
      "default": "Flat"
    },
    {
      "name": "StrokeJoin",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Shape of corners where outline segments meet.",
      "values": [
        "Bevel",
        "Miter",
        "Round"
      ],
      "default": "Miter"
    },
    {
      "name": "StrokeMiterLimit",
      "kind": "number",
      "category": "Appearance",
      "desc": "Limit on the ratio of miter length to half the stroke thickness.",
      "default": "10"
    },
    {
      "name": "Stretch",
      "kind": "enum",
      "category": "Layout",
      "desc": "How the ellipse is stretched to fill its slot.",
      "values": [
        "None",
        "Fill",
        "Uniform",
        "UniformToFill"
      ]
    }
  ],
  "Grid": [
    {
      "name": "RowSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Vertical gap in pixels between rows.",
      "default": "0"
    },
    {
      "name": "ColumnSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Horizontal gap in pixels between columns.",
      "default": "0"
    },
    {
      "name": "IsSharedSizeScope",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Makes this Grid the scope in which SharedSizeGroup columns and rows share a size.",
      "default": "False"
    }
  ],
  "GridSplitter": [
    {
      "name": "ShowsPreview",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Shows a preview line while dragging instead of resizing live.",
      "default": "False"
    },
    {
      "name": "KeyboardIncrement",
      "kind": "number",
      "category": "Behavior",
      "desc": "Distance in pixels moved per arrow key press.",
      "default": "10"
    },
    {
      "name": "DragIncrement",
      "kind": "number",
      "category": "Behavior",
      "desc": "Smallest step in pixels the splitter snaps to while dragging.",
      "default": "1"
    }
  ],
  "Image": [
    {
      "name": "BlendMode",
      "kind": "enum",
      "category": "Appearance",
      "desc": "How the image is blended with what is drawn behind it.",
      "values": [
        "Unspecified",
        "SourceOver",
        "Source",
        "Destination",
        "DestinationOver",
        "SourceIn",
        "DestinationIn",
        "SourceOut",
        "DestinationOut",
        "SourceAtop",
        "DestinationAtop",
        "Xor",
        "Plus",
        "Screen",
        "Overlay",
        "Darken",
        "Lighten",
        "ColorDodge",
        "ColorBurn",
        "HardLight",
        "SoftLight",
        "Difference",
        "Exclusion",
        "Multiply",
        "Hue",
        "Saturation",
        "Color",
        "Luminosity"
      ],
      "default": "Unspecified"
    }
  ],
  "ItemsControl": [
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that selects which member of each item to show as text, for example {Binding Name}."
    },
    {
      "name": "ItemContainerTheme",
      "kind": "string",
      "category": "Items",
      "desc": "Resource reference ({StaticResource ...} or {DynamicResource ...}) to the ControlTheme applied to each item container."
    }
  ],
  "Line": [
    {
      "name": "Stretch",
      "kind": "enum",
      "category": "Appearance",
      "desc": "How the line is scaled to fill the space given to the control.",
      "values": [
        "None",
        "Fill",
        "Uniform",
        "UniformToFill"
      ]
    },
    {
      "name": "StrokeDashArray",
      "kind": "string",
      "category": "Appearance",
      "desc": "Comma or space separated dash and gap lengths, in multiples of StrokeThickness."
    },
    {
      "name": "StrokeDashOffset",
      "kind": "number",
      "category": "Appearance",
      "desc": "Distance into the dash pattern where the line starts, in multiples of StrokeThickness.",
      "default": "0"
    },
    {
      "name": "StrokeLineCap",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Shape of the line ends and of each dash.",
      "values": [
        "Flat",
        "Round",
        "Square"
      ],
      "default": "Flat"
    },
    {
      "name": "StrokeJoin",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Shape of the corner where two segments meet.",
      "values": [
        "Bevel",
        "Miter",
        "Round"
      ],
      "default": "Miter"
    },
    {
      "name": "StrokeMiterLimit",
      "kind": "number",
      "category": "Appearance",
      "desc": "Limit on the ratio of miter length to half the thickness at joins.",
      "default": "10"
    }
  ],
  "ListBox": [
    {
      "name": "SelectedItem",
      "kind": "string",
      "category": "Behavior",
      "desc": "The selected item, usually a binding such as {Binding Current}."
    },
    {
      "name": "SelectedItems",
      "kind": "string",
      "category": "Behavior",
      "desc": "The list of selected items, usually a binding."
    },
    {
      "name": "SelectedValue",
      "kind": "string",
      "category": "Behavior",
      "desc": "The value of the selected item as read through SelectedValueBinding."
    },
    {
      "name": "SelectedValueBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that picks the value used by SelectedValue, for example {Binding Id}."
    },
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that selects which member of each bound item is shown as text, for example {Binding Name}."
    },
    {
      "name": "AutoScrollToSelectedItem",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Scrolls the selected item into view when the selection changes.",
      "default": "True"
    },
    {
      "name": "IsTextSearchEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Lets the user jump to an item by typing its text.",
      "default": "False"
    },
    {
      "name": "WrapSelection",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Wraps keyboard selection from the last item to the first and back.",
      "default": "False"
    },
    {
      "name": "ItemContainerTheme",
      "kind": "string",
      "category": "Appearance",
      "desc": "Control theme applied to each item container, for example {StaticResource MyItemTheme}."
    }
  ],
  "MaskedTextBox": [
    {
      "name": "AsciiOnly",
      "kind": "bool",
      "category": "Behavior",
      "desc": "When true, only ASCII characters are accepted in letter and alphanumeric positions.",
      "default": "False"
    },
    {
      "name": "Culture",
      "kind": "string",
      "category": "Behavior",
      "desc": "Culture name such as en-US that decides decimal, thousands, time, date and currency separators in the mask."
    },
    {
      "name": "HidePromptOnLeave",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Hides the prompt characters when the control loses focus.",
      "default": "False"
    },
    {
      "name": "ResetOnPrompt",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Typing the prompt character resets the current position instead of being rejected.",
      "default": "True"
    },
    {
      "name": "ResetOnSpace",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Typing a space resets the current position instead of being rejected.",
      "default": "True"
    },
    {
      "name": "IsReadOnly",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Prevents the user from editing the text.",
      "default": "False"
    },
    {
      "name": "MaxLength",
      "kind": "number",
      "category": "Behavior",
      "desc": "Maximum number of characters; 0 means no limit.",
      "default": "0"
    },
    {
      "name": "TextAlignment",
      "kind": "enum",
      "category": "Text",
      "desc": "Horizontal alignment of the text inside the box.",
      "values": [
        "Left",
        "Center",
        "Right",
        "Start",
        "End",
        "DetectFromContent",
        "Justify"
      ],
      "default": "Start"
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal placement of the text area inside the box.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical placement of the text inside the box.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    },
    {
      "name": "UseFloatingPlaceholder",
      "kind": "bool",
      "category": "Appearance",
      "desc": "Moves the placeholder above the text once the box has content.",
      "default": "False"
    },
    {
      "name": "InnerLeftContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the left edge of the box (text or glyph)."
    },
    {
      "name": "InnerRightContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the right edge of the box."
    },
    {
      "name": "CaretBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Brush of the text caret."
    },
    {
      "name": "SelectionBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Background brush of selected text."
    },
    {
      "name": "SelectionForegroundBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Foreground brush of selected text."
    },
    {
      "name": "ClearSelectionOnLostFocus",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Clears the selection when the box loses focus.",
      "default": "True"
    },
    {
      "name": "IsInactiveSelectionHighlightEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Keeps the selection highlighted while the box is not focused.",
      "default": "True"
    },
    {
      "name": "IsUndoEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Enables undo and redo.",
      "default": "True"
    },
    {
      "name": "UndoLimit",
      "kind": "number",
      "category": "Behavior",
      "desc": "Maximum number of undo steps.",
      "default": "10"
    }
  ],
  "Menu": [
    {
      "name": "ItemsSource",
      "kind": "string",
      "category": "Items",
      "desc": "Binding or collection that generates the menu items."
    },
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Items",
      "desc": "Binding that picks the text shown for each generated item."
    }
  ],
  "MenuItem": [
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Value passed to the Command when the item is invoked."
    },
    {
      "name": "HotKey",
      "kind": "string",
      "category": "Behavior",
      "desc": "Keyboard shortcut that invokes the item from anywhere in the window, for example Ctrl+O."
    },
    {
      "name": "Icon",
      "kind": "string",
      "category": "Appearance",
      "desc": "Icon shown in front of the header. Use a child icon element in the AXAML for a real icon."
    },
    {
      "name": "IsSubMenuOpen",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether the child items popup is open.",
      "default": "False"
    },
    {
      "name": "StaysOpenOnClick",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Keeps the menu open after the item is clicked.",
      "default": "False"
    },
    {
      "name": "GroupName",
      "kind": "string",
      "category": "Behavior",
      "desc": "Name of the radio group this item belongs to when ToggleType is Radio."
    },
    {
      "name": "IsSelected",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether the item is highlighted as the selected item.",
      "default": "False"
    },
    {
      "name": "ItemsSource",
      "kind": "string",
      "category": "Items",
      "desc": "Collection that creates the child menu items, for example a binding."
    },
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Items",
      "desc": "Binding used to read the header text of each generated child item."
    }
  ],
  "NavigationPage": [
    {
      "name": "Header",
      "kind": "string",
      "category": "Navigation bar",
      "desc": "Title shown in the navigation bar for this page."
    },
    {
      "name": "Icon",
      "kind": "string",
      "category": "Navigation bar",
      "desc": "Icon of the page, used by hosts that show page icons."
    },
    {
      "name": "SafeAreaPadding",
      "kind": "thickness",
      "category": "Layout",
      "desc": "Extra padding that keeps content out of unsafe screen areas such as notches.",
      "default": "0"
    },
    {
      "name": "ItemsSource",
      "kind": "string",
      "category": "Data",
      "desc": "Collection bound to create pages, for example {Binding Pages}."
    }
  ],
  "NumericUpDown": [
    {
      "name": "ButtonSpinnerLocation",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Which side of the text the spinner buttons are on.",
      "values": [
        "Left",
        "Right"
      ],
      "default": "Right"
    },
    {
      "name": "ClipValueToMinMax",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Clamp typed or bound values to Minimum and Maximum instead of rejecting out of range text.",
      "default": "False"
    },
    {
      "name": "IsReadOnly",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Prevent the user from editing the text; spinning still follows AllowSpin.",
      "default": "False"
    },
    {
      "name": "ParsingNumberStyle",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Number styles accepted when parsing the typed text.",
      "values": [
        "None",
        "AllowLeadingWhite",
        "AllowTrailingWhite",
        "AllowLeadingSign",
        "Integer",
        "AllowTrailingSign",
        "AllowParentheses",
        "AllowDecimalPoint",
        "AllowThousands",
        "Number",
        "AllowExponent",
        "Float",
        "AllowCurrencySymbol",
        "Currency",
        "Any",
        "AllowHexSpecifier",
        "HexNumber",
        "AllowBinarySpecifier",
        "BinaryNumber"
      ],
      "default": "Any"
    },
    {
      "name": "Text",
      "kind": "string",
      "category": "Behavior",
      "desc": "The text shown in the editor; setting it also updates Value."
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the text inside the control.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the text inside the control.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    },
    {
      "name": "TextAlignment",
      "kind": "enum",
      "category": "Text",
      "desc": "Alignment of the text lines in the editor.",
      "values": [
        "Left",
        "Center",
        "Right",
        "Start",
        "End",
        "DetectFromContent",
        "Justify"
      ],
      "default": "Start"
    },
    {
      "name": "InnerLeftContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the control, left of the text (for example a unit or icon text)."
    },
    {
      "name": "InnerRightContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the control, right of the text and before the spinner."
    }
  ],
  "ProgressBar": [
    {
      "name": "ProgressTextFormat",
      "kind": "string",
      "category": "Appearance",
      "desc": "Format string for the progress text. {0} is the Value and {1} is the percentage from 0 to 100.",
      "default": "{1:0}%"
    },
    {
      "name": "SmallChange",
      "kind": "number",
      "category": "Behavior",
      "desc": "Small step used by the keyboard.",
      "default": "1"
    },
    {
      "name": "LargeChange",
      "kind": "number",
      "category": "Behavior",
      "desc": "Large step used by page keys.",
      "default": "10"
    }
  ],
  "RadioButton": [
    {
      "name": "IsThreeState",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Allows the control to cycle through an indeterminate state. Inherited from ToggleButton and ignored by the radio group logic.",
      "default": "False"
    },
    {
      "name": "ClickMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Whether the control toggles when the pointer is released or pressed.",
      "values": [
        "Release",
        "Press"
      ],
      "default": "Release"
    },
    {
      "name": "Command",
      "kind": "string",
      "category": "Behavior",
      "desc": "Command invoked when the control is clicked, usually a binding such as {Binding SelectCommand}."
    },
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Parameter passed to Command."
    },
    {
      "name": "HotKey",
      "kind": "string",
      "category": "Behavior",
      "desc": "Keyboard gesture that clicks the control, for example Ctrl+1."
    },
    {
      "name": "IsDefault",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Clicks the control when Enter is pressed in the window.",
      "default": "False"
    },
    {
      "name": "IsCancel",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Clicks the control when Escape is pressed in the window.",
      "default": "False"
    }
  ],
  "Rectangle": [
    {
      "name": "StrokeDashArray",
      "kind": "string",
      "category": "Appearance",
      "desc": "Lengths of the dashes and gaps of the outline, as a list such as \"4,2\". Each length is a multiple of StrokeThickness."
    },
    {
      "name": "StrokeDashOffset",
      "kind": "number",
      "category": "Appearance",
      "desc": "Distance into the dash pattern where the outline starts, in multiples of StrokeThickness.",
      "default": "0"
    },
    {
      "name": "StrokeLineCap",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Shape of the ends of each dash.",
      "values": [
        "Flat",
        "Round",
        "Square"
      ],
      "default": "Flat"
    },
    {
      "name": "StrokeJoin",
      "kind": "enum",
      "category": "Appearance",
      "desc": "Shape of the outline at the corners.",
      "values": [
        "Bevel",
        "Miter",
        "Round"
      ],
      "default": "Miter"
    },
    {
      "name": "StrokeMiterLimit",
      "kind": "number",
      "category": "Appearance",
      "desc": "Limit for how far a mitered corner may extend, as a ratio of the stroke thickness.",
      "default": "10"
    },
    {
      "name": "Stretch",
      "kind": "enum",
      "category": "Appearance",
      "desc": "How the rectangle is stretched to fill the space given to it.",
      "values": [
        "None",
        "Fill",
        "Uniform",
        "UniformToFill"
      ]
    }
  ],
  "RepeatButton": [
    {
      "name": "ClickMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Whether Click is raised when the pointer is released or pressed.",
      "values": [
        "Release",
        "Press"
      ],
      "default": "Release"
    },
    {
      "name": "Command",
      "kind": "string",
      "category": "Behavior",
      "desc": "Command invoked on each repeat, e.g. {Binding StepCommand}."
    },
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Parameter passed to Command."
    },
    {
      "name": "IsDefault",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Activated by Enter in a window.",
      "default": "False"
    },
    {
      "name": "IsCancel",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Activated by Escape in a window.",
      "default": "False"
    },
    {
      "name": "HotKey",
      "kind": "string",
      "category": "Behavior",
      "desc": "Keyboard shortcut that clicks the button, e.g. Ctrl+Up."
    }
  ],
  "ScrollViewer": [
    {
      "name": "Offset",
      "kind": "string",
      "category": "Behavior",
      "desc": "The initial scroll position as x,y in device independent pixels.",
      "default": "0, 0"
    },
    {
      "name": "BringIntoViewOnFocusChange",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Scrolls a focused child into view automatically.",
      "default": "True"
    },
    {
      "name": "IsScrollChainingEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Lets a nested scroll viewer pass leftover scrolling to its parent when it reaches an end.",
      "default": "True"
    },
    {
      "name": "IsScrollInertiaEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Keeps the content moving after a touch flick.",
      "default": "True"
    },
    {
      "name": "IsDeferredScrollingEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Updates the content only when the thumb is released instead of while dragging.",
      "default": "False"
    },
    {
      "name": "HorizontalSnapPointsType",
      "kind": "enum",
      "category": "Behavior",
      "desc": "How horizontal scrolling snaps to snap points of the content.",
      "values": [
        "None",
        "Mandatory",
        "MandatorySingle"
      ]
    },
    {
      "name": "VerticalSnapPointsType",
      "kind": "enum",
      "category": "Behavior",
      "desc": "How vertical scrolling snaps to snap points of the content.",
      "values": [
        "None",
        "Mandatory",
        "MandatorySingle"
      ]
    },
    {
      "name": "HorizontalSnapPointsAlignment",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Which edge of the viewport lines up with a horizontal snap point.",
      "values": [
        "Near",
        "Center",
        "Far"
      ],
      "default": "Near"
    },
    {
      "name": "VerticalSnapPointsAlignment",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Which edge of the viewport lines up with a vertical snap point.",
      "values": [
        "Near",
        "Center",
        "Far"
      ],
      "default": "Near"
    }
  ],
  "SelectableTextBlock": [
    {
      "name": "SelectionStart",
      "kind": "number",
      "category": "Text",
      "desc": "Index of the first selected character.",
      "default": "0"
    },
    {
      "name": "SelectionEnd",
      "kind": "number",
      "category": "Text",
      "desc": "Index just after the last selected character.",
      "default": "0"
    },
    {
      "name": "SelectionBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Brush that fills the selected text background."
    },
    {
      "name": "SelectionForegroundBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Brush used for the selected text itself."
    },
    {
      "name": "Background",
      "kind": "color",
      "category": "Brush",
      "desc": "Brush behind the text."
    },
    {
      "name": "Padding",
      "kind": "thickness",
      "category": "Layout",
      "desc": "Space between the control edge and the text.",
      "default": "0"
    },
    {
      "name": "FontFamily",
      "kind": "font",
      "category": "Text",
      "desc": "Font family name."
    },
    {
      "name": "FontStyle",
      "kind": "enum",
      "category": "Text",
      "desc": "Normal, italic or oblique text.",
      "values": [
        "Normal",
        "Italic",
        "Oblique"
      ],
      "default": "Normal"
    },
    {
      "name": "FontStretch",
      "kind": "enum",
      "category": "Text",
      "desc": "Width variant of the font.",
      "values": [
        "UltraCondensed",
        "ExtraCondensed",
        "Condensed",
        "SemiCondensed",
        "Normal",
        "SemiExpanded",
        "Expanded",
        "ExtraExpanded",
        "UltraExpanded"
      ],
      "default": "Normal"
    },
    {
      "name": "FontFeatures",
      "kind": "string",
      "category": "Text",
      "desc": "OpenType features, for example +smcp or -liga."
    },
    {
      "name": "BaselineOffset",
      "kind": "number",
      "category": "Text",
      "desc": "Vertical shift of the text baseline in pixels.",
      "default": "0"
    },
    {
      "name": "LineHeight",
      "kind": "number",
      "category": "Text",
      "desc": "Height of each line in pixels. NaN means automatic.",
      "default": "NaN"
    },
    {
      "name": "LineSpacing",
      "kind": "number",
      "category": "Text",
      "desc": "Extra space added between lines in pixels.",
      "default": "0"
    },
    {
      "name": "LetterSpacing",
      "kind": "number",
      "category": "Text",
      "desc": "Extra space between characters in pixels.",
      "default": "0"
    },
    {
      "name": "MaxLines",
      "kind": "number",
      "category": "Text",
      "desc": "Maximum number of lines shown. 0 means no limit.",
      "default": "0"
    },
    {
      "name": "TextDecorations",
      "kind": "enum", "values": ["Underline","Strikethrough","Overline","Baseline"],
      "category": "Text",
      "desc": "Line drawn through or under the text."
    }
  ],
  "Slider": [
    {
      "name": "SmallChange",
      "kind": "number",
      "category": "Behavior",
      "desc": "Amount the value changes for an arrow key press.",
      "default": "1"
    },
    {
      "name": "LargeChange",
      "kind": "number",
      "category": "Behavior",
      "desc": "Amount the value changes for a Page Up or Page Down key press or a click on the track.",
      "default": "10"
    },
    {
      "name": "Ticks",
      "kind": "string",
      "category": "Appearance",
      "desc": "Comma separated list of values at which tick marks are drawn, for example \"0,25,50,100\". Overrides TickFrequency."
    }
  ],
  "SplitButton": [
    {
      "name": "Command",
      "kind": "string",
      "category": "Behavior",
      "desc": "Command invoked when the primary part is clicked, e.g. {Binding SaveCommand}."
    },
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Parameter passed to Command when it is invoked."
    },
    {
      "name": "HotKey",
      "kind": "string",
      "category": "Behavior",
      "desc": "Keyboard shortcut that clicks the primary part, e.g. Ctrl+S."
    }
  ],
  "SplitView": [
    {
      "name": "UseLightDismissOverlayMode",
      "kind": "bool",
      "category": "Behavior",
      "desc": "When the pane is open in an overlay display mode, dims the content and closes the pane when the content is clicked.",
      "default": "False"
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the content inside the content area.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the content inside the content area.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    }
  ],
  "StackPanel": [
    {
      "name": "AreHorizontalSnapPointsRegular",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether horizontal scroll snap points are spaced evenly when the panel is inside a ScrollViewer.",
      "default": "False"
    },
    {
      "name": "AreVerticalSnapPointsRegular",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether vertical scroll snap points are spaced evenly when the panel is inside a ScrollViewer.",
      "default": "False"
    }
  ],
  "TabControl": [
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the selected page content inside the page area.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the selected page content inside the page area.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    },
    {
      "name": "SelectedItem",
      "kind": "string",
      "category": "Items",
      "desc": "The selected item. Usually a binding such as {Binding Current, Mode=TwoWay}."
    },
    {
      "name": "SelectedValue",
      "kind": "string",
      "category": "Items",
      "desc": "The value of the selected item, read through SelectedValueBinding."
    },
    {
      "name": "SelectedValueBinding",
      "kind": "string",
      "category": "Items",
      "desc": "Binding that picks the value of each item for SelectedValue."
    },
    {
      "name": "AutoScrollToSelectedItem",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether the selected tab is scrolled into view when selection changes.",
      "default": "True"
    },
    {
      "name": "IsTextSearchEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether typing a letter selects the tab whose text starts with it.",
      "default": "False"
    },
    {
      "name": "WrapSelection",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether arrow key navigation wraps from the last tab to the first.",
      "default": "False"
    },
    {
      "name": "ItemsSource",
      "kind": "string",
      "category": "Data",
      "desc": "Collection that generates the tabs, usually {Binding Items}."
    },
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that picks the header text from each generated item."
    }
  ],
  "TabItem": [
    {
      "name": "Icon",
      "kind": "string",
      "category": "Appearance",
      "desc": "Icon shown before the header text; set a string or glyph, or an image source."
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the tab page content inside the page area.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the tab page content inside the page area.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    },
    {
      "name": "BackgroundSizing",
      "kind": "enum",
      "category": "Appearance",
      "desc": "How far the background extends under the border.",
      "values": [
        "InnerBorderEdge",
        "OuterBorderEdge",
        "CenterBorder"
      ],
      "default": "CenterBorder"
    }
  ],
  "TextBlock": [
    {
      "name": "LetterSpacing",
      "kind": "number",
      "category": "Text",
      "desc": "Extra space in device independent pixels added after each character.",
      "default": "0"
    },
    {
      "name": "LineSpacing",
      "kind": "number",
      "category": "Text",
      "desc": "Extra space in pixels added between lines of text.",
      "default": "0"
    },
    {
      "name": "FontStretch",
      "kind": "enum",
      "category": "Text",
      "desc": "Width of the glyphs when the font has condensed or expanded faces.",
      "values": [
        "UltraCondensed",
        "ExtraCondensed",
        "Condensed",
        "SemiCondensed",
        "Normal",
        "SemiExpanded",
        "Expanded",
        "ExtraExpanded",
        "UltraExpanded"
      ],
      "default": "Normal"
    },
    {
      "name": "FontFeatures",
      "kind": "string",
      "category": "Text",
      "desc": "OpenType features to switch on or off, for example +smcp, -liga."
    },
    {
      "name": "FontVariations",
      "kind": "string",
      "category": "Text",
      "desc": "Variable font axis values, for example wght=650."
    },
    {
      "name": "BaselineOffset",
      "kind": "number",
      "category": "Text",
      "desc": "Vertical shift of the text baseline in pixels.",
      "default": "0"
    }
  ],
  "TextBox": [
    {
      "name": "SelectionBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Background colour of the selected text."
    },
    {
      "name": "SelectionForegroundBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Text colour of the selected text."
    },
    {
      "name": "CaretBrush",
      "kind": "color",
      "category": "Brush",
      "desc": "Colour of the blinking text caret."
    },
    {
      "name": "CaretBlinkInterval",
      "kind": "string",
      "category": "Behavior",
      "desc": "Time between caret blinks.",
      "default": "00:00:00.5000000"
    },
    {
      "name": "SelectionStart",
      "kind": "number",
      "category": "Behavior",
      "desc": "Index of the first selected character.",
      "default": "0"
    },
    {
      "name": "SelectionEnd",
      "kind": "number",
      "category": "Behavior",
      "desc": "Index after the last selected character.",
      "default": "0"
    },
    {
      "name": "IsInactiveSelectionHighlightEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Keeps the selection highlighted while the box is not focused.",
      "default": "True"
    },
    {
      "name": "ClearSelectionOnLostFocus",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Clears the selection when the box loses focus.",
      "default": "True"
    },
    {
      "name": "MaxLines",
      "kind": "number",
      "category": "Layout",
      "desc": "Maximum number of visible text lines, 0 means no limit.",
      "default": "0"
    },
    {
      "name": "MinLines",
      "kind": "number",
      "category": "Layout",
      "desc": "Minimum number of visible text lines, 0 means one.",
      "default": "0"
    },
    {
      "name": "LineHeight",
      "kind": "number",
      "category": "Text",
      "desc": "Height of each text line in device independent pixels.",
      "default": "NaN"
    },
    {
      "name": "InnerLeftContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the box at the left edge, usually an icon or short text."
    },
    {
      "name": "InnerRightContent",
      "kind": "string",
      "category": "Appearance",
      "desc": "Content shown inside the box at the right edge, for example a clear button."
    },
    {
      "name": "RevealPassword",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Shows the real text instead of the password character.",
      "default": "False"
    },
    {
      "name": "IsUndoEnabled",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Enables undo and redo of edits.",
      "default": "True"
    },
    {
      "name": "UndoLimit",
      "kind": "number",
      "category": "Behavior",
      "desc": "Number of undo steps kept.",
      "default": "10"
    }
  ],
  "TimePicker": [
    {
      "name": "UseSeconds",
      "kind": "bool",
      "category": "Appearance",
      "desc": "Shows a seconds segment in the picker and its flyout.",
      "default": "False"
    },
    {
      "name": "SecondIncrement",
      "kind": "number",
      "category": "Behavior",
      "desc": "Step between values in the seconds column of the flyout.",
      "default": "1"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the content inside the picker.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    }
  ],
  "ToggleButton": [
    {
      "name": "ClickMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Whether the button toggles when the pointer is released or as soon as it is pressed.",
      "values": [
        "Release",
        "Press"
      ],
      "default": "Release"
    },
    {
      "name": "Command",
      "kind": "string",
      "category": "Behavior",
      "desc": "Command invoked when the button is clicked, usually a binding such as {Binding SaveCommand}."
    },
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Value passed to Command when the button is clicked, such as {Binding Id} or a literal."
    },
    {
      "name": "HotKey",
      "kind": "string",
      "category": "Behavior",
      "desc": "Key gesture that clicks the button, for example Ctrl+B."
    },
    {
      "name": "IsDefault",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether the button is clicked when Enter is pressed in the window.",
      "default": "False"
    },
    {
      "name": "IsCancel",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Whether the button is clicked when Escape is pressed in the window.",
      "default": "False"
    }
  ],
  "ToggleSwitch": [
    {
      "name": "Content",
      "kind": "text",
      "category": "Appearance",
      "desc": "Header text shown above the switch."
    },
    {
      "name": "IsThreeState",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Allow an indeterminate state when toggled.",
      "default": "False"
    },
    {
      "name": "ClickMode",
      "kind": "enum",
      "category": "Behavior",
      "desc": "When the click and toggle happen: on release or on press.",
      "values": [
        "Release",
        "Press"
      ],
      "default": "Release"
    },
    {
      "name": "Command",
      "kind": "string",
      "category": "Behavior",
      "desc": "Command invoked when the switch is clicked, e.g. {Binding ToggleCommand}."
    },
    {
      "name": "CommandParameter",
      "kind": "string",
      "category": "Behavior",
      "desc": "Parameter passed to Command."
    },
    {
      "name": "HotKey",
      "kind": "string",
      "category": "Behavior",
      "desc": "Key gesture that toggles the switch, e.g. Ctrl+T."
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the header and on/off content inside the control.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the content inside the control.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    }
  ],
  "TreeView": [
    {
      "name": "AutoScrollToSelectedItem",
      "kind": "bool",
      "category": "Behavior",
      "desc": "Scrolls the tree so the selected item is brought into view.",
      "default": "True"
    },
    {
      "name": "SelectedItem",
      "kind": "string",
      "category": "Items",
      "desc": "The selected node or data item; usually a TwoWay binding such as {Binding Current, Mode=TwoWay}."
    },
    {
      "name": "SelectedItems",
      "kind": "string",
      "category": "Items",
      "desc": "The list of selected items, used with SelectionMode Multiple or Toggle; usually a binding."
    },
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Data",
      "desc": "Binding that picks the text shown for each data item when no ItemTemplate is set, for example {Binding Name}."
    },
    {
      "name": "ItemContainerTheme",
      "kind": "string",
      "category": "Appearance",
      "desc": "Control theme applied to each generated TreeViewItem, usually {StaticResource MyTreeItemTheme}."
    }
  ],
  "TreeViewItem": [
    {
      "name": "ItemsSource",
      "kind": "string",
      "category": "Items",
      "desc": "Binding or collection that supplies the child nodes of this node."
    },
    {
      "name": "DisplayMemberBinding",
      "kind": "string",
      "category": "Items",
      "desc": "Binding path used to read the text shown for each generated child node."
    }
  ],
  "UniformGrid": [
    {
      "name": "FirstColumn",
      "kind": "number",
      "category": "Layout",
      "desc": "Number of empty cells at the start of the first row.",
      "default": "0"
    },
    {
      "name": "RowSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Vertical space between rows.",
      "default": "0"
    },
    {
      "name": "ColumnSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Horizontal space between columns.",
      "default": "0"
    }
  ],
  "UserControl": [
    {
      "name": "Content",
      "kind": "text",
      "category": "Design",
      "desc": "The content of the control. A plain string is shown as text; for child elements use the element body instead."
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "How the content is placed horizontally inside the control.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "How the content is placed vertically inside the control.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    }
  ],
  "Window": [
    {
      "name": "WindowDecorations",
      "kind": "enum",
      "category": "Window Style",
      "desc": "How much system chrome the window has: none, a border only, or the full title bar and border.",
      "values": [
        "None",
        "BorderOnly",
        "Full"
      ],
      "default": "Full"
    },
    {
      "name": "ExtendClientAreaTitleBarHeightHint",
      "kind": "number",
      "category": "Window Style",
      "desc": "Height of the title bar area when the client area extends into the decorations; -1 uses the system height.",
      "default": "-1"
    },
    {
      "name": "ShowActivated",
      "kind": "bool",
      "category": "Window Style",
      "desc": "Whether the window takes focus when it is first shown.",
      "default": "True"
    },
    {
      "name": "ClosingBehavior",
      "kind": "enum",
      "category": "Behavior",
      "desc": "Whether closing the owner also closes its child windows.",
      "values": [
        "OwnerAndChildWindows",
        "OwnerWindowOnly"
      ],
      "default": "OwnerAndChildWindows"
    },
    {
      "name": "CanMinimize",
      "kind": "bool",
      "category": "Window Style",
      "desc": "Whether the user can minimize the window.",
      "default": "True"
    },
    {
      "name": "CanMaximize",
      "kind": "bool",
      "category": "Window Style",
      "desc": "Whether the user can maximize the window.",
      "default": "True"
    },
    {
      "name": "TransparencyLevelHint",
      "kind": "string",
      "category": "Window Style",
      "desc": "Comma separated list of preferred transparency levels (None, Transparent, Blur, AcrylicBlur, Mica)."
    },
    {
      "name": "TransparencyBackgroundFallback",
      "kind": "color",
      "category": "Brush",
      "desc": "Brush used when no requested transparency level is available.",
      "default": "White"
    },
    {
      "name": "RequestedThemeVariant",
      "kind": "enum", "values": ["Default","Light","Dark"],
      "category": "Appearance",
      "desc": "Forces the Light or Dark theme variant for this window.",
      "default": "Default"
    },
    {
      "name": "HorizontalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Horizontal alignment of the content inside the window.",
      "values": [
        "Stretch",
        "Left",
        "Center",
        "Right"
      ],
      "default": "Stretch"
    },
    {
      "name": "VerticalContentAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "Vertical alignment of the content inside the window.",
      "values": [
        "Stretch",
        "Top",
        "Center",
        "Bottom"
      ],
      "default": "Stretch"
    },
    {
      "name": "Content",
      "kind": "text",
      "category": "Behavior",
      "desc": "Direct content of the window, usually text."
    },
    {
      "name": "SystemBarColor",
      "kind": "color",
      "category": "Window Style",
      "desc": "Color of the system status and navigation bars on mobile (attached, TopLevel.SystemBarColor)."
    },
    {
      "name": "AutoSafeAreaPadding",
      "kind": "bool",
      "category": "Layout",
      "desc": "Whether the window pads its content to stay inside the safe area on mobile (attached, TopLevel.AutoSafeAreaPadding).",
      "default": "True"
    }
  ],
  "WrapPanel": [
    {
      "name": "ItemSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Space between items inside one line.",
      "default": "0"
    },
    {
      "name": "LineSpacing",
      "kind": "number",
      "category": "Layout",
      "desc": "Space between wrapped lines.",
      "default": "0"
    },
    {
      "name": "ItemsAlignment",
      "kind": "enum",
      "category": "Layout",
      "desc": "How items in each line share the leftover space along the main axis.",
      "values": [
        "Start",
        "Center",
        "End",
        "Justify",
        "Stretch",
        "StretchAll"
      ],
      "default": "Start"
    }
  ]
};

export const EXTRA_ATTACHED: Record<string, PropDef[]> = {
  "canvas": [
    {
      "name": "Canvas.Right",
      "kind": "number",
      "category": "Layout",
      "desc": "Distance from the right edge of the Canvas to the right edge of the control. Ignored when Canvas.Left is set.",
      "attached": true,
      "default": "NaN"
    },
    {
      "name": "Canvas.Bottom",
      "kind": "number",
      "category": "Layout",
      "desc": "Distance from the bottom edge of the Canvas to the bottom edge of the control. Ignored when Canvas.Top is set.",
      "attached": true,
      "default": "NaN"
    }
  ],
  "relative": [
    {
      "name": "RelativePanel.AlignLeftWithPanel",
      "kind": "bool",
      "category": "Layout",
      "desc": "Aligns the left edge of the control with the left edge of the panel.",
      "attached": true,
      "default": "False"
    },
    {
      "name": "RelativePanel.AlignRightWithPanel",
      "kind": "bool",
      "category": "Layout",
      "desc": "Aligns the right edge of the control with the right edge of the panel.",
      "attached": true,
      "default": "False"
    },
    {
      "name": "RelativePanel.AlignTopWithPanel",
      "kind": "bool",
      "category": "Layout",
      "desc": "Aligns the top edge of the control with the top edge of the panel.",
      "attached": true,
      "default": "False"
    },
    {
      "name": "RelativePanel.AlignBottomWithPanel",
      "kind": "bool",
      "category": "Layout",
      "desc": "Aligns the bottom edge of the control with the bottom edge of the panel.",
      "attached": true,
      "default": "False"
    },
    {
      "name": "RelativePanel.AlignHorizontalCenterWithPanel",
      "kind": "bool",
      "category": "Layout",
      "desc": "Centers the control horizontally in the panel.",
      "attached": true,
      "default": "False"
    },
    {
      "name": "RelativePanel.AlignVerticalCenterWithPanel",
      "kind": "bool",
      "category": "Layout",
      "desc": "Centers the control vertically in the panel.",
      "attached": true,
      "default": "False"
    },
    {
      "name": "RelativePanel.LeftOf",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control that this control is placed to the left of.",
      "attached": true
    },
    {
      "name": "RelativePanel.RightOf",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control that this control is placed to the right of.",
      "attached": true
    },
    {
      "name": "RelativePanel.Above",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control that this control is placed above.",
      "attached": true
    },
    {
      "name": "RelativePanel.Below",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control that this control is placed below.",
      "attached": true
    },
    {
      "name": "RelativePanel.AlignLeftWith",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control whose left edge this control aligns with.",
      "attached": true
    },
    {
      "name": "RelativePanel.AlignRightWith",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control whose right edge this control aligns with.",
      "attached": true
    },
    {
      "name": "RelativePanel.AlignTopWith",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control whose top edge this control aligns with.",
      "attached": true
    },
    {
      "name": "RelativePanel.AlignBottomWith",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control whose bottom edge this control aligns with.",
      "attached": true
    },
    {
      "name": "RelativePanel.AlignHorizontalCenterWith",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control this control is horizontally centered with.",
      "attached": true
    },
    {
      "name": "RelativePanel.AlignVerticalCenterWith",
      "kind": "string",
      "category": "Layout",
      "desc": "Name of the sibling control this control is vertically centered with.",
      "attached": true
    }
  ]
};
