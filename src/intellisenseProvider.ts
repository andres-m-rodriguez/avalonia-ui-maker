import * as fs from 'fs';
import * as vscode from 'vscode';
import { methodNames } from './axaml/codeBehind';
import {
  Completion,
  attributeCompletions,
  contextAt,
  elementCompletions,
  formatHexColor,
  hoverForAttribute,
  hoverForElement,
  isColorAttribute,
  parseHexColor,
  valueCompletions,
} from './axaml/intellisense';
import { AxamlNode, parseAxaml } from './axaml/parser';

const SELECTOR: vscode.DocumentSelector = [{ pattern: '**/*.axaml' }];

const KIND: Record<Completion['kind'], vscode.CompletionItemKind> = {
  element: vscode.CompletionItemKind.Class,
  property: vscode.CompletionItemKind.Property,
  event: vscode.CompletionItemKind.Event,
  value: vscode.CompletionItemKind.EnumMember,
  color: vscode.CompletionItemKind.Color,
  method: vscode.CompletionItemKind.Method,
  snippet: vscode.CompletionItemKind.Snippet,
  keyword: vscode.CompletionItemKind.Keyword,
};

function enabled(): boolean {
  return vscode.workspace.getConfiguration('avaloniamaker').get<boolean>('axamlIntelliSense', true);
}

function toItem(c: Completion, range?: vscode.Range): vscode.CompletionItem {
  const it = new vscode.CompletionItem(c.label, KIND[c.kind]);
  it.detail = c.detail;
  if (c.documentation) it.documentation = new vscode.MarkdownString(c.documentation);
  if (c.insertText) it.insertText = c.insertText.includes('$') ? new vscode.SnippetString(c.insertText) : c.insertText;
  if (c.sortText) it.sortText = c.sortText;
  if (range) it.range = range;
  if (c.kind === 'color') it.documentation = new vscode.MarkdownString(`Named color \`${c.label}\``);
  return it;
}

function codeBehindHandlers(doc: vscode.TextDocument): string[] {
  const cs = doc.uri.fsPath + '.cs';
  try {
    if (!fs.existsSync(cs)) return [];
    return [...new Set(methodNames(fs.readFileSync(cs, 'utf8')))].filter((n) => !/^(InitializeComponent|Main)$/.test(n));
  } catch {
    return [];
  }
}

export function registerIntelliSense(ctx: vscode.ExtensionContext): void {
  ctx.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      SELECTOR,
      {
        provideCompletionItems(doc, pos) {
          if (!enabled()) return undefined;
          const text = doc.getText();
          const offset = doc.offsetAt(pos);
          const c = contextAt(text, offset);
          switch (c.kind) {
            case 'element': {
              const range = new vscode.Range(pos.translate(0, -c.prefix.length), pos);
              return elementCompletions(c.parentTag, c.prefix).map((x) => toItem(x, range));
            }
            case 'closing': {
              const open = c.openStack[c.openStack.length - 1];
              if (!open) return undefined;
              const range = new vscode.Range(pos.translate(0, -c.prefix.length), pos);
              const it = new vscode.CompletionItem(open + '>', vscode.CompletionItemKind.Class);
              it.range = range;
              it.sortText = '0';
              return [it];
            }
            case 'attrName': {
              if (!c.tag) return undefined;
              const range = new vscode.Range(pos.translate(0, -c.prefix.length), pos);
              return attributeCompletions(c.tag, c.present, c.parentTag, codeBehindHandlers(doc)).map((x) => toItem(x, range));
            }
            case 'attrValue': {
              if (!c.tag || !c.attr) return undefined;
              const range = new vscode.Range(pos.translate(0, -c.prefix.length), pos);
              return valueCompletions(c.tag, c.attr, codeBehindHandlers(doc), c.prefix).map((x) => toItem(x, range));
            }
            default:
              return undefined;
          }
        },
      },
      '<',
      ' ',
      '"',
      "'",
      '/'
    ),

    vscode.languages.registerHoverProvider(SELECTOR, {
      provideHover(doc, pos) {
        if (!enabled()) return undefined;
        const text = doc.getText();
        const offset = doc.offsetAt(pos);
        const { root } = parseAxaml(text);
        if (!root) return undefined;
        const hit = findAt(root, offset);
        if (!hit) return undefined;
        if (hit.kind === 'element') {
          const md = hoverForElement(hit.node.name);
          return md ? new vscode.Hover(new vscode.MarkdownString(md), new vscode.Range(doc.positionAt(hit.node.nameStart), doc.positionAt(hit.node.nameEnd))) : undefined;
        }
        const md = hoverForAttribute(hit.node.name, hit.attr!.name);
        return md ? new vscode.Hover(new vscode.MarkdownString(md), new vscode.Range(doc.positionAt(hit.attr!.start), doc.positionAt(hit.attr!.start + hit.attr!.name.length))) : undefined;
      },
    }),

    vscode.languages.registerColorProvider(SELECTOR, {
      provideDocumentColors(doc) {
        if (!enabled()) return [];
        const { root } = parseAxaml(doc.getText());
        const out: vscode.ColorInformation[] = [];
        const walk = (n: AxamlNode) => {
          for (const a of n.attrs) {
            if (!isColorAttribute(n.name, a.name)) continue;
            const col = parseHexColor(a.value);
            if (!col) continue;
            out.push(new vscode.ColorInformation(new vscode.Range(doc.positionAt(a.valueStart), doc.positionAt(a.valueEnd)), new vscode.Color(col.r, col.g, col.b, col.a)));
          }
          n.children.forEach(walk);
        };
        if (root) walk(root);
        return out;
      },
      provideColorPresentations(color) {
        return [new vscode.ColorPresentation(formatHexColor({ r: color.red, g: color.green, b: color.blue, a: color.alpha }))];
      },
    })
  );
}

function findAt(root: AxamlNode, offset: number): { kind: 'element'; node: AxamlNode } | { kind: 'attr'; node: AxamlNode; attr: { name: string; start: number } } | undefined {
  let found: ReturnType<typeof findAt>;
  const walk = (n: AxamlNode) => {
    if (offset >= n.nameStart && offset <= n.nameEnd) found = { kind: 'element', node: n };
    for (const a of n.attrs) {
      if (offset >= a.start && offset <= a.start + a.name.length) found = { kind: 'attr', node: n, attr: a };
    }
    if (n.closeStart >= 0 && offset > n.closeStart + 1 && offset <= n.closeStart + 2 + n.name.length) found = { kind: 'element', node: n };
    n.children.forEach(walk);
  };
  walk(root);
  return found;
}
