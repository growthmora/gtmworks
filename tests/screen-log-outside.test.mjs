import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { companyAsked } from './screen-asked.mjs';

// #5939: the Activity log's filter of what Agents changed outside, through its own route over a fake Engine whose plugin keeps
// the lines (lib/log-outside.ts): whose lines a reader is given, and where each may lead them.
const {GET}=await import('../app/api/screens/log/route.ts');
const {companyProfile}=await import('../lib/agent-toolsets.mjs');
const {createRoutine}=await import('../lib/engine/routines.mjs');

const place=await companyAsked(); const {company,agent,profile,people,rows,engine}=place;
after(()=>engine.close());
engine.settings.bundledPlugin=true;
const {agent:ads,profile:adsProfile,at}=place.ownAgent('Ads');
const main=companyProfile(company); engine.settings.profiles.set(main,{soul:'',provider:'auto',model:'',key:engine.settings.key,config:{},credentials:{}});
const {routine}=/** @type {any} */(await createRoutine(at,{name:'Budgets',prompt:'Check the budgets',schedule:'0 9 * * *'}));
// A private chat is its own person's, and every Administrator's (conversations_read).
rows.conversations.push({id:'chat-of-sam',company_id:company,person_id:people.manager,agent_id:ads,hermes_session_id:'s-sam'});
const now=Date.now()/1000;
/** @param {number} seq @param {object} said */
const act=(seq,said)=>({seq,id:`a${seq}`,at:now-100+seq,ended:now,agent:adsProfile,agent_name:'Ads',place:'chat',place_id:'s-sam',board:'',sessions:['s-now','s-sam'],app:'meta-ads',tool:'update_entities',
 marked:true,message:false,target:'campaign_id 120',fields:[{name:'status',after:'PAUSED',before:'ACTIVE'}],amount:null,link:'https://ads.example.com/120',state:'done',why:'',yes:'message',yes_id:'uid-7',...said});
beforeEach(()=>{ engine.settings.outwardActsFail=false; engine.settings.outwardActs=[
 act(1,{}),act(2,{place:'team',sessions:['t']}),act(3,{place:'routine',place_id:routine.id,sessions:[],yes:'nobody',state:'refused',why:'approvals.tools "x"'}),
 act(4,{place:'routine',place_id:'abcdef123456',sessions:[]}),act(5,{agent:profile,agent_name:'Mira',app:'unknown-app',sessions:['gone']}),
 act(6,{agent:`ag-${'f'.repeat(32)}`,agent_name:'Hidden or gone',place:'team',sessions:[]}),
]; });
const log=async(/** @type {string} */ who,query='')=>{ const {status,body}=await place.ask(GET,who,`?slug=saltmarsh&kind=outside${query}`); assert.equal(status,200,JSON.stringify(body)); return body.data; };
const ids=(/** @type {any} */ data)=>data.outside.entries.map((/** @type {any} */ entry)=>entry.id);

test('the filter gives these lines newest first and no row of the Company\'s log',async()=>{
 rows.company_log.push({id:1,company_id:company,created_at:new Date().toISOString(),actor_kind:'person',actor_id:people.owner,subject:'company',action:'other',details:{}});
 const data=await log('owner');
 assert.deepEqual([data.entries,ids(data),data.count,data.total,data.filter.kind,data.outside.state],[[],[6,5,4,3,2,1],6,6,'outside','read']);
 const first=data.outside.entries[5];
 assert.deepEqual([first.who.name,first.app,first.tool,first.state,first.fields],['Ads','Meta Ads','update_entities','done',[{name:'status',after:'PAUSED',before:'ACTIVE'}]]);
 assert.equal(JSON.stringify(data).includes('uid-7')||JSON.stringify(data).includes('s-sam'),false,'nothing of the chat but the way to it');
 // The log without the filter says nothing of them.
 const all=(await place.ask(GET,'owner','?slug=saltmarsh')).body.data;
 assert.equal(all.outside,undefined); assert.equal(all.entries.length,1);
});

test('a line of an Agent the reader does not see, or that is gone, is an Administrator\'s alone',async()=>{
 for(const role of ['manager','contributor','viewer']) { const data=await log(role); assert.deepEqual([ids(data),data.total],[[5,4,3,2,1],5],role); }
 const gone=(await log('owner')).outside.entries[0];
 assert.deepEqual([gone.who.id,gone.who.name,gone.open],[null,'Hidden or gone',undefined]);
});

test('a line leads to its chat, its Team chat or its Routine, for a reader who may open it',async()=>{
 const open=async(/** @type {string} */ who)=>Object.fromEntries((await log(who)).outside.entries.map((/** @type {any} */ entry)=>[entry.id,entry.open]));
 const owner=await open('owner');
 assert.equal(owner[1],'/c/saltmarsh/conversations/chat-of-sam'); assert.equal(owner[2],`/c/saltmarsh/team/${ads}`);
 assert.match(owner[3],new RegExp(`section=routines&agent=${ads}&routine=${routine.id}`)); assert.equal(owner[4],undefined,'a Routine the Engine no longer holds');
 assert.equal(owner[5],undefined,'a chat nobody reads here');
 const held=rows.conversations.splice(0);
 try { const other=await open('contributor'); assert.equal(other[1],undefined,'a chat they may not read'); assert.equal(other[2],`/c/saltmarsh/team/${ads}`); } finally { rows.conversations.push(...held); }
});

test('the other filters narrow them: whose, when, and the older ones',async()=>{
 assert.deepEqual(ids(await log('owner',`&who=a:${ads}`)),[4,3,2,1]); assert.deepEqual(ids(await log('owner',`&who=a:${agent}`)),[5]);
 for(const who of ['s',`p:${people.owner}`]) { const data=await log('owner',`&who=${who}`); assert.deepEqual([ids(data),data.total],[[],0],`${who} acts outside by no Agent's hand`); }
 engine.settings.outwardActs=Array.from({length:60},(_,at)=>act(at+1,at<5?{at:now-20*86400}:{}));
 const first=await log('owner'); assert.deepEqual([ids(first).length,first.count,first.next,first.below],[50,60,'11',false]);
 const older=await log('owner','&before=11'); assert.deepEqual([ids(older),older.next,older.below],[[10,9,8,7,6,5,4,3,2,1],null,true]);
 assert.equal((await log('owner','&period=7&tz=UTC')).count,55);
});

test('an Engine that does not answer, or is from before this release, is said to be unread, and one that kept none is not',async()=>{
 engine.settings.outwardActsFail=true;
 assert.deepEqual((await log('owner')).outside,{state:'unread',entries:[]});
 engine.settings.outwardActsFail=false; const {bundledPlugin}=engine.settings; engine.settings.bundledPlugin=false;
 try { assert.deepEqual((await log('owner')).outside,{state:'unread',entries:[]}); } finally { engine.settings.bundledPlugin=bundledPlugin; }
 engine.settings.outwardActs=[]; assert.deepEqual((await log('owner')).outside,{state:'read',entries:[]});
});
