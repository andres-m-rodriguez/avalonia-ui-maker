/**
 * A route: how one message from the UI becomes a call of the protocol. It calls the method and turns the result
 * into the effects the shell carries out (outcome() for the common results; data results become 'post' effects).
 */
import type { BackendMessageOf, BackendRequests, Effect, Session } from '../../Features/Common/Protocol/backend';
import type { Api } from '../index';

export type Route<K extends keyof BackendRequests> = (api: Api, session: Session, message: BackendMessageOf<K>) => Promise<Effect[]>;
export type Routes = { [K in keyof BackendRequests]?: Route<K> };
