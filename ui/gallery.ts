/* The component gallery: every component of ui/components in every state, in the current theme.
 * Opened with the "Open Component Gallery" command, or out/ui/gallery.html in a browser after npm run compile. */
import './gallery.css';
import { h, components, render, lazy, Badge, Button, Modal, Field, TextInput, Segmented, Switch, type Child, type ComponentDef } from './components';

// in a browser there is no VS Code theme class: start dark and offer a switch
const inVsCode = /\bvscode-/.test(document.body.className);
if (!inVsCode) document.body.classList.add('vscode-dark');

function stateCell(name: string, ex: ComponentDef<object>['examples'][number], state: string): HTMLElement {
  let el: Node;
  try {
    el = render(name, lazy(ex.props) || {}, lazy(ex.children) || [], state);
  } catch (err) {
    el = h('span', { class: 'gal-error' }, String(err instanceof Error ? err.message : err));
  }
  return h('div', { class: 'gal-cell', dataset: { state } }, h('div', { class: 'gal-cell-label' }, state), h('div', { class: 'gal-cell-body' }, el));
}

function componentBlock(name: string, def: ComponentDef<object>): HTMLElement {
  const states = ['default', ...Object.keys(def.states)];
  return h('section', { class: 'gal-comp', id: 'c-' + name },
    h('header', { class: 'gal-comp-head' },
      h('h2', { class: 'gal-comp-name' }, name),
      h('p', { class: 'gal-comp-desc' }, def.description),
      h('div', { class: 'gal-states' }, states.map((s) => Badge({ label: s, tone: s === 'default' ? 'accent' : 'neutral' })))),
    def.examples.map((ex) => h('div', { class: 'gal-example' },
      h('div', { class: 'gal-example-label' }, ex.label),
      h('div', { class: 'gal-row' }, states.map((s) => stateCell(name, ex, s))))));
}

function tryModal(): void {
  const body: Child[] = [
    Field({ label: 'Class name', hint: 'Focus starts here.' }, TextInput({ placeholder: 'Primary', label: 'Class name' })),
    Field({ label: 'Theme', layout: 'row' }, Segmented({ options: ['Light', 'Dark'], value: 'Dark', label: 'Theme' })),
    Switch({ label: 'Animate changes', checked: true }),
  ];
  const m = Modal({
    title: 'Try the modal',
    subtitle: 'Escape, the close button or a click outside closes it. Tab stays inside.',
    footer: [Button({ label: 'Cancel', onClick: () => m.close() }), Button({ label: 'Done', variant: 'primary', onClick: () => m.close() })],
  }, body);
  m.open();
}

const names = [...components.keys()];
const bar = h('div', { class: 'gal-bar' },
  h('h1', { class: 'gal-title' }, 'Components'),
  h('nav', { class: 'gal-nav', 'aria-label': 'Components' }, names.map((n) => h('a', { href: '#c-' + n }, n))),
  h('div', { class: 'gal-tools' },
    Button({ label: 'Open a modal', size: 'sm', onClick: tryModal }),
    inVsCode ? null : Segmented({ options: ['Dark', 'Light'], value: 'Dark', size: 'sm', label: 'Theme', onChange: (v) => {
      document.body.classList.toggle('vscode-dark', v === 'Dark');
      document.body.classList.toggle('vscode-light', v === 'Light');
    } })));
const root = h('div', { class: 'gal' }, bar, h('main', { class: 'gal-main' }, names.map((n) => componentBlock(n, components.get(n)!))));
document.body.appendChild(root);

declare global { interface Window { __gallery?: HTMLElement } }
window.__gallery = root;
