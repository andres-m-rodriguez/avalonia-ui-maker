const test = require('node:test');
const assert = require('node:assert');
const { parseFontList } = require('../out/systemFonts');

test('parseFontList takes the first family of each line, once, without styles or hidden fonts', () => {
  assert.deepStrictEqual(parseFontList('Arial,Arial Narrow\r\nArial:style=Bold\n\n.SF NS\nsegoe ui\nSegoe UI\nCascadia Code'), ['Arial', 'Cascadia Code', 'segoe ui']);
  assert.deepStrictEqual(parseFontList(''), []);
});
