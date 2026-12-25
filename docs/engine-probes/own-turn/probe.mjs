// The probe of the Turns the Engine starts by itself (run.sh beside it, docs/engine-probes/own-turn.md): in a private
// Conversation with the main Agent, whose session is marked for the Administrator all the time, a Turn a person's message
// started may read the team, and a Turn the Engine started may not. The messages go on the Engine's own chat socket as
// gtmworks sends them (lib/engine/turns.mjs). It exits non-zero when an answer is not as recorded.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {answerTurn,attachReference,forgetTurns,openTurns,rerunTurn,runCommand,sendTurn,steerTurn,turnEvents} from '../../../lib/engine/turns.mjs';
import {markOwnerSession} from '../../../lib/engine/plugin.mjs';

const MAIN=`co-${'1'.repeat(32)}`, ADMIN='20000000-0000-4000-8000-000000000001';
const conn={address:engine.run,managementAddress:engine.manage,profile:MAIN,key:engine.key};
const READ='CALL tool_call {"name":"gtmworks_read_team","arguments":{}}';
let bad=0;
const answer=(id,got,want)=>{ const said=JSON.stringify(got), same=said===JSON.stringify(want); if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${said}${same?'':` (recorded: ${JSON.stringify(want)})`}`); };
const until=async(what,test,most=30000)=>{ for(const by=Date.now()+most;;) { const got=await test(); if(got) return got; if(Date.now()>by) fail(what,'never came'); await sleep(250); } };

// One Conversation of its own for each question, so they are asked side by side.
async function chat() {
 const conversation=randomUUID();
 const opened=await openTurns(conn,{conversation,session:null}); if(opened.state!=='open') fail('open the session',JSON.stringify(opened));
 const {session}=opened;
 const mark=async()=>{ const marked=await markOwnerSession(conn,{session,person:ADMIN,seconds:3600,tools:['make'],members:[]}); if(marked.state!=='marked') fail('mark',marked.state); };
 const textOf=message=>typeof message.content==='string'?message.content:JSON.stringify(message.content??'');
 const messages=async()=>{ const read=await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${MAIN}&order=latest&limit=100`,{key:engine.key})); return (read.messages??read).toSorted((a,b)=>(a.id??0)-(b.id??0)); };
 // Each message the session holds that a Turn began with, and whether the team tool acted in that Turn.
 const turns=async()=>{ const all=[]; for(const one of await messages()) { if(one.role==='user') all.push({kind:one.display_kind??null,text:textOf(one),may:[]}); else if(one.role==='tool'&&/"success": ?(true|false)/.test(textOf(one))) all.at(-1)?.may.push(/"success": ?true/.test(textOf(one))); } return all; };
 const send=async text=>{ await mark(); const sent=await sendTurn({conversation,text}); if(!['started','queued'].includes(sent.state)) fail('send',JSON.stringify(sent)); return sent; };
 const ended=turn=>until('the Turn\'s end',()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===turn));
 // The Turn the Engine starts next, once it has called the tool.
 const own=async(what,known)=>(await until(what,async()=>{ const all=await turns(); return all.length>known&&all.at(-1).may.length?all:null; })).at(-1);
 return {conversation,session,mark,messages,turns,send,ended,own};
}

await main(async()=>{
 console.log(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(have.profiles??have).some(row=>row.name===MAIN)) await makeProfile(MAIN);
 const questions={
  async own() {
   const a=await chat();
   const first=await a.send(`DELAY 2\n${READ}\nREPLY one`);
   const second=await a.send(`${READ}\nREPLY two`);
   await a.ended(first.turn); await a.ended(second.turn);
   answer('N1 an Administrator\'s message, and one queued behind it',(await a.turns()).map(turn=>turn.may),[[true],[true]]);
   const row=(await a.messages()).findLast(one=>one.role==='user');
   await a.mark(); const again=await rerunTurn({conversation:a.conversation,row:row.id,text:`${READ}\nREPLY three`,latest:true});
   if(again.state!=='started') fail('run it again',JSON.stringify(again));
   await a.ended(again.turn);
   answer('N2 the message run again',(await a.turns()).at(-1).may,[true]);
  },
  async command() {
   const a=await chat();
   const sent=await a.send(`LATER ${READ}\nCALL terminal ${JSON.stringify({command:'sleep 3; echo built',background:true,notify_on_complete:true})}\nREPLY started`);
   await a.ended(sent.turn); await a.mark();
   answer('N3 the Turn after a background command ended',(await a.own('the command\'s Turn',1)).may,[false]);
   const next=await a.send(`${READ}\nREPLY mine`); await a.ended(next.turn);
   answer('N4 the Administrator\'s next message',(await a.turns()).at(-1).may,[true]);
  },
  async child() {
   const a=await chat();
   const sent=await a.send(`LATER ${READ}\nCALL delegate_task ${JSON.stringify({goal:'REPLY child done'})}\nREPLY parent done`);
   await a.ended(sent.turn); await a.mark();
   answer('N5 the Turn after a sub-agent ended',(await a.own('the sub-agent\'s Turn',1)).may,[false]);
  },
  async goal() {
   const a=await chat();
   const set=await runCommand({conversation:a.conversation,name:'/goal',arg:'Read the team',dispatch:true});
   if(!set.message) fail('/goal',JSON.stringify(set));
   await a.send(`LATER ${READ}\n${READ}\nREPLY begun\n${set.message}`);
   const [first,next]=await until('the goal\'s own Turn',async()=>{ const all=await a.turns(); return all[1]?.may.length?all:null; });
   await until('the goal cleared',async()=>(await runCommand({conversation:a.conversation,name:'/goal',arg:'clear',dispatch:true})).state==='output');
   answer('N6 a goal\'s first Turn, which the person\'s message starts, and the one it goes on in by itself',[first.may[0],next.may[0]],[true,false]);
  },
  async image() {
   const a=await chat();
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
   const staged=await attachReference({conversation:a.conversation,name:'dot.png',type:'image/png',body:png,image:true});
   if(staged.state!=='attached') fail('stage an image',JSON.stringify(staged));
   const sent=await a.send(`${READ}\nREPLY seen`); await a.ended(sent.turn);
   answer('N7 a message with an image',(await a.turns()).at(-1).may,[true]);
  },
  async question() {
   const a=await chat();
   const sent=await a.send(`CALL clarify ${JSON.stringify({questions:[{question:'Which team?',choices:['Ours','Theirs']}]})}\n${READ}\nREPLY answered`);
   const {ask}=await until('the question',()=>turnEvents(a.conversation,0).find(event=>event.kind==='asking'&&event.turn===sent.turn));
   const given=await answerTurn({conversation:a.conversation,turn:sent.turn,request:ask.id,answers:['Ours']}); if(given!=='answered') fail('answer the question',given);
   await a.ended(sent.turn);
   answer('N9 after the person answered a box in that same Turn',(await a.turns()).at(-1).may,[true]);
  },
  async steer() {
   const a=await chat();
   const sent=await a.send('DELAY 6\nREPLY one');
   // Not running until the Engine has begun the Turn, which a busy machine takes longer to do.
   await until('the steer taken',async()=>(await steerTurn({conversation:a.conversation,turn:sent.turn,text:`${READ}\nREPLY steered`})).state==='steered');
   answer('N8 words sent into a Turn that ended before reading them, which the Engine then starts a Turn with',(await a.own('the steer\'s Turn',1)).may,[false]);
  },
 };
 // All of them, or those named (`node probe.mjs goal steer` on a stack that is up).
 const asked=process.argv.slice(2);
 await Promise.all(Object.entries(questions).filter(([name])=>!asked.length||asked.includes(name)).map(([,ask])=>ask()));
 forgetTurns();
 if(bad) fail(`${bad} answer(s)`,'something else than recorded');
 console.log('every answer is as recorded');
});
