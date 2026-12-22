/** Turns results into the effects the shell carries out, and strips a UI message down to the fields of its method. */
import type { BackendMessage, Effect } from '../Features/Common/Protocol/backend';
import type { Outcome } from './common';

/** The fields of a message without its `type`, to spread into a call. */
export function rest<M extends { type: string }>(message: M): Omit<M, 'type'> {
  const { type: _type, ...fields } = message;
  return fields;
}

/** An Outcome as effects. A question comes back as a confirm or prompt effect that re-sends `message` with the answer. */
export function outcome(message: BackendMessage, result: Outcome): Effect[] {
  switch (result.kind) {
    case 'done':
      return result.effects;
    case 'rejected':
      return [{ kind: 'toast', message: result.message }];
    case 'needsConfirm':
      return [{ kind: 'confirm', message: result.message, detail: result.detail, button: result.button, then: { ...message, ...result.resend } as BackendMessage }];
    case 'needsInput': {
      const { kind: _kind, resend, ...ask } = result;
      return [{ kind: 'prompt', ...ask, then: { ...message, ...resend } as BackendMessage }];
    }
  }
}
