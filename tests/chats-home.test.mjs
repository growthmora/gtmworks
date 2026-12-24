import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatsHome, chatsHomeOf } from '../lib/chats-home.mjs';

// #4510: a Company's address is sent on to the main Agent's Team chat by one read, before any page is drawn.
test('only a Company\'s own address and its Chats open them',()=>{
 for(const path of ['/c/rs','/c/rs/','/c/rs/chats','/c/rs/chats/']) assert.equal(chatsHomeOf(path),'rs',path);
 assert.equal(chatsHomeOf('/c/a%20b'),'a b');
 for(const path of ['/','/c','/c/','/c/rs/chat','/c/rs/chats/x','/c/rs/team/1','/c/rs/home','/c/%E0%A4%A','/api/c/rs']) assert.equal(chatsHomeOf(path),null,path);
});

/** The reader's own session, which answers the Agents it may see. */
const reader=(/** @type {any} */ answer,/** @type {string[]} */ asked=[])=>({from:(/** @type {string} */ table)=>{ asked.push(table); const query={select:(/** @type {string} */ what)=>{ asked.push(what); return query; },eq:(/** @type {string} */ on,/** @type {string} */ is)=>{ asked.push(`${on}=${is}`); return query; },order:async()=>typeof answer==='function'?answer():answer}; return query; }});
test('it is the main Agent\'s, or the first the reader sees, by one read of their own session',async()=>{
 const asked=/** @type {string[]} */([]);
 assert.equal(await chatsHome(reader({data:[{id:'a',is_default:false},{id:'m',is_default:true}],error:null},asked),'rs'),'/c/rs/team/m');
 assert.deepEqual(asked,['hermes_agents','id,is_default,companies!inner(slug)','companies.slug=rs']);
 assert.equal(await chatsHome(reader({data:[{id:'a',is_default:false},{id:'b',is_default:false}],error:null}),'a b'),'/c/a%20b/team/a');
});
test('no Agent, no such Company for them, or no answer leaves it to the Company\'s page',async()=>{
 for(const answer of [{data:[],error:null},{data:null,error:{message:'timeout'}},()=>{ throw new Error('down'); }]) assert.equal(await chatsHome(reader(answer),'rs'),null);
});
