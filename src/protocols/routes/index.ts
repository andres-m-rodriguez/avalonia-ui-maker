import { codeRoutes } from './code';
import { componentsRoutes } from './components';
import { designerRoutes } from './designer';
import { generatorsRoutes } from './generators';
import { resourcesRoutes } from './resources';
import { stylesRoutes } from './styles';
import type { Routes } from './types';

/** Every message of the UI that the backend answers through the protocol. */
export const ROUTES: Routes = {
  ...designerRoutes,
  ...stylesRoutes,
  ...resourcesRoutes,
  ...codeRoutes,
  ...generatorsRoutes,
  ...componentsRoutes,
};
