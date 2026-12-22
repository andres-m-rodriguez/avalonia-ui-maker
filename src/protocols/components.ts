/** Components (work in progress): changes recorded into a component's states, classes for its parts, states of its own. */
import type { HostToUi, UiToHost } from '../Features/Common/Protocol/messages';
import type { ApiEffect, Call, Done, Rejected } from './common';

/** The class for a part was made (or was there): the effects, then the designer opens the class. */
export interface ClassOpened { kind: 'classOpened'; effects: ApiEffect[]; open: HostToUi['compOpenClass'] }

/** The state was added: the effects, then the UI starts recording it. */
export interface StateAdded { kind: 'stateAdded'; effects: ApiEffect[]; pc: string }

export interface ComponentsApi {
  /** Records changes into a state of the component (pc '' for the look its states start from). */
  record(p: Call<UiToHost['compRecord']>): Promise<Done | Rejected>;
  /** "Design this TextBox": a class of the component for the part. */
  makeClass(p: Call<UiToHost['compClass']>): Promise<Rejected | ClassOpened>;
  /** A state of its own (Loading), in the code-behind. */
  addState(p: Call<UiToHost['compAddState']>): Promise<Rejected | StateAdded>;
  /** Removes a state of its own with the styles it recorded. */
  removeState(p: Call<UiToHost['compRemoveState']>): Promise<Done | Rejected>;
}
