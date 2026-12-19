/** The shape of a feature's part of the backend: handlers for the requests it answers. */
import type { BackendMessageOf, BackendRequests } from '../Protocol/backend';
import type { Ctx } from './context';

export type Handler<K extends keyof BackendRequests> = (cx: Ctx, msg: BackendMessageOf<K>) => void | Promise<void>;
export type Handlers = { [K in keyof BackendRequests]?: Handler<K> };
export type AllHandlers = { [K in keyof BackendRequests]: Handler<K> };

/** Cleans a folder path typed by the person: forward slashes, no leading or trailing slash. */
export function cleanFolder(v: unknown): string {
  return String(v ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}
