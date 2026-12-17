const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { projectFolders, folderProblem, folderNamespace, ensureFolder } = require('../out/folders');

test('folders: listing, validation and namespaces', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avmk-fold-'));
  fs.mkdirSync(path.join(dir, 'Models', 'Navigation'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'bin', 'Debug'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.git'));
  assert.deepStrictEqual(projectFolders(dir), ['', 'Models', 'Models/Navigation']);
  assert.strictEqual(folderProblem(''), '');
  assert.strictEqual(folderProblem('Models/Navigation'), '');
  assert.ok(folderProblem('Models/../x') && folderProblem('9bad') && folderProblem('a b') && folderProblem('bin') && folderProblem('a/b/c/d/e/f/g'));
  assert.strictEqual(folderNamespace('Demo', ''), 'Demo');
  assert.strictEqual(folderNamespace('Demo', 'Models/Navigation'), 'Demo.Models.Navigation');
  assert.strictEqual(folderNamespace('Demo', 'Data-Items'), 'Demo.Data_Items');
  const made = ensureFolder(dir, 'Views/Pages');
  assert.ok(made && fs.existsSync(path.join(dir, 'Views', 'Pages')));
  assert.strictEqual(ensureFolder(dir, '../outside'), undefined);
});
