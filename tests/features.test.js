// src/Features: one folder per feature, with its webview Pages and Components (intentions.md, "Features").
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const FEATURES = path.join(__dirname, '..', 'src', 'Features');
const uiFiles = [];
for (const feature of fs.readdirSync(FEATURES)) {
  for (const kind of ['Pages', 'Components']) {
    // the Components feature (Create component) keeps its components in its own folder, not Components/Components
    const dir = feature === 'Components' && kind === 'Components' ? path.join(FEATURES, feature) : path.join(FEATURES, feature, kind);
    // a Backend folder beside them is host code (Features/<Feature>/Backend)
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, f)).isFile()) uiFiles.push({ feature, kind, file: f, full: path.join(dir, f) });
  }
}

test('features: Pages and Components hold one TypeScript file per page or component, named after it', () => {
  assert.ok(uiFiles.length > 0);
  for (const u of uiFiles) {
    assert.match(u.file, /^[A-Z]\w*\.ts$/, `${u.feature}/${u.kind}/${u.file} is a PascalCase .ts file`);
    const name = u.file.slice(0, -3);
    const src = fs.readFileSync(u.full, 'utf8');
    assert.match(src, new RegExp(`export function ${name}\\(`), `${u.feature}/${u.kind}/${u.file} exports ${name}`);
    if (u.kind === 'Pages') assert.ok(name.endsWith('Page'), `${name} in Pages ends with Page`);
    // webview code reaches the outside only through the kit and the protocol, never VS Code or Node
    assert.ok(!/from 'vscode'|require\(|from '(fs|path)'/.test(src), `${u.feature}/${u.kind}/${u.file} has no host imports`);
  }
});

test('features: the Components feature has no nested Components folder', () => {
  assert.ok(!fs.existsSync(path.join(FEATURES, 'Components', 'Components')));
  assert.ok(uiFiles.some((u) => u.feature === 'Components' && u.file === 'ComponentBar.ts'));
});

test('features: no feature named Sidebar (the activity bar view was removed)', () => {
  assert.ok(!fs.existsSync(path.join(FEATURES, 'Sidebar')));
});
