import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { companyAsked } from './screen-asked.mjs';

// #5801: the Agents, the people who left and whether a person was removed, each read by one function: a database that did not
// answer is a read that failed, never "none" or "not removed".
const {companyAgents}=await import('../lib/shown-agents.ts');
const {formerMembers}=await import('../lib/former-members.ts');
const {logPeople}=await import('../lib/activity-log-read.ts');
const {companyOf}=await import('../lib/company-reader.ts');
const {ReadFailed}=await import('../lib/read-failed.ts');
const {GET}=await import('../app/api/screens/conversations/route.ts');

const place=await companyAsked(); const {company,agent,people,rows,down}=place;
after(()=>place.engine.close());
const db=(/** @type {string} */ who)=>place.as(who,async()=>/** @type {any} */(globalThis).__screen.client());
const failing=async(/** @type {any} */ t,/** @type {string} */ name,/** @type {()=>Promise<unknown>} */ read)=>{
 t.mock.method(console,'error',()=>{}); down.add(name);
 try { await assert.rejects(read,error=>error instanceof ReadFailed); } finally { down.delete(name); }
};

test('the Company\'s own Agents, the main one first; none is none, and unread is a failed read',async t=>{
 const own=await db('viewer');
 rows.hermes_agents.unshift({...rows.hermes_agents[0],id:'a',name:'Ads',is_default:false},{...rows.hermes_agents[0],id:'x',company_id:'another'});
 assert.deepEqual((await companyAgents(own,company)).map(one=>one.id),[agent,'a']);
 assert.deepEqual(await companyAgents(own,'nowhere'),[]);
 await failing(t,'hermes_agents',()=>companyAgents(own,company));
 rows.hermes_agents.splice(0,2);
});

test('the people who left; nobody is nobody, and unread is a failed read',async t=>{
 const own=await db('owner');
 assert.deepEqual(await formerMembers(own,company),[{id:people.left,name:'Tess Moor'}]);
 assert.deepEqual(await formerMembers(own,'nowhere'),[]);
 await failing(t,'former_member_names',()=>formerMembers(own,company));
});

test('the people and the Agents the Activity log names; unread is a failed read, never a log of nobody\'s',async t=>{
 const own=await db('owner');
 assert.deepEqual((await logPeople(own,company)).agents.map(one=>one.id),[agent]);
 for(const name of ['members','hermes_agents']) await failing(t,name,()=>logPeople(own,company));
});

test('whether they were removed: the Company\'s name, null for who never was, and unread is a failed read',async t=>{
 assert.equal((await place.as('left',()=>companyOf('saltmarsh')))?.removed,'Saltmarsh');
 assert.equal((await place.as('stranger',()=>companyOf('saltmarsh')))?.removed,null);
 await failing(t,'removed_company',()=>place.as('left',()=>companyOf('saltmarsh')));
});

test('All conversations says it could not be read when who may be chosen was not, never a list without them',async t=>{
 t.mock.method(console,'error',()=>{});
 for(const name of ['hermes_agents','former_member_names']) {
  down.add(name);
  try { assert.equal((await place.ask(GET,'owner','?slug=saltmarsh')).status,503,name); } finally { down.delete(name); }
 }
});
