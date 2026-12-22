/**
 * The protocol between the VS Code shell and the backend, one file per area, like the C# demo: the shell calls
 * `api.<area>.<method>(params)`. The TypeScript backend implements it today, a C# process over JSON-RPC later.
 */
import type { CodeApi } from './code';
import type { ComponentsApi } from './components';
import type { DesignerApi } from './designer';
import type { DocumentsApi } from './documents';
import type { GeneratorsApi } from './generators';
import type { ResourcesApi } from './resources';
import type { StateApi } from './state';
import type { StylesApi } from './styles';

export interface Api {
  documents: DocumentsApi;
  state: StateApi;
  designer: DesignerApi;
  styles: StylesApi;
  resources: ResourcesApi;
  code: CodeApi;
  generators: GeneratorsApi;
  components: ComponentsApi;
}

export * from './common';
export { outcome, rest } from './render';
