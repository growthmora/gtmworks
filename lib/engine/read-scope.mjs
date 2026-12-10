import { AsyncLocalStorage } from 'node:async_hooks';

// The Engine's answers one Settings read fetched together beforehand (#2478). A Settings part reads every Agent's
// profile, which is many of the Engine's read routes; gtmworks's plugin answers them in one call (read-batch.mjs) and
// the answers are kept here for the length of that one read, under the Engine and the path asked. The part's own code
// is unchanged: when it asks the Engine for one of those paths it is handed the kept answer instead of making the call.
//
// A scope lasts one read of one request and is never shared between requests, so no answer outlives the read it was made
// for (keeping the last good read across requests is the web process's own, ADR 0030 point 4). Any write the read's code
// makes drops every kept answer, so a read after a write is a fresh one.
/** @typedef {{status:number,body:unknown}} KeptAnswer */
/** @type {AsyncLocalStorage<Map<string,KeptAnswer>>} */
const scopes=new AsyncLocalStorage();

/** Runs `work` with an empty scope of kept answers. @template T @param {()=>Promise<T>} work @returns {Promise<T>} */
export const inReadScope=work=>scopes.run(new Map(),work);
/** The scope the code running now is in, or undefined. */
export const readScope=()=>scopes.getStore();
/** @param {string} address @param {string} path */
export const keptKey=(address,path)=>`${address}\u0000${path}`;

// The routes being asked of the Engine now, by every read of this process: a part that wants a route another part has
// already asked for waits for that answer instead of asking again (#2478). The Models section's parts are read together
// and several want the same model lists, sign-ins and variables; an entry lives only while its call is in flight, so no
// answer is kept past the reads that were asking at the time, and any write drops them all (wire.mjs manage).
/** @type {Map<string,Promise<KeptAnswer|null>>} */
export const askedReads=new Map();
