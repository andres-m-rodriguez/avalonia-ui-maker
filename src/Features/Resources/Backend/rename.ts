/**
 * Renaming a resource key in text: where it is defined (x:Key), where AXAML uses it ({DynamicResource Key},
 * {StaticResource Key}, ResourceKey="Key") and where C# looks it up by name (FindResource("Key"), Resources["Key"]).
 */

/** What a resource key may be renamed to: letters, digits, underscores and dots, not starting with a digit. */
export const KEY_PATTERN = /^[A-Za-z_][\w.]*$/;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The result of a rename in one text: the new text and how many places changed. */
export interface Renamed { text: string; count: number }

function replaceAll(text: string, re: RegExp, to: (m: RegExpExecArray) => string): Renamed {
  let count = 0;
  const out = text.replace(re, (...a) => { count++; return to(a.slice(0, -2) as unknown as RegExpExecArray); });
  return { text: out, count };
}

/** True when the text defines a resource with this key (its own, which shadows one from App.axaml). */
export function definesKey(text: string, key: string): boolean {
  return new RegExp('\\bx:Key\\s*=\\s*"' + esc(key) + '"').test(text);
}

/** Renames the definitions of the key (every theme variant of it) in the file that holds it. */
export function renameKeyDefinitions(text: string, from: string, to: string): Renamed {
  return replaceAll(text, new RegExp('(\\bx:Key\\s*=\\s*")' + esc(from) + '(")', 'g'), (m) => m[1] + to + m[2]);
}

/** Renames the uses of the key in AXAML: markup extensions (with or without ResourceKey=) and ResourceKey attributes. */
export function renameKeyReferences(text: string, from: string, to: string): Renamed {
  const k = esc(from);
  const a = replaceAll(text, new RegExp('(\\{\\s*(?:Dynamic|Static)Resource\\s+(?:ResourceKey\\s*=\\s*)?)' + k + '(\\s*[,}])', 'g'), (m) => m[1] + to + m[2]);
  const b = replaceAll(a.text, new RegExp('(\\bResourceKey\\s*=\\s*")' + k + '(")', 'g'), (m) => m[1] + to + m[2]);
  return { text: b.text, count: a.count + b.count };
}

/** Renames the key where C# looks it up by name: FindResource, TryFindResource, TryGetResource and Resources["Key"]. */
export function renameKeyInCSharp(text: string, from: string, to: string): Renamed {
  return replaceAll(text, new RegExp('((?:\\b(?:FindResource|TryFindResource|TryGetResource)\\s*\\(\\s*|\\bResources\\s*\\[\\s*)")' + esc(from) + '(")', 'g'), (m) => m[1] + to + m[2]);
}
