/** Resources: the keys of App.axaml and the views, and the list resources of the Items panel. */
import type { UiToHost } from '../Features/Common/Protocol/messages';
import type { ApiEffect, Call, Done, NeedsConfirm, NeedsInput, Rejected } from './common';

/** The key is renamed, with the uses it reaches; the effects show what changed. */
export interface ResourceRenamed { kind: 'renamed'; effects: ApiEffect[] }
/** Nothing to do: the new key is the old one. */
export interface ResourceUnchanged { kind: 'unchanged' }
/** The resource was not renamed, and `kind` says why. */
export interface ResourceRefused { kind: 'notOwn' | 'noProject' | 'noSource' | 'notFound' | 'invalidKey' | 'taken'; message: string }
/** No new key given yet: the shell asks for it (in `to`) and calls renameResource again. */
export type ResourceNeedsKey = Omit<NeedsInput, 'resend'>;

export type RenameResourceResult = ResourceRenamed | ResourceUnchanged | ResourceRefused | ResourceNeedsKey;

export interface ResourcesApi {
  /** Adds a resource to App.axaml, the view or a control, or sets a property of a style. */
  addResource(p: Call<UiToHost['addResource']>): Promise<Done | Rejected>;
  /** Adds several colours, brushes or fonts to App.axaml at once. */
  addResources(p: Call<UiToHost['addResources']>): Promise<Done | Rejected>;
  /** Saves a class property's colour as a Light and Dark brush and points the rule at it. */
  saveColorResource(p: Call<UiToHost['saveColorResource']>): Promise<Done | Rejected>;
  /** Changes the Light or Dark colour of a brush resource. */
  setBrushTone(p: Call<UiToHost['setBrushTone']>): Promise<Done | Rejected>;
  /** Changes the value of a resource, or of one of its themes. */
  setResourceValue(p: Call<UiToHost['setResourceValue']>): Promise<Done | Rejected>;
  /** Deletes a resource, class or style rule. Asks first; the shell calls again with `confirmed`. */
  deleteResource(p: Call<UiToHost['deleteResource']>): Promise<Done | Rejected | NeedsConfirm>;
  /** Renames a resource key and the uses it reaches. Without `to` it asks for the new key. */
  renameResource(p: Call<UiToHost['renameResource']>): Promise<RenameResourceResult>;
  /** Fills a list with the values of a project enum. */
  fillWithEnum(p: Call<UiToHost['fillWithEnum']>): Promise<Done | Rejected>;
  /** Moves the items of a list into a list resource. Without `key` it asks for one. */
  shareListItems(p: Call<UiToHost['shareListItems']>): Promise<Done | Rejected | NeedsInput>;
  /** Points a list at a list resource of the view. */
  useListResource(p: Call<UiToHost['useListResource']>): Promise<Done | Rejected>;
}
