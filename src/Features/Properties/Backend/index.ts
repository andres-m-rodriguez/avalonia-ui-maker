/** The Properties panel, backend side: state styles of one control, and images imported into the project. */
import * as fs from 'fs';
import * as path from 'path';
import { TextEdit, setAttr } from '../../../axaml/edit';
import { nodeAtPath, parseAxaml, pathFromString } from '../../../axaml/parser';
import { setStateStyle } from '../../../axaml/states';
import type { Ctx } from '../../Common/Backend/context';
import type { ShellToBackend } from '../../Common/Protocol/backend';
import type { UiToHost } from '../../Common/Protocol/messages';

/** Makes sure the project's Assets folder is an AvaloniaResource, so files copied there load at run time. */
export function ensureAssetsIncluded(cx: Ctx, csproj: string): void {
  const text = cx.read(csproj);
  if (text === undefined) return;
  if (/AvaloniaResource\s+Include="Assets/i.test(text) || /<AvaloniaResource\s+Include="Assets\\\*\*"/i.test(text)) return;
  const idx = text.lastIndexOf('</Project>');
  if (idx < 0) return;
  const add = `  <ItemGroup>\n    <AvaloniaResource Include="Assets\\**" />\n  </ItemGroup>\n`;
  cx.write(csproj, text.slice(0, idx) + add + text.slice(idx));
}

/** Sets (or, with an empty value, clears) a state style such as the pointer-over background of a control. */
export function setStateStyleOf(cx: Ctx, msg: UiToHost['setStateStyle']): void {
  const state = String(msg.state ?? '');
  const property = String(msg.property ?? '');
  const value = String(msg.value ?? '');
  const text = cx.text();
  const out = setStateStyle(text, String(msg.path ?? ''), state, property, value);
  if (out === null) { cx.toast('That state style could not be written for this control.'); return; }
  if (out === text) return;
  cx.replace(out);
  cx.toast(value.trim() === '' ? 'Cleared the ' + state + ' ' + property + ' style.' : 'Set the ' + state + ' ' + property + ' style.');
}

/** Copies the picked image into Assets (a new name when another file has its name) and points the property at it. */
export function importImage(cx: Ctx, msg: ShellToBackend['importImage']): void {
  const proj = cx.project();
  if (!proj) { cx.toast('No .csproj found for this file, so the image cannot be imported.'); return; }
  const assets = path.join(proj.dir, 'Assets');
  const src = msg.file;
  let srcBytes: Buffer;
  try { srcBytes = fs.readFileSync(src); } catch { cx.toast('Could not read ' + path.basename(src) + '.'); return; }
  let name = path.basename(src);
  let dest = path.join(assets, name);
  let n = 1;
  while (fs.existsSync(dest) && !fs.readFileSync(dest).equals(srcBytes)) {
    const ext = path.extname(name);
    name = `${path.basename(src, ext)}${n++}${ext}`;
    dest = path.join(assets, name);
  }
  if (!fs.existsSync(dest)) cx.copy(src, dest);
  ensureAssetsIncluded(cx, proj.csproj);
  const value = `avares://${proj.assemblyName}/Assets/${name}`;
  const text = cx.text();
  const parsed = parseAxaml(text);
  if (!parsed.root) return;
  const edits: TextEdit[] = [];
  for (const p of msg.paths ?? []) {
    const node = nodeAtPath(parsed.root, pathFromString(p));
    if (node) edits.push(...setAttr(text, node, String(msg.prop ?? ''), value));
  }
  cx.edit(edits);
  cx.toast(`Imported ${name} into Assets.`);
}

