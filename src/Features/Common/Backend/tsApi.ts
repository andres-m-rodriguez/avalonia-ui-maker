/** The whole protocol, answered by the TypeScript backend: each area is built by the feature it belongs to. */
import type { Api } from '../../../protocols';
import { createStylesApi } from '../../ClassStudio/Backend/api';
import { createCodeApi } from '../../CodeBehind/Backend/api';
import { createComponentsApi } from '../../Components/Backend/api';
import { createGeneratorsApi } from '../../CreateControl/Backend/api';
import { createDesignerApi } from '../../Designer/Backend/api';
import { createResourcesApi } from '../../Resources/Backend/api';
import type { BackendEnv } from './context';
import { createDocumentsApi, createStateApi } from './tsState';

export function createTsApi(env: BackendEnv): Api {
  return {
    documents: createDocumentsApi(env),
    state: createStateApi(env),
    designer: createDesignerApi(env),
    styles: createStylesApi(env),
    resources: createResourcesApi(env),
    code: createCodeApi(env),
    generators: createGeneratorsApi(env),
    components: createComponentsApi(env),
  };
}
