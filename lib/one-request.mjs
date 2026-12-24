import { AsyncLocalStorage } from 'node:async_hooks';
import { sharesReads } from './shared-reads.mjs';

// A request that only reads asks with one database client, the one of its own cookie, and what its parts all ask first is asked
// once (lib/shared-reads.mjs, #4510): the reads answered together (app/api/reads), and a route whose own parts ask it again.
// It lasts that one request. Any other request, every one that changes something among them, shares nothing.
// Held on `globalThis`, since a route and the modules it calls may be bundled apart.
/** @type {AsyncLocalStorage<{client?:Promise<any>}>} */
const requests=/** @type {any} */(globalThis)[Symbol.for('gtmworks.oneRequest')]??=new AsyncLocalStorage();
/** Runs `work`, which only reads, as one request, or as part of the one it is in. @template T @param {()=>T} work @returns {T} */
export const asOneRequest=work=>requests.getStore()?work():requests.run({},work);
/** The request's one client, made by the first who asks; `make`'s own outside such a request. @template {object} T @param {()=>Promise<T>} make @returns {Promise<T>} */
export function oneClient(make) {
 const held=requests.getStore();
 return held?held.client??=make().then(sharesReads):make();
}
