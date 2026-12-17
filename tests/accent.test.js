// The Windows accent color: parsing the registry value and applying it in the designer.
const test = require('node:test');
const assert = require('node:assert');
const { parseAccentDword, windowsAccent } = require('../out/accent');

test('parses the Windows accent DWORD (stored as AABBGGRR) into a hex color', () => {
  assert.strictEqual(parseAccentDword('    AccentColor    REG_DWORD    0xffc14da9\r\n'), '#a94dc1');
  assert.strictEqual(parseAccentDword('    AccentColor    REG_DWORD    0xffd47800'), '#0078d4');
});

test('returns undefined when the output has no DWORD', () => {
  assert.strictEqual(parseAccentDword('ERROR: The system was unable to find the specified registry key'), undefined);
});

test('the accent is only read on Windows', () => {
  assert.strictEqual(windowsAccent('linux'), undefined);
  assert.strictEqual(windowsAccent('darwin'), undefined);
});
