import { partQueue } from './settings-part-queue.mjs';

// How many Engine calls one read of a Company's Agents' profiles holds open at once (#899). A Settings part reads every
// Agent's profile, and the browser reads four parts at once (lib/settings-part-queue.mjs); the Engine transport lets
// `callLimit` (8) calls be open to one listener and makes the rest wait inside their own deadline. Three per read keeps
// a page of four parts near the listener's limit whatever the number of Agents, so chats and Runs still find room and
// the listener is not pushed into `slow`, and a Company of twenty Agents still reads in a few rounds.
export const profileCallsAtOnce=3;

/**
 * The gate of one read: each profile handle passed through it makes its Engine calls wait their turn, at most
 * `profileCallsAtOnce` open at once across every handle of that read, in the order they were asked. A call waits before
 * it is sent, so its deadline starts with its turn. Only a call holds a place, never a profile's whole read, so a read
 * that asks several things of one profile at once cannot hold a place it waits on. Every method reached through a gated
 * handle answers a Promise, so only a profile handle's Engine calls (each async) are passed through it, never a helper
 * that answers at once.
 * @returns {<T>(handle:T)=>T}
 */
export function callGate() {
 const turn=partQueue(profileCallsAtOnce);
 /** @param {any} handle */
 const gated=handle=>handle&&typeof handle==='object'?new Proxy(handle,{get(target,key,receiver) {
  const value=Reflect.get(target,key,receiver);
  if(typeof value==='function') return (/** @type {unknown[]} */ ...args)=>turn(()=>value.apply(target,args));
  return value&&typeof value==='object'?gated(value):value;
 }}):handle;
 return gated;
}
