const test = require('node:test');
const assert = require('node:assert');
const { makeReactive } = require('../out/axaml/reactive');

const SRC = `using Avalonia.Controls;

namespace AvaloniaTest;

public partial class MainWindow : Window
{
    public string CounterText { get; set; } = $"Clicked 0";
    public int Counter { get; set; } = 0;
    public MainWindow()
    {
        InitializeComponent();
    }

    private void Button_Click2(object? sender, Avalonia.Interactivity.RoutedEventArgs e)
    {
        Counter++;
        CounterText = $"Clicked {Counter}";
    }
}
`;

test('makeReactive turns the window property into a notifying one and sets DataContext', () => {
  const r = makeReactive(SRC, 'MainWindow', 'CounterText', { setDataContext: true, nullable: true });
  assert.ok(r.changed);
  assert.deepStrictEqual(r.notes, []);
  const t = r.text;
  assert.match(t, /using System\.ComponentModel;/);
  assert.match(t, /using System\.Runtime\.CompilerServices;/);
  assert.match(t, /public partial class MainWindow : Window, INotifyPropertyChanged/);
  assert.match(t, /private string _counterText = \$"Clicked 0";/);
  assert.match(t, /get => _counterText;/);
  assert.match(t, /NotifyPropertyChanged\(nameof\(CounterText\)\);/);
  // AvaloniaObject already declares PropertyChanged, so the view implements the interface explicitly instead of hiding it
  assert.match(t, /private PropertyChangedEventHandler\? _propertyChanged;/);
  assert.match(t, /event PropertyChangedEventHandler\? INotifyPropertyChanged\.PropertyChanged\r?\n\s*\{/);
  assert.match(t, /add => _propertyChanged \+= value;/);
  assert.match(t, /=> _propertyChanged\?\.Invoke\(this, new PropertyChangedEventArgs\(propertyName\)\);/);
  assert.ok(!/\bnew event\b/.test(t), "no hiding event");
  assert.ok(!/public event PropertyChangedEventHandler/.test(t), "no public event on a view");
  assert.match(t, /InitializeComponent\(\);\n        DataContext = this;/);
  assert.ok(t.includes('public int Counter { get; set; } = 0;'), 'other properties untouched');
});

test('makeReactive is idempotent', () => {
  const a = makeReactive(SRC, 'MainWindow', 'CounterText', { setDataContext: true, nullable: true }).text;
  const b = makeReactive(a, 'MainWindow', 'CounterText', { setDataContext: true, nullable: true });
  assert.strictEqual(b.changed, false);
  assert.deepStrictEqual(b.notes, [], "an already notifying property is not reported as a problem");
});

test('a second property reuses the plumbing and DataContext', () => {
  const a = makeReactive(SRC, 'MainWindow', 'CounterText', { setDataContext: true, nullable: true }).text;
  const b = makeReactive(a, 'MainWindow', 'Counter', { setDataContext: true, nullable: true }).text;
  assert.strictEqual((b.match(/Window, INotifyPropertyChanged/g) || []).length, 1);
  assert.strictEqual((b.match(/DataContext = this;/g) || []).length, 1);
  assert.strictEqual((b.match(/event PropertyChangedEventHandler/g) || []).length, 1);
  assert.match(b, /NotifyPropertyChanged\(nameof\(Counter\)\);/);
});

test('toolkit and unknown base classes', () => {
  const tk = `public partial class Vm : ObservableObject\n{\n    public string Title { get; set; } = "";\n}\n`;
  const r = makeReactive(tk, 'Vm', 'Title', { setDataContext: false, nullable: true });
  assert.match(r.text, /set => SetProperty\(ref _title, value\);/);
  assert.ok(!/INotifyPropertyChanged/.test(r.text));
  const unk = `public class Vm : ViewModelBase\n{\n    public string Title { get; set; } = "";\n}\n`;
  const u = makeReactive(unk, 'Vm', 'Title', { setDataContext: false, nullable: true });
  assert.strictEqual(u.changed, false);
  assert.match(u.notes[0], /derives from ViewModelBase/);
});

test('plain class without base, CRLF and private setter', () => {
  const s = 'public class Vm\r\n{\r\n    public string Name { get; private set; } = "a";\r\n}\r\n';
  const r = makeReactive(s, 'Vm', 'Name', { setDataContext: false, nullable: false });
  assert.match(r.text, /public class Vm : INotifyPropertyChanged/);
  assert.match(r.text, /private set\r\n/);
  assert.match(r.text, /event PropertyChangedEventHandler PropertyChanged;/);
  assert.ok(!/\r?\n/.test(r.text.replace(/\r\n/g, '')), 'consistent CRLF');
  assert.strictEqual(makeReactive(s, 'Nope', 'Name', { setDataContext: false, nullable: true }), null);
});

test('a plain class gets a public event and no hiding keyword', () => {
  const s = 'public class Vm\n{\n    public string Name { get; set; } = "";\n}\n';
  const r = makeReactive(s, 'Vm', 'Name', { setDataContext: false, nullable: true });
  assert.match(r.text, /public event PropertyChangedEventHandler\? PropertyChanged;/);
  assert.ok(!/\bnew event\b/.test(r.text));
  assert.ok(!/_propertyChanged/.test(r.text), 'no explicit plumbing for a plain class');
});

test('a control base gets explicit plumbing without nullable annotations when nullable is off', () => {
  const s = 'public partial class W : UserControl\n{\n    public string Name { get; set; } = "";\n}\n';
  const r = makeReactive(s, 'W', 'Name', { setDataContext: false, nullable: false });
  assert.match(r.text, /private PropertyChangedEventHandler _propertyChanged;/);
  assert.match(r.text, /event PropertyChangedEventHandler INotifyPropertyChanged\.PropertyChanged/);
  assert.ok(!/\?/.test(r.text.split('\n').filter((l) => /PropertyChangedEventHandler/.test(l)).join('\n')), 'no ? on the handler types');
});

test('binding a property that addProperty already made notifying still sets DataContext', () => {
  const s = `using Avalonia.Controls;

namespace AvaloniaSample;

public partial class NewWindow : Window, INotifyPropertyChanged
{
    public NewWindow()
    {
        InitializeComponent();
    }

    private string _heading = "";

    public string Heading
    {
        get => _heading;
        set
        {
            if (Equals(_heading, value)) return;
            _heading = value;
            NotifyPropertyChanged(nameof(Heading));
        }
    }

    private PropertyChangedEventHandler? _propertyChanged;

    event PropertyChangedEventHandler? INotifyPropertyChanged.PropertyChanged
    {
        add => _propertyChanged += value;
        remove => _propertyChanged -= value;
    }

    protected void NotifyPropertyChanged([CallerMemberName] string? propertyName = null)
        => _propertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
}
`;
  const r = makeReactive(s, 'NewWindow', 'Heading', { setDataContext: true, nullable: true });
  assert.deepStrictEqual(r.notes, []);
  assert.match(r.text, /InitializeComponent\(\);\n        DataContext = this;/);
  assert.strictEqual(r.text.match(/DataContext = this;/g).length, 1);
  assert.strictEqual(makeReactive(r.text, 'NewWindow', 'Heading', { setDataContext: true, nullable: true }).changed, false);
});
