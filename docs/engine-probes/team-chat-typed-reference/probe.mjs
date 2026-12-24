// Is a reference typed in a Team chat words to the Engine? On a throwaway Engine of the pinned image with gtmworks's plugin,
// its managed configuration and the fake model; run.sh beside it, docs/engine-probes/team-chat-typed-reference.md. A person's
// words are sent as gtmworks sends them (lib/reference-text.mjs `asWords`), an Agent's by Hermes's own `message_agent`, and
// what the Engine read for the turn is seen in the message it kept. It exits non-zero when an answer is not as recorded.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,docker,sleep} from '../engine-stack/engine.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';
import {asTyped,asWords} from '../../../lib/reference-text.mjs';

const ONE=`ag-${'1'.repeat(32)}`, TWO=`ag-${'2'.repeat(32)}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
let bad=0;
const answer=(id,got,want)=>{ const same=got===want; if(!same) bad++; console.log(`${same?'':'ANSWER CHANGED '}${id}: ${got}${same?'':` (recorded: ${want})`}`); };
const textOf=message=>typeof message.content==='string'?message.content:JSON.stringify(message.content??'');
const rows=async(profile,session)=>(await must('read the session',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=oldest&limit=200`))).messages;
// The message a turn was started by, once its reply is there.
const turnOf=async(profile,session,mark)=>{
 for(let i=0;i<240;i++) { const all=await rows(profile,session); const at=all.findIndex(one=>one.role==='user'&&textOf(one).includes(mark)); if(at>=0&&all.slice(at).some(one=>one.role==='assistant'&&textOf(one))) return textOf(all[at]); await sleep(250); }
 return fail(`the turn of ${mark}`,'nothing in time');
};

await main(async()=>{
 console.log(`engine ${engine.image}`);
 for(const name of [ONE,TWO]) { await makeProfile(name); await must('its settings',manage(`/api/config?profile=${name}`,{method:'PUT',body:{config:profileConfig(name)}})); }
 const one=(await openBotChat(conn(ONE),{name:'One'})).session, two=(await openBotChat(conn(TWO),{name:'Two'})).session;
 const held=`/opt/data/profiles/${ONE}/attachments`, words='Launch on Sunday';
 docker('exec','-u','10000',engine.container,'sh','-c',`mkdir -p ${held} && printf '${words}' > ${held}/brief.txt`);
 const file=`@file:${held}/brief.txt`;
 const read=text=>text.includes(words)?'read':/--- (Attached Context|Context Warnings) ---/.test(text)?'looked for':'words';
 const send=async input=>{ const mark=`m-${randomUUID().slice(0,8)}`; const run=await sendBotChat(conn(ONE),{session:one,input:`${input(mark)}\nREPLY ok`,idempotencyKey:randomUUID()}); if(typeof run!=='string') fail('send',JSON.stringify(run)); return turnOf(ONE,one,mark); };

 answer('T1 the line gtmworks writes for an attached file',read(await send(mark=>`${file}\n\n${asWords(`Message from Mona: ${mark}`)}`)),'read');
 for(const [id,typed] of [['T2 a file',file],['T3 a folder',`@folder:${held}`],['T4 a file of the Agent\'s own folder','@file:brief.txt'],['T5 the changes',"@diff and @staged"],['T6 the history','@git:2']]) {
  const kept=await send(mark=>asWords(`Message from Mona: ${mark} see ${typed}`));
  answer(`${id} typed in the words`,`${read(kept)}, ${asTyped(kept).includes(typed)?'kept as typed':'changed'}`,'words, kept as typed');
 }
 const mark=`m-${randomUUID().slice(0,8)}`;
 const message=`${mark} see ${file}`;
 const run=await sendBotChat(conn(ONE),{session:one,input:asWords(`Message from Mona: ask them`)+`\nCALL message_agent ${JSON.stringify({target:`@${TWO}`,message}).replace(/@file:/g,'@\\u0066ile:')}\nREPLY asked`,idempotencyKey:randomUUID()});
 if(typeof run!=='string') fail('send',JSON.stringify(run));
 const got=await turnOf(TWO,two,mark);
 answer('T7 a file named in what one Agent writes to another',`${read(got)}, ${asTyped(got).includes(message)?'kept as written':'changed'}`,'words, kept as written');
 if(bad) fail('the answers of docs/engine-probes/team-chat-typed-reference.md',`${bad} differ`);
 console.log('every answer is as recorded');
});
process.exit(process.exitCode??0);
