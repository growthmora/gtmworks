// Probe of #5444: what gtmworks's own code (lib/engine/turns/) does in a session whose transcript is longer than one frame it
// takes, on a throwaway Engine of the pinned image with the fake model. Run it through long.sh beside it. It prints part 27 of
// docs/engine-probes/conversation-socket.md: one line per answer, with no ids and no times.
import {randomUUID} from 'node:crypto';
import {engine,main,must,manage,makeProfile,sleep,fail} from '../engine-stack/engine.mjs';
import {bodyLimit} from '../../../lib/engine/transport.mjs';
import {importSessions,readRowsBack} from '../../../lib/engine/sessions.mjs';
import {branchTurns,forgetTurns,openTurn,openTurns,rerunTurn,sendTurn,turnEvents,turnUid} from '../../../lib/engine/turns.mjs';
import {call} from '../../../lib/engine/turns/socket.mjs';
import {chatOf} from '../../../lib/engine/turns/chats.mjs';

const PROFILE='long';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage,profile:PROFILE};
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const until=async(done,what)=>{ for(const end=Date.now()+60000;;) { const got=await done(); if(got) return got; if(Date.now()>end) fail(what,'nothing in 60 s'); await sleep(50); } };
// The lines gtmworks writes of a frame it dropped are counted, not printed.
let dropped=0; console.error=(write=>(...said)=>String(said[0]).includes('engine_frame_dropped')?void dropped++:write(...said))(console.error);
const refusal=got=>got.then(()=>'taken',error=>`error ${error.code}: ${String(error.message).split(' — ')[0]}`);

await main(async()=>{
 console.log(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 console.log('--- 27. a session longer than one frame');
 const reply='a long reply '.repeat(3000); const start=Math.floor(Date.now()/1000)-1000;
 const messages=Array.from({length:240},(_,at)=>({role:at%2?'assistant':'user',content:at%2?`${at} ${reply}`:`Message ${at/2}`,timestamp:start+at}));
 // The Engine compacts a session this long as a Turn of it runs, so each part that needs it whole has one of its own.
 const long=async()=>{
  const session=`long-${randomUUID().slice(0,8)}`; const conversation=randomUUID();
  const made=await importSessions(connection,{requestId:randomUUID(),sessions:[{id:session,source:'tui',model:'fake-model',started_at:start,messages}]});
  if(made.state!=='imported') fail('import the session',JSON.stringify(made));
  const opened=await openTurns(connection,{conversation,session}); const chat=chatOf(conversation);
  const rows=async()=>{ const read=await readRowsBack(connection,session,()=>false); if(read.state!=='found') fail('read its rows',read.state); return read.rows; };
  const people=async()=>(await rows()).filter(row=>row.role==='user'&&row.display_kind!=='hidden');
  const ended=turn=>until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===turn)&&!chat.settling,'the Turn to end');
  const rerun=async(asked,text,latest)=>{ const done=await rerunTurn({conversation,row:asked.id,text,latest}); if(done.state==='started') await ended(done.turn); return done.state; };
  return {conversation,opened,chat,rows,people,ended,rerun};
 };
 const one=await long(); const {conversation,chat}=one;
 answer('27.1','its transcript is longer than a frame',JSON.stringify(messages).length>bodyLimit);
 answer('27.1','opened',one.opened.state);

 dropped=0; const refused=await call(chat.link,'session.history',{session_id:chat.live}).then(()=>'answered',error=>error.message);
 answer('27.2','session.history',`${refused}, frames dropped: ${dropped}`);
 answer('27.3','session.branch_whole with a count',await refusal(call(chat.link,'session.branch_whole',{session_id:chat.live,count:3,idempotency_key:randomUUID()})));

 dropped=0; const branch={conversation,person:'p',branch:randomUUID(),count:230,name:'A long branch'};
 const branched=await branchTurns(branch); const again=await branchTurns(branch);
 answer('27.4','a branch at 230 of its 240 messages, gtmworks\'s own',`${branched.state}, count ${branched.count}, frames dropped: ${dropped}`);
 answer('27.4','asked again is the same session',branched.session===again.session);
 if(branched.state==='branched') {
  const copy=await readRowsBack({...connection},branched.session,()=>false);
  answer('27.4','it holds',copy.state==='found'?`${copy.rows.filter(row=>['user','assistant'].includes(row.role)).length} messages, the last "${copy.rows.at(-1).content.slice(0,16)}"`:copy.state);
 }

 answer('27.5','Regenerate of its newest message',await one.rerun((await one.people()).at(-1),'REPLY regenerated',true));
 answer('27.5','the session ends with',(await one.rows()).slice(-2).map(row=>`${row.role} "${row.content}"`).join(', '));

 const first=await sendTurn({conversation,text:'DELAY 2\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'REPLY second'});
 await one.ended(second.turn); const uid=await until(()=>turnUid(conversation,second.turn),'the queued message\'s uid');
 answer('27.6','a message sent while a Turn ran is',`${second.state}; the message it is known by holds "${(await one.people()).find(row=>row.message_uid===uid)?.content}"`);

 const two=await long(); const [start0,,,,,,,,,,tenth]=await two.people();
 answer('27.7','Regenerate of a message that is not the newest',await two.rerun(tenth,'REPLY no',true));
 answer('27.7',`Rerun of "${tenth.content}"`,await two.rerun(tenth,'REPLY from there',false));
 answer('27.7','the person\'s messages are now',`${(await two.people()).length}, the last "${(await two.people()).at(-1).content}"`);
 answer('27.8',`Rerun of the first, "${start0.content}"`,await two.rerun(start0,'REPLY from the start',false));
 answer('27.8','the person\'s messages are now',(await two.people()).map(row=>`"${row.content}"`).join(', '));
 forgetTurns();
});
