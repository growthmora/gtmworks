import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, engineRecord } from './engine-records.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { madeAgentTool } from '../lib/agent-acts.mjs';
import { readRunEvents, startSessionRun } from '../lib/engine/runs.mjs';
import { liveLines } from '../lib/live-steps.mjs';
import { startConversationTurn } from '../lib/conversation-start.mjs';
import { forgetTurns, turnEvents } from '../lib/engine/turns.mjs';
import { forgetOwnerMarks } from '../lib/owner-marks.mjs';

// #886 against the Hermes wire fake: only an Owner makes Agents, and the main Agent's plugin tool holds that line. A send
// as someone who is not an active Owner makes nothing; an Owner who stops being one has their marks taken off, and their
// next ask in the same Conversation is refused; a mark past its short life is refused until the Owner's next message sets
// it again; a taken name and an Engine that cannot make the profile are refused with their reason; and an Owner of one
// Company makes Agents on that Company's Engine only.
const companyA='10000000-0000-0000-0000-00000000886a';
const companyB='10000000-0000-0000-0000-00000000886b';
const owner='20000000-0000-0000-0000-000000000001';
after(()=>forgetTurns());
const leadA='a8860000-0000-0000-0000-00000000000a';
const leadB='a8860000-0000-0000-0000-00000000000b';
const asked={name:'SEO',speciality:'Writes the blog for search.',instructions:'You write the blog for search.'};
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});

/** A Company's main Agent's profile, with gtmworks's plugin loaded as the install loads it (#1056). */
async function withPlugin(fake,company) {
 const main=companyProfile(company);
 const config=profileConfig(main);
 assert.equal((await provideProfile(install(fake),{name:main,soul:'',config})).state,'configured');
 fake.settings.bundledPlugin=true;
 fake.settings.agentAsks=input=>input.startsWith('Make')?asked:null;
}

/**
 * The sender's database, as start_engine_conversation answers it: `owner` says whether the sender is an active Owner now,
 * and `agents` what company_app_agents answers for the Company (its main Agent alone by default).
 */
function reader(company,lead,session,who,agents=[{agent:lead,name:'Lead',profile:companyProfile(company),main:true,own:true}]) {
 return {
  from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:{id:lead},error:null}),then:(done)=>done({data:[{id:lead,name:'Lead',is_default:true}],error:null})}; return chain; },
  rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
   if(name==='start_engine_conversation') return {data:{state:'engine',agent:args?.agent??lead,session,note:null,owner:who.owner},error:null};
   if(name==='company_app_agents') return {data:agents,error:null};
   return {data:null,error:null};
  }};
}
const service={rpc:async()=>({error:null})};

/** One send in the Conversation as its Turn on the Engine's socket (#1511), played to its end: the make tool's step, and
 * the tool's own answer to the main Agent (`reply`: its refusal's words, or empty once it made the Agent). The session is
 * one the Engine holds already, so the Turn runs on that stored id. */
async function ask(fake,company,lead,session,who,key,name=asked.name) {
 if(!fake.settings.sessions.has(session)) fake.settings.sessions.set(session,{profile:companyProfile(company),messages:[]});
 const conversation=`c-${session}`;
 const started=await startConversationTurn(reader(company,lead,session,who),service,{company,person:owner,conversation,agent:lead,
  message:`CALL ${madeAgentTool} ${JSON.stringify({...asked,name})}\nREPLY done`,sendKey:key});
 assert.equal(started.state,'started');
 const turn=started.state==='started'?started.run:'';
 const of=()=>turnEvents(conversation,0).filter(event=>event.turn===turn);
 for(const ends=Date.now()+5000;!of().some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
 const steps=new Map(); for(const event of of()) if(event.kind==='step') steps.set(event.step.call,{tool:event.step.tool,state:event.step.state});
 const told=fake.settings.sessions.get(session)?.messages.filter(message=>message.role==='tool'&&message.tool_name===madeAgentTool).at(-1);
 const answer=told?JSON.parse(String(told.content)):null;
 return {step:[...steps.values()],reply:answer?.success===false?String(answer.error):''};
}
// The main Agent of a Run says what the tool answered, as the real one does from its instructions.
const sayingTheTool=fake=>{ fake.settings.reply=(input,_answers,_choices,told)=>told.map(answer=>answer.success?`Made ${answer.name}.`:answer.error).join(' ')||`Reply to: ${input}`; };

test('a send by someone who is not an Owner makes no Agent, and the tool tells the main Agent only an Administrator makes one', async () => {
 const fake=await engineServing(companyA);
 try {
  await withPlugin(fake,companyA);
  const {step,reply}=await ask(fake,companyA,leadA,`gtmworks-${crypto.randomUUID()}`,{owner:false},'k1');
  assert.deepEqual(step,[{tool:madeAgentTool,state:'failed'}]);
  assert.match(String(reply),/Only an Administrator of this Company can make an Agent\. Ask an Administrator to make it\./);
  assert.deepEqual(fake.settings.agentsMade,[]);
  assert.deepEqual([...(fake.settings.ownerSessions.get(companyProfile(companyA))?.keys()??[])],[],'nothing marked');
 } finally { await fake.close(); }
});

test('an Owner who stops being one has their marks taken off, and their next ask in the same Conversation is refused', async () => {
 const fake=await engineServing(companyA);
 try {
  await withPlugin(fake,companyA);
  const session=`gtmworks-${crypto.randomUUID()}`;
  const who={owner:true};
  assert.deepEqual((await ask(fake,companyA,leadA,session,who,'k1')).step,[{tool:madeAgentTool,state:'done'}]);
  // The Role is changed: gtmworks takes the person's marks off, and the next send is no longer an Owner's.
  assert.deepEqual(await forgetOwnerMarks(reader(companyA,leadA,session,who),{company:companyA,person:owner}),{state:'forgotten',removed:1});
  who.owner=false;
  const {step,reply}=await ask(fake,companyA,leadA,session,who,'k2','Ads');
  assert.deepEqual(step,[{tool:madeAgentTool,state:'failed'}]);
  assert.match(String(reply),/Only an Administrator/);
  assert.equal(fake.settings.agentsMade.length,1,'only the ask made while an Owner');
 } finally { await fake.close(); }
});

test('a mark past its short life is refused, and the Owner\'s next message sets it again', async () => {
 const fake=await engineServing(companyA);
 try {
  await withPlugin(fake,companyA); sayingTheTool(fake);
  const session=`gtmworks-${crypto.randomUUID()}`;
  const main=companyProfile(companyA);
  // A mark set a while ago, whose life has ended: an ask in that session with no new mark is refused.
  const on=fake.settings.ownerSessions.get(main)??new Map(); fake.settings.ownerSessions.set(main,on);
  on.set(session,{person:owner,until:Date.now()/1000-1});
  fake.settings.agentAsks=()=>asked;
  const run=/** @type {string} */(await startSessionRun({...install(fake),profile:main,session,input:'Make me an SEO agent',idempotencyKey:'k1'}));
  for await(const _ of liveLines(run,readRunEvents({...install(fake),profile:main,run}),{reply:true})) { /* played */ }
  assert.match(String(fake.settings.runs.find(one=>one.id===run)?.output),/Only an Administrator/);
  assert.deepEqual(fake.settings.agentsMade,[]);
  // The Owner's next message marks the session again first, and the Agent is made.
  assert.deepEqual((await ask(fake,companyA,leadA,session,{owner:true},'k2')).step,[{tool:madeAgentTool,state:'done'}]);
  assert.equal(fake.settings.agentsMade.length,1);
 } finally { await fake.close(); }
});

test('a name already taken and an Engine that cannot make the profile are refused with their reason, and no Agent appears', async () => {
 const fake=await engineServing(companyA);
 try {
  await withPlugin(fake,companyA);
  const session=`gtmworks-${crypto.randomUUID()}`;
  fake.settings.profiles.set('ag-c8860000000000000000000000000001',{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{},display_name:'SEO',description:'Writes the blog.'});
  const taken=await ask(fake,companyA,leadA,session,{owner:true},'k1');
  assert.deepEqual(taken.step,[{tool:madeAgentTool,state:'failed'}]);
  assert.equal(taken.reply,'An Agent named SEO already exists. Choose another name.');
  fake.settings.profiles.delete('ag-c8860000000000000000000000000001');
  fake.settings.agentMakeFails='OSError: No space left on device';
  const failed=await ask(fake,companyA,leadA,session,{owner:true},'k2');
  assert.deepEqual(failed.step,[{tool:madeAgentTool,state:'failed'}]);
  assert.equal(failed.reply,'The Engine could not make the Agent: OSError: No space left on device.');
  assert.deepEqual(fake.settings.agentsMade,[]);
 } finally { await fake.close(); }
});

test('an Owner of Company A makes Agents in Company A\'s Engine only', async () => {
 const fakeA=await engineServing(companyA);
 const fakeB=await engineServing(companyB);
 try {
  await withPlugin(fakeA,companyA); await withPlugin(fakeB,companyB);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.deepEqual((await ask(fakeA,companyA,leadA,session,{owner:true},'k1')).step,[{tool:madeAgentTool,state:'done'}]);
  assert.equal(fakeA.settings.agentsMade.length,1);
  assert.deepEqual(fakeB.settings.agentsMade,[]);
  // The mark is on Company A's main Agent alone: the same session on Company B's Engine is refused.
  assert.deepEqual([...(fakeB.settings.ownerSessions.get(companyProfile(companyB))?.keys()??[])],[]);
  assert.deepEqual([...(fakeA.settings.ownerSessions.get(companyProfile(companyA))?.keys()??[])],[session]);
  // Taking the Owner's marks off in Company B leaves Company A's in place.
  assert.equal((await forgetOwnerMarks(reader(companyB,leadB,session,{owner:false}),{company:companyB,person:owner})).state,'forgotten');
  assert.deepEqual([...(fakeA.settings.ownerSessions.get(companyProfile(companyA))?.keys()??[])],[session]);
 } finally { engineRecord(companyB,null); await fakeA.close(); await fakeB.close(); }
});

test('an Owner who chatted with an Agent of its own loses that Agent\'s mark too', async () => {
 // #1133: an Owner's Conversation is marked on whichever Agent's profile it is with, so losing the Role takes the mark off
 // every profile of the Company that can hold one, not the main Agent's alone.
 const fake=await engineServing(companyA);
 try {
  await withPlugin(fake,companyA);
  const writerA='a8860000-0000-0000-0000-00000000001a';
  const own=`ag-${'c'.repeat(32)}`;
  assert.equal((await provideProfile(install(fake),{name:own,soul:'',config:profileConfig(own)})).state,'configured');
  const agents=[{agent:leadA,name:'Lead',profile:companyProfile(companyA),main:true,own:true},{agent:writerA,name:'Writer',profile:own,main:false,own:true}];
  const session=`gtmworks-${crypto.randomUUID()}`;
  const who={owner:true};
  fake.settings.sessions.set(session,{profile:own,messages:[]});
  const started=await startConversationTurn(reader(companyA,leadA,session,who,agents),service,{company:companyA,person:owner,conversation:`c-${session}`,agent:writerA,message:'REPLY Hello.',sendKey:'k1'});
  assert.equal(started.state,'started');
  assert.deepEqual([...(fake.settings.ownerSessions.get(own)?.keys()??[])],[session],'the Owner\'s mark is on the Agent\'s own profile');
  who.owner=false;
  assert.deepEqual(await forgetOwnerMarks(reader(companyA,leadA,session,who,agents),{company:companyA,person:owner}),{state:'forgotten',removed:1});
  assert.deepEqual([...(fake.settings.ownerSessions.get(own)?.keys()??[])],[],'the mark is taken off it');
 } finally { await fake.close(); }
});
