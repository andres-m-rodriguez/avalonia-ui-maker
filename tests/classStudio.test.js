const test = require('node:test');
const assert = require('node:assert');
const { setRuleTransitions, setRuleAnimation, readRuleMotion, setBrushTone, readBrushTones } = require('../out/axaml/classStudio');
const { addResourceToApp, removeResource } = require('../out/axaml/resources');
const { parseAxaml, localName, getAttr } = require('../out/axaml/parser');

const APP = `<Application xmlns="https://github.com/avaloniaui"
             xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
             x:Class="Demo.App">
    <Application.Styles>
        <FluentTheme />
        <Style Selector="Button.primary">
            <Setter Property="Background" Value="#2F6FED" />
        </Style>
    </Application.Styles>
</Application>`;

const styleOf = (text, sel) => {
  let hit;
  const walk = (n) => { if (localName(n.name) === 'Style' && getAttr(n, 'Selector') && getAttr(n, 'Selector').value === sel) hit = n; n.children.forEach(walk); };
  walk(parseAxaml(text).root);
  return hit;
};

test('transitions are written as one setter on the class rule and read back', () => {
  const r = setRuleTransitions(APP, 'Button.primary', [{ property: 'Background', ms: 200, easing: 'CubicEaseOut' }, { property: 'RenderTransform', ms: 150, easing: 'BackEaseOut' }]);
  assert.ok(r.text, r.error);
  assert.ok(r.text.includes('<BrushTransition Property="Background" Duration="0:0:0.20" Easing="CubicEaseOut" />'), r.text);
  assert.ok(r.text.includes('<TransformOperationsTransition Property="RenderTransform" Duration="0:0:0.15" Easing="BackEaseOut" />'));
  assert.deepStrictEqual(readRuleMotion(styleOf(r.text, 'Button.primary')).transitions, [
    { property: 'Background', ms: 200, easing: 'CubicEaseOut' }, { property: 'RenderTransform', ms: 150, easing: 'BackEaseOut' }]);
  // writing again replaces, it does not stack
  const again = setRuleTransitions(r.text, 'Button.primary', [{ property: 'Opacity', ms: 300, easing: 'LinearEasing' }]);
  assert.strictEqual(again.text.split('Property="Transitions"').length - 1, 1);
  assert.ok(again.text.includes('<DoubleTransition Property="Opacity"') && !again.text.includes('BrushTransition'));
  // an empty list takes the setter out and leaves the other setters
  const none = setRuleTransitions(again.text, 'Button.primary', []);
  assert.ok(!none.text.includes('Transitions'));
  assert.ok(none.text.includes('Property="Background" Value="#2F6FED"'));
});

test('transitions refuse a property or easing that does not exist, and a rule that is missing', () => {
  assert.ok(setRuleTransitions(APP, 'Button.primary', [{ property: 'Width', ms: 100, easing: 'LinearEasing' }]).error);
  assert.ok(setRuleTransitions(APP, 'Button.primary', [{ property: 'Opacity', ms: 100, easing: 'Wobble' }]).error);
  assert.ok(setRuleTransitions(APP, 'Button.nothing', [{ property: 'Opacity', ms: 100, easing: 'LinearEasing' }]).error);
  assert.strictEqual(setRuleTransitions(APP, 'Button.nothing', []).text, APP);
});

test('an animation preset is written under the class rule, found again, changed and removed', () => {
  const r = setRuleAnimation(APP, 'Button.primary', { preset: 'pulse', ms: 600, iter: 1 });
  assert.ok(r.text, r.error);
  assert.ok(r.text.includes('<Style.Animations>') && r.text.includes('<Animation Duration="0:0:0.60" IterationCount="1">'));
  assert.ok(r.text.includes('<KeyFrame Cue="50%">') && r.text.includes('scale(1.14)'));
  assert.deepStrictEqual(readRuleMotion(styleOf(r.text, 'Button.primary')).animation, { preset: 'pulse', ms: 600, iter: 1 });
  const shake = setRuleAnimation(r.text, 'Button.primary', { preset: 'shake', ms: 400, iter: 0 });
  assert.strictEqual(shake.text.split('<Style.Animations>').length - 1, 1);
  assert.ok(shake.text.includes('IterationCount="Infinite"'));
  assert.deepStrictEqual(readRuleMotion(styleOf(shake.text, 'Button.primary')).animation, { preset: 'shake', ms: 400, iter: 0 });
  const gone = setRuleAnimation(shake.text, 'Button.primary', null);
  assert.ok(!gone.text.includes('Animation'));
  assert.ok(setRuleAnimation(APP, 'Button.primary', { preset: 'wiggle', ms: 600, iter: 1 }).error);
  // an animation the user wrote by hand is reported as custom
  const hand = APP.replace('</Style>', '<Style.Animations><Animation Duration="0:0:1"><KeyFrame Cue="0%"><Setter Property="Opacity" Value="0.1" /></KeyFrame></Animation></Style.Animations></Style>');
  assert.strictEqual(readRuleMotion(styleOf(hand, 'Button.primary')).animation.preset, 'custom');
});

test('the result of both edits is still valid AXAML', () => {
  let t = setRuleTransitions(APP, 'Button.primary', [{ property: 'Background', ms: 200, easing: 'CubicEaseOut' }]).text;
  t = setRuleAnimation(t, 'Button.primary', { preset: 'slide', ms: 500, iter: 2 }).text;
  assert.deepStrictEqual(parseAxaml(t).errors, []);
});

const withTones = () => {
  let t = addResourceToApp(APP, { kind: 'brush', key: 'PrimaryBackground', value: '#2F6FED', theme: 'Light' }).text;
  t = addResourceToApp(t, { kind: 'brush', key: 'PrimaryBackground', value: '#6C9BFF', theme: 'Dark' }).text;
  return t;
};

test('a tone of a themed brush changes in place, and both are read back', () => {
  const t = withTones();
  assert.deepStrictEqual(readBrushTones(t, 'PrimaryBackground'), { light: '#2F6FED', dark: '#6C9BFF' });
  const r = setBrushTone(t, 'PrimaryBackground', 'Dark', '#112233');
  assert.ok(r.text, r.error);
  assert.deepStrictEqual(readBrushTones(r.text, 'PrimaryBackground'), { light: '#2F6FED', dark: '#112233' });
  assert.strictEqual(r.text.split('x:Key="PrimaryBackground"').length - 1, 2, 'still one entry per theme');
  assert.ok(setBrushTone(t, 'PrimaryBackground', 'Light', 'blue').error);
});

test('a tone that is missing is added, and a plain brush is split into Light and Dark', () => {
  const lightOnly = addResourceToApp(APP, { kind: 'brush', key: 'Accent', value: '#336699', theme: 'Light' }).text;
  const r = setBrushTone(lightOnly, 'Accent', 'Dark', '#99BBDD');
  assert.deepStrictEqual(readBrushTones(r.text, 'Accent'), { light: '#336699', dark: '#99BBDD' });
  const plain = addResourceToApp(APP, { kind: 'brush', key: 'Plain', value: '#445566' }).text;
  const s = setBrushTone(plain, 'Plain', 'Dark', '#AABBCC');
  assert.ok(s.text, s.error);
  assert.deepStrictEqual(readBrushTones(s.text, 'Plain'), { light: '#445566', dark: '#AABBCC' });
  assert.strictEqual(removeResource(s.text, 'Plain').removed, 2);
  assert.deepStrictEqual(parseAxaml(s.text).errors, []);
});

test('easing a Background also eases it on the theme part a hover colour is painted on, and not for a bare class', () => {
  const { setClassTransitions } = require('../out/axaml/classStudio');
  const { editStyleRule, setBareLook } = require('../out/axaml/resources');
  let app = '<Application xmlns="https://github.com/avaloniaui">\n  <Application.Styles>\n    <Style Selector="Button.icon">\n      <Setter Property="Background" Value="Transparent" />\n    </Style>\n  </Application.Styles>\n</Application>\n';
  app = editStyleRule(app, 'Button.icon:pointerover', 'Background', '#14FFFFFF').text;
  assert.match(app, /Button\.icon:pointerover \/template\/ ContentPresenter#PART_ContentPresenter/, 'the theme part gets the hover colour');
  const rows = [{ property: 'Background', ms: 150, easing: 'CubicEaseOut' }];
  const out = setClassTransitions(app, 'Button.icon', rows).text;
  assert.match(out, /Selector="Button\.icon">[\s\S]*?BrushTransition Property="Background" Duration="0:0:0.15"/);
  assert.match(out, /Selector="Button\.icon \/template\/ ContentPresenter#PART_ContentPresenter">[\s\S]*?BrushTransition Property="Background"/, 'and on the part, without the state');
  // removing the rows takes them off both
  const none = setClassTransitions(out, 'Button.icon', []).text;
  assert.ok(!/BrushTransition/.test(none));
  // a class with the look removed paints its own Background: no part rule
  const bare = setBareLook(app.replace(/\s*<Style Selector="Button\.icon:pointerover \/template\/[\s\S]*?<\/Style>/, ''), 'Button.icon', true).text;
  const b = setClassTransitions(bare, 'Button.icon', rows).text;
  assert.ok(!/Button\.icon \/template\/ ContentPresenter#PART_ContentPresenter"/.test(b));
  assert.match(b, /BrushTransition Property="Background"/);
});
