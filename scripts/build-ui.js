// Bundles the designer UI's TypeScript (ui/) into out/ui, and writes out/ui/gallery.html for a browser.
//   out/ui/kit.js + kit.css          the component kit, loaded by the designer page before ui/designer.js
//   out/ui/gallery.js + gallery.css  the component gallery (the kit included)
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const outdir = path.join(root, 'out', 'ui');

esbuild.buildSync({
  entryPoints: { kit: path.join(root, 'ui', 'components', 'index.ts'), gallery: path.join(root, 'ui', 'gallery.ts') },
  outdir,
  bundle: true,
  format: 'iife',
  target: 'es2022',
  sourcemap: 'linked',
  logLevel: 'warning',
});

// the gallery as a plain page: open out/ui/gallery.html in a browser, no VS Code needed
fs.writeFileSync(path.join(outdir, 'gallery.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="../../ui/designer.css">
<link rel="stylesheet" href="gallery.css">
<title>Component Gallery</title></head>
<body><script src="gallery.js"></script></body></html>
`);
