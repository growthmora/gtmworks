// The probe of #5939 (run.sh beside it, docs/engine-probes/outward-acts.md): an Agent's calls of an App, each ended another way, on
// the pinned Engine with gtmworks's plugin, and what of them is in the Company's main profile's data, read with gtmworks's own code.
import {randomUUID} from 'node:crypto';
import {docker,engine,fail,main,makeProfile,manage,must,sleep} from '../engine-stack/engine.mjs';
import {chooseTurn,openTurns,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';
import {createRoutine} from '../../../lib/engine/routines.mjs';
import {readOutwardActs} from '../../../lib/engine/plugin.mjs';

const hex=()=>randomUUID().replaceAll('-',''), company=hex(), MAIN=`co-${company}`, P=`ag-${hex()}`;
const on=(/** @type {string} */ profile)=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key}), scope=`?profile=${P}`;
const ads=(/** @type {string} */ tool)=>`mcp__meta_ads__${tool}`;
let bad=0;
const answer=(/** @type {string} */ id,/** @type {unknown} */ got,/** @type {unknown} */ want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const until=async(/** @type {string} */ what,/** @type {()=>any} */ find,seconds=60)=>{ for(const end=Date.now()+seconds*1000;;await sleep(100)) { const got=await find(); if(got) return got; if(Date.now()>end) fail(what,'nothing in time'); } };
const secret=`sk-proj-${'a1B2c3D4'.repeat(6)}`, hello='Hello Mona, your order is on its way and arrives on Tuesday.';
const acts=async()=>{ const read=/** @type {any} */(await readOutwardActs(on(MAIN),{limit:200})); return read.state==='found'?read.acts:fail('the acts',read.state); };

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(MAIN); await makeProfile(P);
 for(const name of ['meta-ads','sheets']) await must(`add ${name}`,manage(`/api/mcp/servers${scope}`,{method:'POST',body:{name,command:'python3',args:['/opt/probe/server.py'],auth:'none',profile:P}}));
 await must('the rules',manage(`/api/config${scope}`,{method:'PUT',body:{config:{skills:{external_dirs:[`/opt/data/shared/cs-${company}/skills`]},
  mcp_servers:{'meta-ads':{enabled:true},sheets:{enabled:true,trust:'untrusted'}},approvals:{tools:{[ads('send_email')]:'ask',[ads('stop')]:'deny'}}}}}));
 for(const server of ['meta-ads','sheets']) await must('its connection',manage(`/api/plugins/gtmworks/server-restarts${scope}`,{method:'POST',body:{server}}));

 /** One message that makes one call, in a private Conversation of its own, answered as asked, and the row it left. @param {string} tool @param {object} args @param {string} [choice] */
 const turn=async(tool,args,choice)=>{
  const had=(await acts()).length, conversation=randomUUID(); await openTurns(on(P),{conversation,session:null});
  const event=(/** @type {string} */ kind)=>until(`${kind} of ${tool}`,()=>turnEvents(conversation,0).find(one=>one.kind===kind),90);
  await sendTurn({conversation,text:`CALL ${tool} ${JSON.stringify(args)}\nREPLY done`});
  if(choice) { const ask=await event('asking'); await chooseTurn({conversation,turn:/** @type {any} */(ask).turn,request:/** @type {any} */(ask).ask.id,choice}); }
  await event('end');
  const now=await acts(); return now.length===had?null:now.length===had+1?now[0]:fail(tool,`${now.length-had} rows`);
 };
 const change={campaign_id:'120',status:'PAUSED',daily_budget:5000,currency:'EGP'};
 const done=await turn(ads('change'),change);
 answer('O1 a call that changes something, on a person\'s message',[done.state,done.agent===P,done.app,done.tool,done.marked,done.target,done.link,done.yes,done.place,done.fields,done.amount],
  ['done',true,'meta-ads','change',true,'campaign_id 120','https://ads.example.com/120','message','chat',[{name:'status',after:'PAUSED',before:'ACTIVE'},{name:'daily_budget',after:'5000'}],{name:'daily_budget',value:'5000',currency:'EGP'}]);
 const same=(/** @type {any} */ row)=>[row.state,row.app,row.tool,row.marked,row.target,row.fields,row.amount,row.yes];
 answer('O2 the same call through tool search leaves the same row',JSON.stringify(same(await turn('tool_call',{name:ads('change'),arguments:change})))===JSON.stringify(same(done)),true);
 const plain=await turn(ads('plain'),change); answer('O3 a tool with no mark',[plain.state,plain.marked],['done',false]);
 answer('O4 a tool marked read-only leaves none',await turn(ads('look'),{campaign_id:'120'}),null);
 const failed=await turn(ads('fail'),change); answer('O5 a call the App says failed',[failed.state,failed.why],['failed','Campaign 120 was not found']);
 const refused=await turn(ads('stop'),change); answer('O6 refused by a rule, before the tool',[refused.state,refused.why],['refused',`approvals.tools "${ads('stop')}"`]);
 const inside=await turn('mcp__sheets__change',{cell:'A1'},'deny'); answer('O7 refused inside the tool\'s own answer',[inside.state,/did not approve/.test(inside.why)],['refused',true]);
 const mail={to:'mona@example.com',body:hello,api_key:secret};
 const once=await turn(ads('send_email'),mail,'once'); answer('O8 a message, on a Permission request answered "Allow once"',[once.state,once.message,once.yes,once.fields.find((/** @type {any} */ one)=>one.name==='body')],['done',true,'request',{name:'body',chars:hello.length}]);
 const denied=await turn(ads('send_email'),{...mail,to:'nour@example.com'},'deny'); answer('O9 and one answered "Deny"',[denied.state,denied.yes],['refused','nobody']);
 await turn(ads('send_email'),mail,'always');
 const standing=await turn(ads('send_email'),mail); answer('O10 and after "Always allow"',[standing.state,standing.yes],['done','standing']);
 const blocks=await turn(ads('plain'),{campaign_id:'120',body:{paragraph:hello}}); answer('O15 words inside a body that is an object',blocks.fields,[{name:'body.paragraph',chars:hello.length}]);
 const lost=await turn(ads('lose'),change); answer('O11 the App\'s process ended in the middle of the call',lost.state,'unknown');

 const had=(await acts()).length;
 const {routine}=/** @type {any} */(await createRoutine(on(P),{name:'Budgets',prompt:`CALL ${ads('change')} ${JSON.stringify(change)}\nREPLY done`,schedule:'0 9 1 1 *'}));
 await must('run the Routine now',manage(`/api/cron/jobs/${routine.id}/trigger${scope}`,{method:'POST',body:{}}));
 const row=await until('the Routine\'s row',async()=>{ const now=await acts(); return now.length>had&&now[0].state!=='started'?now[0]:null; },180);
 answer('O12 a Routine with no person',[row.state,row.yes,row.place,row.placeId===routine.id],['done','nobody','routine',true]);

 // A search that finds none ends with 1, and one that breaks fails the probe. The whole store as its file holds it: neither the secret nor the message's words, nor the same table in the Agent's own profile.
 const inStore=(/** @type {string} */ words)=>docker('exec',engine.container,'sh','-c',`grep -rlaF -- ${JSON.stringify(words)} /opt/data/profiles/${MAIN}/plugin-data || [ $? = 1 ]`);
 answer('O13 the secret and the message\'s words are nowhere in the store',[inStore(secret),inStore(hello),inStore('mona@example.com')!==''],['','',true]);
 answer('O14 the Agent\'s own profile keeps none',docker('exec',engine.container,'sh','-c',`grep -rla outward_acts /opt/data/profiles/${P}/plugin-data || [ $? = 1 ]`),'');
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
 process.exit(0);
});
