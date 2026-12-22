/** Generators: new views, controls and classes the wizards describe, the item template, and the data the wizards browse. */
import type { HostToUi, UiToHost } from '../Features/Common/Protocol/messages';
import type { Call, Done, Rejected } from './common';

/** A wizard either writes its files or is refused with the reason. */
export type GenerateResult = Done | Rejected;

export interface GeneratorsApi {
  /** The project's classes a form can be made from. */
  loadFormModels(p: Call): Promise<HostToUi['formModels']>;
  createForm(p: Call<UiToHost['createForm']>): Promise<GenerateResult>;
  createControl(p: Call<UiToHost['createControl']>): Promise<GenerateResult>;
  createModelClass(p: Call<UiToHost['createModelClass']>): Promise<GenerateResult>;
  addControlClass(p: Call<UiToHost['addControlClass']>): Promise<GenerateResult>;
  createItemTemplate(p: Call<UiToHost['createItemTemplate']>): Promise<GenerateResult>;
  /** The icon set the picker browses. */
  loadIcons(p: Call): Promise<HostToUi['icons']>;
}
