/** Reading the state of a session. Nothing here changes the project. */
import type { HostToUi } from '../Features/Common/Protocol/messages';
import type { Call } from './common';

export interface StateApi {
  init(p: Call): Promise<HostToUi['init']>;
  doc(p: Call): Promise<HostToUi['doc']>;
  bindables(p: Call): Promise<HostToUi['bindables']>;
  listItemTypes(p: Call): Promise<HostToUi['listItemTypes']>;
  resources(p: Call): Promise<HostToUi['resources']>;
  projectFonts(p: Call): Promise<HostToUi['projectFonts']>;
  projectFolders(p: Call): Promise<HostToUi['projectFolders']>;
  projectClasses(p: Call): Promise<HostToUi['projectClasses']>;
  pages(p: Call): Promise<HostToUi['pages']>;
  projectControls(p: Call): Promise<HostToUi['projectControls']>;
  systemFonts(p: Call): Promise<HostToUi['systemFonts']>;
  /** Changes when the class the view's bindings reach changes, so the shell knows when to ask for the bindables again. */
  dataTypeKey(p: Call): Promise<string>;
}
