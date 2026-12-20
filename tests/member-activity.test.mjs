import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeSince, forgetActivityNotes, noteLife, notesActivity, touchMemberActivity } from '../lib/member-activity.mjs';
import { ownerKey, ownerKeyHeader } from '../lib/open-turns-read.mjs';

// #3704: Last active is noted at most once in five minutes per person and Company, and said in a few words.
const db=()=>{ const calls=[]; return {calls,rpc:async(name,args)=>{ calls.push([name,args]); return {error:null}; }}; };
test('a Member is noted once in five minutes, then again',async()=>{
 forgetActivityNotes();
 const fake=db();
 assert.equal(await touchMemberActivity(fake,'c1','p1',1000),true);
 assert.equal(await touchMemberActivity(fake,'c1','p1',1000+noteLife-1),false);
 assert.equal(await touchMemberActivity(fake,'c1','p2',1000+10),true);
 assert.equal(await touchMemberActivity(fake,'c1','p1',1000+noteLife),true);
 assert.deepEqual(fake.calls[0],['touch_member_activity',{c:'c1'}]);
 assert.equal(fake.calls.length,3);
});
test('a note that failed is asked again at the next page',async()=>{
 forgetActivityNotes();
 let fail=true; const calls=[];
 const fake={rpc:async()=>{ calls.push(1); if(fail) throw new Error('down'); return {error:null}; }};
 assert.equal(await touchMemberActivity(fake,'c','p',5),true);
 fail=false;
 assert.equal(await touchMemberActivity(fake,'c','p',6),true);
 assert.equal(calls.length,2);
});
test('last active is said as never, now, minutes, hours or days',()=>{
 const now=Date.parse('2027-07-19T12:00:00Z'), ago=minutes=>new Date(now-minutes*60000).toISOString();
 assert.deepEqual(activeSince(null,now),{key:'membersActiveNever',count:0});
 assert.equal(activeSince(ago(2),now).key,'membersActiveNow');
 assert.deepEqual(activeSince(ago(30),now),{key:'membersActiveMinutes',count:30});
 assert.deepEqual(activeSince(ago(180),now),{key:'membersActiveHours',count:3});
 assert.deepEqual(activeSince(ago(60*24*5),now),{key:'membersActiveDays',count:5});
});
test('a render the install asks for with its own key notes nobody; a person\'s visit is noted',async()=>{
 const env={SUPABASE_SERVICE_ROLE_KEY:'service-key-of-this-install'};
 const key=await ownerKey(env);
 const headersOf=entries=>new Headers(entries);
 assert.equal(await notesActivity(headersOf({[ownerKeyHeader]:key}),env),false);
 assert.equal(await notesActivity(headersOf({}),env),true);
 assert.equal(await notesActivity(headersOf({[ownerKeyHeader]:'0'.repeat(key.length)}),env),true);
 assert.equal(await notesActivity(headersOf({[ownerKeyHeader]:key}),{}),true,'without the service key no key matches');
 assert.equal(await notesActivity(null,env),true);
});
