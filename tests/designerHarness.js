const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { buildWebviewCatalog } = require('../out/axaml/catalog');
const { parseAxaml } = require('../out/axaml/parser');
const { toWebviewTree } = require('../out/axaml/model');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'ui', 'designer.js'), 'utf8');
const PREVIEWS = fs.readFileSync(path.join(__dirname, '..', 'ui', 'toolPreviews.js'), 'utf8');
const HOST = fs.readFileSync(path.join(__dirname, '..', 'ui', 'host.js'), 'utf8');
const KIT = fs.readFileSync(path.join(__dirname, '..', 'out', 'ui', 'kit.js'), 'utf8');

function boot() {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const sent = [];
  let state = null;
  w.acquireVsCodeApi = () => ({ postMessage: (m) => sent.push(m), getState: () => state, setState: (s) => { state = s; } });
  w.eval(HOST);
  w.eval(KIT);
  w.eval(PREVIEWS);
  w.eval(SCRIPT);
  const api = {
    window: w,
    document: w.document,
    sent,
    d: w.__designer,
    init() { w.dispatchEvent(new w.MessageEvent('message', { data: { type: 'init', catalog: buildWebviewCatalog(), gridSize: 8 } })); },
    doc(text, extra) {
      const parsed = parseAxaml(text);
      const msg = Object.assign({ type: 'doc', tree: parsed.root ? toWebviewTree(parsed.root) : null, errors: parsed.errors.map((e) => ({ message: e.message, line: 1 })), kind: 'Window', selectPath: null }, extra || {});
      w.dispatchEvent(new w.MessageEvent('message', { data: msg }));
    },
    last(type) { return [...sent].reverse().find((m) => m.type === type); },
    all(type) { return sent.filter((m) => m.type === type); },
    $(sel) { return w.document.querySelector(sel); },
    $$(sel) { return [...w.document.querySelectorAll(sel)]; },
    mouse(el, type, opts) { el.dispatchEvent(new w.MouseEvent(type, Object.assign({ bubbles: true, cancelable: true, button: 0 }, opts || {}))); },
    key(key, opts, target) { (target || w.document.body).dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, opts || {}))); },
  };
  api.init();
  return api;
}

module.exports = { boot };
