// Launches an isolated VS Code (own user-data and extensions dirs, all other extensions disabled)
// with this extension loaded, against a temporary copy of a sample Avalonia project.
const path = require('path');
const fs = require('fs');
const os = require('os');
const { runTests } = require('@vscode/test-electron');

function copyDir(src, dst, skip) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d, skip);
    else fs.copyFileSync(s, d);
  }
}

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const sample = process.env.AVMK_SAMPLE || path.resolve(root, '..', 'AvaloniaTest');
  const exe = process.env.AVMK_CODE; // optional: use an installed VS Code instead of downloading a portable one
  if (!fs.existsSync(path.join(sample, 'AvaloniaTest.csproj'))) throw new Error('Sample project not found at ' + sample);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avmk-'));
  const ws = path.join(tmp, 'ws');
  copyDir(sample, path.join(ws, 'AvaloniaTest'), new Set(['bin', 'obj']));
  console.log('workspace:', ws);
  try {
    await runTests({
      ...(exe ? { vscodeExecutablePath: exe } : { version: process.env.AVMK_VSCODE_VERSION || 'stable', cachePath: path.join(root, '.vscode-test') }),
      extensionDevelopmentPath: root,
      extensionTestsPath: path.join(__dirname, 'suite.js'),
      extensionTestsEnv: { AVMK_WS: ws },
      launchArgs: [ws, '--user-data-dir', path.join(tmp, 'ud'), '--extensions-dir', path.join(tmp, 'ext'), '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-gpu'],
    });
    console.log('INTEGRATION PASSED');
  } catch (e) {
    console.error('INTEGRATION FAILED', e && e.message);
    process.exitCode = 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
})();
