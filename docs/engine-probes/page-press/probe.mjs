// The probe of #4565 (run.sh beside it, docs/engine-probes/page-press.md): in a private Conversation with the main Agent, the Turn a
// press started has no Administrator's right, also when the session is marked for the Administrator before it and while it
// runs. The messages go on the Engine's own chat socket as gtmworks sends them (lib/engine/turns.mjs). It exits non-zero when an
// answer is not as recorded.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {forgetTurns,openTurns,sendTurn,turnEvents} from '../../../lib/engine/turns.mjs';
import {markOwnerSession} from '../../../lib/engine/plugin.mjs';
import {pressMark,pressOf} from '../../../lib/page-press.mjs';

const MAIN=`co-${'1'.repeat(32)}`, ADMIN='20000000-0000-4000-8000-000000000001';
const conn={address:engine.run,managementAddress:engine.manage,profile:MAIN,key:engine.key};
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };

await main(async()=>{
 console.log(`engine ${engine.image}`);
 await makeProfile(MAIN);
 const conversation=randomUUID();
 const opened=await openTurns(conn,{conversation,session:null}); if(opened.state!=='open') fail('open the session',JSON.stringify(opened));
 const {session}=opened;
 const mark=async()=>{ const marked=await markOwnerSession(conn,{session,person:ADMIN,seconds:3600,tools:['make'],members:[]}); if(marked.state!=='marked') fail('mark',marked.state); };
 const messages=async()=>{ const read=await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${MAIN}&order=latest&limit=100`,{key:engine.key})); return (read.messages??read).toSorted((a,b)=>(a.id??0)-(b.id??0)); };
 const textOf=message=>typeof message.content==='string'?message.content:JSON.stringify(message.content??'');
 // The Engine writes a warning after a second answer that is the first's again, so only its opening is read.
 // One Turn that reads the team, twice when `slow`, and what each call answered. `meanwhile` runs once the Turn has begun.
 const turn=async(pressed,{slow=false,meanwhile}={})=>{
  const read='CALL tool_call {"name":"gtmworks_read_team","arguments":{}}', word=`done ${randomUUID().slice(0,8)}`;
  const sent=await sendTurn({conversation,text:`${pressed?`${pressMark('plan.html')}\n`:''}${slow?'DELAY 3\n':''}${read}\n${slow?`${read}\n`:''}REPLY ${word}`});
  if(sent.state!=='started') fail('send',JSON.stringify(sent));
  if(meanwhile) { await sleep(1000); await meanwhile(); }
  for(let i=0;!turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn);i+=1) { if(i>240) fail('the Turn','no end in time'); await sleep(250); }
  const all=await messages(); const at=all.findLastIndex(one=>one.role==='user');
  if(!all.slice(at).some(one=>one.role==='assistant'&&textOf(one).includes(word))) fail('the Turn','no reply');
  return {asked:textOf(all[at]),may:all.slice(at).filter(one=>one.role==='tool').map(one=>/^\{"success": ?true/.test(textOf(one)))};
 };
 await mark(); answer('P1 an Administrator\'s own message',(await turn(false)).may,[true]);
 await mark(); const press=await turn(true); answer('P2 a press, the session still marked',press.may,[false]);
 answer('P2 the message the Engine keeps',pressOf(press.asked)?.page,'plan.html');
 answer('P3 a press, the session marked again while its Turn runs',(await turn(true,{slow:true,meanwhile:mark})).may,[false,false]);
 await mark(); answer('P4 the Administrator\'s next own message',(await turn(false)).may,[true]);
 forgetTurns();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
