/** Styles: the style rules of classes and states, and the classes themselves. */
import type { UiToHost } from '../Features/Common/Protocol/messages';
import type { ApiEffect, Call, Done, NeedsConfirm, NeedsInput, Rejected } from './common';

/** The class is renamed (rules, states, controls, code); the effects show what changed. */
export interface ClassRenamed { kind: 'renamed'; effects: ApiEffect[] }
/** Nothing to do: the new name is the old one. */
export interface ClassUnchanged { kind: 'unchanged' }
/** The class was not renamed, and `kind` says why. */
export interface ClassRefused { kind: 'notAClass' | 'noProject' | 'notFound' | 'invalidName' | 'taken'; message: string }
/** No new name given yet: the shell asks for it (in `to`) and calls renameClass again. */
export type ClassNeedsName = Omit<NeedsInput, 'resend'>;

export type RenameClassResult = ClassRenamed | ClassUnchanged | ClassRefused | ClassNeedsName;

export interface StylesApi {
  /** Sets, changes or removes a setter of a style rule, or the rule, its transitions, animation or bare look. */
  editStyle(p: Call<UiToHost['editStyle']>): Promise<Done | Rejected>;
  /** Deletes a style class with its states. With `confirm` it asks first, and is called again with confirm false. */
  removeStyleClass(p: Call<UiToHost['removeStyleClass']>): Promise<Done | Rejected | NeedsConfirm>;
  /** Renames a style class and the controls that have it. Without `to` it asks for the new name. */
  renameClass(p: Call<UiToHost['renameClass']>): Promise<RenameClassResult>;
  /** Puts the setters of a style rule in the given order (the rows of the class studio, dragged). */
  reorderStyle(p: Call<UiToHost['reorderStyle']>): Promise<Done | Rejected>;
  /** Moves values set on a control into the style of one of its classes. */
  moveToClass(p: Call<UiToHost['moveToClass']>): Promise<Done | Rejected>;
}
