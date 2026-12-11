import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionReachesServer } from '../lib/session-reaches-server.mjs';

// After the password is accepted the browser writes the session cookie itself, and the next page opens only once the
// server has seen that cookie (#2438): a page asked for before the cookie reached the browser's store was answered
// signed out and showed the sign-in form again.
const answers=list=>{ const asked=[]; return {asked,fetch:async(url,init)=>{ asked.push([url,init]); const next=list.shift(); if(next instanceof Error) throw next; return {ok:next!==503,json:async()=>({signedIn:next===true})}; }}; };
const noWait=async()=>{};

test('the next page waits until the server answers signed in, asking again after a signed-out or failed answer', async () => {
 const server=answers([false,503,new TypeError('Failed to fetch'),true,true]);
 assert.equal(await sessionReachesServer({fetch:server.fetch,wait:noWait}),true);
 assert.equal(server.asked.length,4);
 for(const [url,init] of server.asked) { assert.equal(url,'/api/session'); assert.equal(init.cache,'no-store'); }
});

test('a server that never sees the session lets the next page open after the last try, as before', async () => {
 const server=answers(Array(30).fill(false));
 assert.equal(await sessionReachesServer({fetch:server.fetch,wait:noWait,tries:5}),false);
 assert.equal(server.asked.length,5);
});
