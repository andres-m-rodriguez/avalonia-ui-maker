// The properties added from the per control review: offered by the catalog and drawn on the canvas.
const test = require('node:test');
const assert = require('node:assert');
const { boot } = require('./designerHarness');
const catalog = require('../out/axaml/catalog');

const names = (tag) => catalog.propsFor(tag).map((p) => p.name);

test('the catalog offers the reviewed properties, once each, with valid kinds', () => {
  const KINDS = new Set(['string', 'number', 'bool', 'tristate', 'enum', 'color', 'thickness', 'corner', 'font', 'image', 'text']);
  for (const d of catalog.CONTROLS) {
    const ps = catalog.propsFor(d.tag);
    const seen = new Set();
    for (const p of ps) {
      assert.ok(!seen.has(p.name), d.tag + ' lists ' + p.name + ' twice');
      seen.add(p.name);
      assert.ok(KINDS.has(p.kind), d.tag + '.' + p.name + ' kind ' + p.kind);
      if (p.kind === 'enum') assert.ok(p.values && p.values.length, d.tag + '.' + p.name + ' has values');
      assert.ok(!/\u2014|\u2013/.test(p.desc), d.tag + '.' + p.name + ' description has no dash punctuation');
    }
  }
  assert.ok(names('Grid').includes('RowSpacing'));
  assert.ok(names('WrapPanel').includes('ItemSpacing'));
  assert.ok(names('TextBox').includes('CaretBrush'));
  assert.ok(names('Window').includes('RequestedThemeVariant'));
  assert.ok(names('Button').includes('FlowDirection'), 'shared properties reach every control');
  assert.ok(names('TextBlock').includes('LetterSpacing'));
  assert.ok(!names('TextBox').includes('Watermark'), 'Avalonia 12 names only');
});

test('Canvas.Right and Canvas.Bottom are offered to Canvas children and pin them', () => {
  const h = boot();
  h.doc('<Window><Canvas><Border Canvas.Right="10" Canvas.Bottom="20" Width="30" Height="30"/><Border Canvas.Left="5" Canvas.Right="10" Width="30" Height="30"/></Canvas></Window>');
  const [a, b] = h.$$('.t-Border');
  assert.strictEqual(a.style.right, '10px');
  assert.strictEqual(a.style.bottom, '20px');
  assert.strictEqual(b.style.left, '5px', 'Left wins over Right');
  assert.strictEqual(b.style.right, '');
});

test('panel spacing: Grid, WrapPanel, UniformGrid and DockPanel', () => {
  const h = boot();
  h.doc('<Window><StackPanel><Grid RowSpacing="4" ColumnSpacing="8"/><WrapPanel ItemSpacing="6" LineSpacing="3" ItemsAlignment="Center"><Button/></WrapPanel><UniformGrid Columns="3" FirstColumn="2" ColumnSpacing="5"><Button/><Button/></UniformGrid><DockPanel HorizontalSpacing="7"><Button DockPanel.Dock="Left"/><Button/></DockPanel></StackPanel></Window>');
  const g = h.$('.t-Grid');
  assert.strictEqual(g.style.rowGap, '4px');
  assert.strictEqual(g.style.columnGap, '8px');
  const w = h.$('.t-WrapPanel');
  assert.strictEqual(w.style.columnGap, '6px');
  assert.strictEqual(w.style.rowGap, '3px');
  assert.strictEqual(w.style.justifyContent, 'center');
  const u = h.$('.t-UniformGrid');
  assert.strictEqual(u.style.columnGap, '5px');
  assert.strictEqual(u.querySelector('.t-Button').style.gridColumnStart, '3');
  assert.strictEqual(h.$('.t-DockPanel').style.gap, '7px');
});

test('shared properties: FlowDirection, RenderTransform, Effect and text spacing', () => {
  const h = boot();
  h.doc('<Window><StackPanel><Border FlowDirection="RightToLeft" RenderTransform="rotate(15) translate(10, 0)" RenderTransformOrigin="0,0" Effect="blur(4)"/><TextBlock Text="Hi" LetterSpacing="2" FontStretch="Condensed" TextDecorations="Underline Strikethrough" FontFeatures="+smcp, -liga" LineHeight="20" LineSpacing="4" MaxLines="2"/></StackPanel></Window>');
  const b = h.$('.t-Border');
  assert.strictEqual(b.style.direction, 'rtl');
  assert.strictEqual(b.style.transform, 'rotate(15deg) translate(10px, 0px)');
  assert.strictEqual(b.style.transformOrigin, '0px 0px');
  assert.strictEqual(b.style.filter, 'blur(4px)');
  const t = h.$('.t-TextBlock');
  assert.strictEqual(t.style.letterSpacing, '2px');
  assert.strictEqual(t.style.lineHeight, '24px');
  assert.strictEqual(t.style.textDecorationLine, 'underline line-through');
  assert.strictEqual(t.style.fontFeatureSettings, '"smcp" 1, "liga" 0');
  const d = h.d;
  assert.strictEqual(d.transformCss('scale(1.2) bogus(3)'), 'scale(1.2)');
  assert.match(d.effectCss('drop-shadow(0 4 8 #FF0000)'), /^drop-shadow\(0px 4px 8px .+\)$/);
  assert.strictEqual(d.effectCss('nonsense'), '');
});

test('text inputs: selection, inner content, reveal password, floating placeholder, mask', () => {
  const h = boot();
  h.doc('<Window><StackPanel><TextBox Text="Hello world" SelectionStart="0" SelectionEnd="5" SelectionBrush="#00FF00"/><TextBox Text="secret" PasswordChar="*" RevealPassword="True" InnerLeftContent="$" InnerRightContent="kg"/><TextBox Text="Ann" PlaceholderText="Name" UseFloatingPlaceholder="True"/><MaskedTextBox Mask="(000) 000-0000"/></StackPanel></Window>');
  const [sel, pw, fl] = h.$$('.t-TextBox');
  assert.strictEqual(sel.querySelector('.sel-range').textContent, 'Hello');
  assert.strictEqual(pw.querySelector('.inp-text').textContent, 'secret', 'RevealPassword shows the text');
  assert.deepStrictEqual([...pw.querySelectorAll('.inp-inner')].map((x) => x.textContent), ['$', 'kg']);
  assert.strictEqual(fl.querySelector('.float-ph').textContent, 'Name');
  assert.strictEqual(h.$('.t-MaskedTextBox .inp-text').textContent, '(___) ___-____');
});

test('NumericUpDown spinner on the left, editable ComboBox text', () => {
  const h = boot();
  h.doc('<Window><StackPanel><NumericUpDown Value="3" ButtonSpinnerLocation="Left"/><ComboBox IsEditable="True" Text="Typed"/></StackPanel></Window>');
  const nud = h.$('.t-NumericUpDown');
  assert.ok(nud.firstElementChild.classList.contains('spin'));
  assert.strictEqual(h.$('.t-ComboBox .inp-text').textContent, 'Typed');
});

test('Calendar draws the month, first day of week, week numbers and the selected day', () => {
  const h = boot();
  h.doc('<Window><Calendar SelectedDate="2024-05-17" FirstDayOfWeek="Monday" IsWeekNumberVisible="True" DisplayDateStart="2024-05-10"/></Window>');
  const c = h.$('.t-Calendar');
  assert.strictEqual(c.querySelector('.cal-head').textContent, 'May 2024');
  assert.strictEqual(c.querySelector('.cal-dow:not(.cal-wk)').textContent, 'Mo');
  assert.strictEqual(c.querySelector('.cal-day.sel').textContent, '17');
  assert.ok(c.querySelector('.cal-wk:not(.cal-dow)'));
  assert.ok(c.querySelectorAll('.cal-day.blackout').length >= 9, 'days before DisplayDateStart are blacked out');
});

test('pickers: formats and segments', () => {
  const h = boot();
  h.doc('<Window><StackPanel><CalendarDatePicker SelectedDate="2024-05-17" SelectedDateFormat="Long"/><TimePicker SelectedTime="14:05:09" UseSeconds="True" ClockIdentifier="24HourClock"/><DatePicker SelectedDate="2024-05-17" MonthFormat="MMM"/></StackPanel></Window>');
  assert.strictEqual(h.$('.t-CalendarDatePicker .inp-text').textContent, 'Friday, May 17, 2024');
  assert.deepStrictEqual([...h.$$('.t-TimePicker .seg')].map((s) => s.textContent), ['14', '05', '09']);
  assert.deepStrictEqual([...h.$$('.t-DatePicker .seg')].map((s) => s.textContent), ['May', '17', '2024']);
});

test('shapes: a dashed stroke is drawn in SVG with dash lengths in stroke widths', () => {
  const h = boot();
  h.doc('<Window><StackPanel><Rectangle Width="40" Height="20" Stroke="Red" StrokeThickness="2" StrokeDashArray="2,1" StrokeLineCap="Round"/><Line StartPoint="0,0" EndPoint="40,0" Stroke="Blue" StrokeThickness="3" StrokeDashArray="1 1"/></StackPanel></Window>');
  const r = h.$('.t-Rectangle rect');
  assert.strictEqual(r.getAttribute('stroke-dasharray'), '4 2');
  assert.strictEqual(r.getAttribute('stroke-linecap'), 'round');
  assert.strictEqual(h.$('.t-Line line').getAttribute('stroke-dasharray'), '3 3');
});

test('progress text format, toggle switch header, window title bar buttons and theme', () => {
  const h = boot();
  h.doc('<Window CanMinimize="False" RequestedThemeVariant="Dark"><StackPanel><ProgressBar Value="25" Maximum="50" ShowProgressText="True" ProgressTextFormat="{}{0} of {3}"/><ToggleSwitch Content="Wi-Fi"/></StackPanel></Window>');
  assert.strictEqual(h.$('.ptext').textContent, '25 of 50');
  assert.strictEqual(h.$('.ts-header').textContent, 'Wi-Fi');
  assert.ok(h.$('.tbtn.off'), 'minimize is dimmed');
  assert.ok(h.$('.win.theme-dark'));
});

test('content alignment places a child that keeps the default alignment', () => {
  const h = boot();
  h.doc('<UserControl HorizontalContentAlignment="Center" VerticalContentAlignment="Bottom"><Border Height="10"/></UserControl>');
  const b = h.$('.t-Border');
  assert.strictEqual(b.style.justifySelf, 'center');
  assert.strictEqual(b.style.alignSelf, 'end');
});
