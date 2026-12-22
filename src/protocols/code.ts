/** Code: the view's code-behind, its members, and plain model classes. */
import type { UiToHost } from '../Features/Common/Protocol/messages';
import type { Call, Done, Rejected } from './common';

/** A change to the code-behind either works or is refused with the reason. */
export type CodeResult = Done | Rejected;

export interface CodeApi {
  /** Renames a member of the view's own class, in the code-behind and in the bindings. */
  renameMember(p: Call<UiToHost['renameMember']>): Promise<CodeResult>;
  /** Removes an unused member of the view's own class. */
  removeMember(p: Call<UiToHost['removeMember']>): Promise<CodeResult>;
  /** Adds a notifying property to the code-behind class. */
  addProperty(p: Call<UiToHost['addProperty']>): Promise<CodeResult>;
  addStyledProperty(p: Call<UiToHost['addStyledProperty']>): Promise<CodeResult>;
  addAttachedProperty(p: Call<UiToHost['addAttachedProperty']>): Promise<CodeResult>;
  /** Exposes a property of a control inside the view as a styled property of the view. */
  exposeProperty(p: Call<UiToHost['exposeProperty']>): Promise<CodeResult>;
  addCommand(p: Call<UiToHost['addCommand']>): Promise<CodeResult>;
}
