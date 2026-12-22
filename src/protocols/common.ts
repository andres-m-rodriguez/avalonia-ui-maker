/**
 * What every protocol method shares. A method takes ONE params object that starts with the session, and returns
 * either plain data or a union whose `kind` says which case happened. The union cases below are the ones the
 * shell knows how to show, so most methods return Outcome, or a narrower slice of it.
 */
import type { Effect, Session } from '../Features/Common/Protocol/backend';

export type { Session, TextEdit } from '../Features/Common/Protocol/backend';

/** Params of a method: the session the call is for, then the method's own fields. */
export type Call<T extends object = {}> = { session: Session } & T;

/** What the backend asks the shell to do to the world. Questions to the person are results (NeedsConfirm, NeedsInput), not effects. */
export type ApiEffect = Exclude<Effect, { kind: 'post' | 'confirm' | 'prompt' }>;

/** The request worked. The effects are the file changes and the small things to show, in order (may be empty). */
export interface Done { kind: 'done'; effects: ApiEffect[] }

/** Nothing was changed, and the person is told why. */
export interface Rejected { kind: 'rejected'; message: string }

/** Needs a yes first. When the person agrees the shell calls the same method again with `resend` added to the params. */
export interface NeedsConfirm { kind: 'needsConfirm'; message: string; detail: string; button: string; resend: Record<string, unknown> }

/**
 * Needs a typed value first. The shell asks, then calls the same method again with `resend` added to the params
 * and the answer in the field named `field`. The answer must match `pattern` and not be one of `taken`.
 */
export interface NeedsInput {
  kind: 'needsInput';
  title: string;
  prompt: string;
  value: string;
  pattern: string;
  patternMessage: string;
  taken: string[];
  takenMessage: string;
  field: string;
  resend?: Record<string, unknown>;
}

/** The result of a request that changes the project. Methods narrow it to the cases they can really give. */
export type Outcome = Done | Rejected | NeedsConfirm | NeedsInput;

export const done = (...effects: ApiEffect[]): Done => ({ kind: 'done', effects });
export const rejected = (message: string): Rejected => ({ kind: 'rejected', message });
