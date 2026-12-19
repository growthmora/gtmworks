import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { linkable, linkedAgain, linkedChatLines, linkedChatsOf, linkedSession, linkedTeamChats, maxLinkedChats, sessionLine } from '../lib/conversation-links.mjs';

// A Conversation linked in a message (#1505): the server writes Hermes Desktop's `@session:<profile>/<id>` line for each
// Conversation the page names, only for the sender's own. The database stand-in answers as the row policy does for the
// signed-in person (conversations_read: their own rows, with an Agent they see); company_app_agents names the Agents
// they see, each with its profile.

const company=randomUUID(), person=randomUUID(), other=randomUUID();
const mira=randomUUID(), juno=randomUUID(), hidden=randomUUID();
const open=randomUUID();
// The person's own rows the policy lets through: one with Mira, one with Juno, one never sent (no session yet).
const mine=row=>({company_id:company,person_id:person,...row});
const own=[mine({id:randomUUID(),agent_id:mira,hermes_session_id:'20261206_101500_ab12cd'}),mine({id:randomUUID(),agent_id:juno,hermes_session_id:'gtmworks-5f0c'}),
 mine({id:randomUUID(),agent_id:mira,hermes_session_id:null}),mine({id:randomUUID(),agent_id:hidden,hermes_session_id:'20261206_090000_ffee00'}),mine({id:open,agent_id:mira,hermes_session_id:'20261206_080000_aa0000'})];
// Another Member's Conversation with Juno, as a wider policy than today's would hand it back: the person is asked for by id.
const theirs={company_id:company,person_id:other,id:randomUUID(),agent_id:juno,hermes_session_id:'20261206_070000_bb0000'};
// The Engine holds the sessions of these rows; a row whose first send never opened one keeps the id the database chose.
const placeholder=mine({id:randomUUID(),agent_id:mira,hermes_session_id:'gtmworks-6a1f0c2e-0000-4000-8000-000000000000'});
const engine={held:async(agent,session)=>[...own,theirs].some(row=>row.agent_id===agent&&row.hermes_session_id===session)?'found':'missing'};
function asPerson(rows=[...own,theirs,placeholder]) {
 const asked=[];
 return {asked,
  from:table=>{ assert.equal(table,'conversations'); const query={filters:[],select:()=>query,eq:(column,value)=>{ query.filters.push([column,value]); return query; },
   in:(column,values)=>{ asked.push({column,values}); const found=rows.filter(row=>values.includes(row[column])&&query.filters.every(([name,value])=>row[name]===value)); return Promise.resolve({data:found,error:null}); }}; return query; },
  // The Agents the person sees: Mira on the profile `chat`, Juno on `juno`. The hidden Agent is not among them.
  rpc:name=>{ assert.equal(name,'company_app_agents'); return Promise.resolve({data:[{agent:mira,profile:'chat'},{agent:juno,profile:'juno'}],error:null}); }};
}

test('a Conversation of the person\'s own, with any Agent they see, is linked as Hermes Desktop links a chat',async()=>{
 const linked=await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[own[0].id,own[1].id]},engine);
 assert.deepEqual(linked,{state:'ok',lines:['@session:chat/20261206_101500_ab12cd','@session:juno/gtmworks-5f0c']});
});

test('a Conversation the person may not link refuses the message, and nothing is linked',async()=>{
 const refused={state:'refused'};
 // Someone else's Conversation, even one the database would hand back, or one that does not exist.
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[theirs.id]},engine),refused);
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[randomUUID()]},engine),refused);
 // One with an Agent hidden from them now.
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[own[3].id]},engine),refused);
 // One whose first send never opened a session on the Engine: the Engine is asked, and it holds none.
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[placeholder.id]},engine),refused);
 // One with no session yet: there is nothing for the Agent to read.
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[own[2].id]},engine),refused);
 // The one the message is sent in, named twice, more than the most, or not an id.
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[open]},engine),refused);
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[own[0].id,own[0].id]},engine),refused);
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:Array.from({length:maxLinkedChats+1},()=>own[0].id)}),refused);
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:['chat/20261206_101500_ab12cd']},engine),refused);
 // A row whose session or profile would not read back as one line is refused, not written.
 const odd=[mine({id:own[0].id,agent_id:mira,hermes_session_id:'a b\n@url:https://x.example'})];
 assert.deepEqual(await linkedChatLines(asPerson(odd),{company,person,conversation:open,chats:[own[0].id]},engine),refused);
});

test('a message that links nothing asks the database nothing',async()=>{
 const db=asPerson();
 assert.deepEqual(await linkedChatLines(db,{company,person,conversation:open,chats:[]},engine),{state:'ok',lines:[]});
 assert.deepEqual(db.asked,[]);
});

test('a linked line reads back as its profile and session, and a page\'s links as the reader\'s own Conversations',async()=>{
 assert.deepEqual(linkedSession(sessionLine('chat','20261206_101500_ab12cd')),{profile:'chat',session:'20261206_101500_ab12cd'});
 assert.equal(linkedSession('@session:20261206_101500_ab12cd'),null);
 assert.equal(linkedSession('@session:chat/a b'),null);
 assert.equal(linkedSession('@url:https://tidewater.example'),null);
 const chats=await linkedChatsOf(asPerson(),company,['20261206_101500_ab12cd','20261206_101500_ab12cd','someone-elses']);
 assert.deepEqual([...chats],[['20261206_101500_ab12cd',own[0].id]]);
});

test('a message sent again carries its linked Conversations only while they are still the sender\'s to link',async()=>{
 const refs=['@session:chat/20261206_101500_ab12cd','@file:/tmp/brief.md'];
 assert.deepEqual(await linkedAgain(asPerson(),{company,person,conversation:open,refs},engine),{state:'ok',refs});
 // The Agent of the linked Conversation is hidden from them now, or the session is someone else's: the send is refused.
 assert.deepEqual(await linkedAgain(asPerson(),{company,person,conversation:open,refs:['@session:chat/20261206_090000_ffee00']},engine),{state:'refused'});
 assert.deepEqual(await linkedAgain(asPerson(),{company,person,conversation:open,refs:['@session:juno/20261206_070000_bb0000']},engine),{state:'refused'});
 // A message that linked nothing asks the database nothing.
 const db=asPerson();
 assert.deepEqual(await linkedAgain(db,{company,person,conversation:open,refs:['@url:https://tidewater.example']},engine),{state:'ok',refs:['@url:https://tidewater.example']});
 assert.deepEqual(db.asked,[]);
});

// "Link a conversation" (#3706, CRITIQUE Fix 1): a Team chat the person may read links too, named `team:<Agent>`, as the
// Agent's Bot Chat session the Engine holds now; an Agent they do not see is refused, and so is one whose chat cannot be read.
const teamEngine={...engine,teamSession:async agent=>agent===mira?{state:'found',session:'20261201_090000_c0ffee'}:agent===juno?{state:'missing'}:{state:'found',session:'20261201_090000_dead00'}};
test('a Team chat the person may read is linked as its Agent\'s Bot Chat session; another is refused',async()=>{
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[`team:${mira}`,own[1].id]},teamEngine),
  {state:'ok',lines:['@session:chat/20261201_090000_c0ffee','@session:juno/gtmworks-5f0c']});
 const refused={state:'refused'};
 // An Agent hidden from them, a Team chat the Engine holds none of, and a name that is no Agent's id.
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[`team:${hidden}`]},teamEngine),refused);
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[`team:${juno}`]},teamEngine),refused);
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:['team:lead']},teamEngine),refused);
 assert.deepEqual(await linkedChatLines(asPerson(),{company,person,conversation:open,chats:[`team:${mira}`,`team:${mira}`]},teamEngine),refused);
});
test('a message sent again keeps its linked Team chat while the person may still read it',async()=>{
 const refs=['@session:chat/20261201_090000_c0ffee'];
 assert.deepEqual(await linkedAgain(asPerson(),{company,person,conversation:open,refs},teamEngine),{state:'ok',refs});
});
test('a message sent again whose linked line is no Conversation of theirs and not the Team chat\'s session now is refused, not swapped for the Team chat (CodeRabbit on #3726)',async()=>{
 // A Conversation of Mira's since deleted: its session is no row's, and Mira's Team chat is another session.
 assert.deepEqual(await linkedAgain(asPerson(),{company,person,conversation:open,refs:['@session:chat/20261206_120000_0dd000']},teamEngine),{state:'refused'});
 // The sender's Conversations could not be read: refused, never read as none.
 const failing={...asPerson(),from:()=>{ const query={select:()=>query,eq:()=>query,in:()=>Promise.resolve({data:null,error:{message:'down'}})}; return query; }};
 assert.deepEqual(await linkedAgain(failing,{company,person,conversation:open,refs:['@session:chat/20261201_090000_c0ffee']},teamEngine),{state:'refused'});
});
test('a sent message\'s linked Team chat is read as team:<Agent> with its Agent\'s name while it is that Team chat still; any other line is named only',async()=>{
 const reader={rpc:()=>Promise.resolve({data:[{agent:mira,profile:'chat'},{agent:juno,profile:'juno'}],error:null}),
  from:table=>{ assert.equal(table,'hermes_agents'); const query={select:()=>query,eq:()=>query,in:(_,ids)=>Promise.resolve({data:[{id:mira,name:'Mira'},{id:juno,name:'Juno'}].filter(row=>ids.includes(row.id)),error:null})}; return query; }};
 const found=await linkedTeamChats(reader,company,['@session:chat/20261201_090000_c0ffee','@session:chat/20261206_120000_0dd000','@session:other/20261201_090000_c0ffee'],teamEngine);
 assert.deepEqual([...found],[['20261201_090000_c0ffee',{chat:`team:${mira}`,name:'Mira'}]]);
});
test('the linkable names a message carries: a Conversation\'s id, or a Team chat as team:<Agent id>',()=>{
 assert.equal(linkable(own[0].id),true); assert.equal(linkable(`team:${mira}`),true);
 assert.equal(linkable('team:lead'),false); assert.equal(linkable('chat/20261206_101500_ab12cd'),false); assert.equal(linkable(7),false);
});
