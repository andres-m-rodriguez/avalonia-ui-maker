const test = require('node:test');
const assert = require('node:assert');
const { setResourceValue } = require('../out/axaml/classStudio');

const APP = `<Application xmlns="https://github.com/avaloniaui" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">
    <Application.Resources>
        <ResourceDictionary>
            <ResourceDictionary.ThemeDictionaries>
                <ResourceDictionary x:Key="Light">
                    <Color x:Key="PrimaryBackground">#FFF</Color>
                </ResourceDictionary>
                <ResourceDictionary x:Key="Dark">
                    <Color x:Key="PrimaryBackground">#191919</Color>
                </ResourceDictionary>
            </ResourceDictionary.ThemeDictionaries>
            <Color x:Key="PrimaryColor">#c6613f</Color>
            <SolidColorBrush x:Key="AccentBrush" Color="#FF0000" />
            <CornerRadius x:Key="Radius">8</CornerRadius>
            <x:Double x:Key="TitleSize">20</x:Double>
            <LinearGradientBrush x:Key="Fade" />
        </ResourceDictionary>
    </Application.Resources>
</Application>`;

test('setResourceValue changes a resource in place: plain or one theme, by its element type', () => {
  let r = setResourceValue(APP, 'PrimaryColor', '#2F6FED');
  assert.match(r.text, /<Color x:Key="PrimaryColor">#2F6FED<\/Color>/);
  r = setResourceValue(APP, 'PrimaryBackground', '#202020', 'Dark');
  assert.match(r.text, /<Color x:Key="PrimaryBackground">#202020<\/Color>/);
  assert.match(r.text, /<Color x:Key="PrimaryBackground">#FFF<\/Color>/, 'the Light value stays');
  r = setResourceValue(APP, 'AccentBrush', '#00FF00');
  assert.match(r.text, /<SolidColorBrush x:Key="AccentBrush" Color="#00FF00" \/>/);
  assert.match(setResourceValue(APP, 'Radius', '12').text, /<CornerRadius x:Key="Radius">12<\/CornerRadius>/);
  assert.match(setResourceValue(APP, 'TitleSize', '24').text, /<x:Double x:Key="TitleSize">24<\/x:Double>/);
  assert.ok(setResourceValue(APP, 'TitleSize', 'big').error);
  assert.ok(setResourceValue(APP, 'PrimaryColor', 'not a colour!').error);
  assert.ok(setResourceValue(APP, 'Fade', '#000').error, 'a gradient is edited in the file');
  assert.ok(setResourceValue(APP, 'Missing', '#000').error);
  assert.ok(setResourceValue(APP, 'PrimaryColor', '#000', 'Dark').error, 'no Dark value of a plain colour');
});
