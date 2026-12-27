// The other half of the probe of #5402, run after probe.mjs by run.sh: the box as gtmworks's own server holds it, over the pinned
// Engine and not over a fake, in a private Conversation and in a Team chat, whose Turn a Run begins and whose request comes by the
// plugin's own route. The last box is left alone until Hermes's own limit of 180 seconds ends it, which is why this half takes over
// three minutes. Before it, the Conversation that opened the Screen's browser is closed while the Team chat has a page in it
// (#5422). A verdict other than docs/engine-probes/vault.md's exits non-zero.
import {randomUUID} from 'node:crypto';
import {docker,engine,fail,imageLine,main,manage,must,sleep} from '../engine-stack/engine.mjs';
import {provideAgent} from '../../../lib/engine/agents.mjs';
import {openBotChat,sendBotChat} from '../../../lib/engine/bot-chat.mjs';
import {chatOf} from '../../../lib/engine/turns/chats.mjs';
import {call as tell} from '../../../lib/engine/turns/socket.mjs';
import {forgetTurns,forgetWatches,giveSignIn,giveTeamSignIn,openTurns,sendTurn,teamChatKey,turnEvents,watchTeamChat} from '../../../lib/engine/turns.mjs';

const sandbox=process.env.SANDBOX_CONTAINER;
if(!sandbox) { console.error('run this through run.sh'); process.exit(2); }
// The Agent probe.mjs left with the Company's one Screen.
const T=`ag-${'a'.repeat(32)}`, agent=randomUUID(), conversation=randomUUID();
const at={address:engine.run,managementAddress:engine.manage,key:engine.key,profile:T};
const check=(label,ok,why)=>{ console.log(`${ok?'YES':'NO '} ${label}: ${why}`); if(!ok) process.exitCode=1; };
const until=async(what,find,seconds=60)=>{ for(const end=Date.now()+seconds*1000;;await sleep(100)) { const got=await find(); if(got) return got; if(Date.now()>end) fail(what,'nothing in time'); } };
const call=(tool,args)=>`CALL ${tool} ${JSON.stringify(args)}`;
// The first look at the Screen starts it, as an Agent's does.
const words=action=>[call('computer_use',{action:'capture',mode:'ax'}),call('terminal',{command:'chromium http://shop.test/code',background:true}),call('terminal',{command:'sleep 5; echo shown',timeout:40}),call('browser_vault',{action}),'REPLY went on'].join('\n');
const code=()=>String(100000+Math.floor(Math.random()*899999));
/** What a page is told of a chat, from now on. */
const told=key=>{ const from=turnEvents(key,0).at(-1)?.n??0, events=()=>turnEvents(key,from); return {events,asked:()=>until('the box',()=>events().find(event=>event.kind==='asking')?.ask),
 how:()=>until('the box to end',()=>events().find(event=>event.kind==='settled')?.settled,240),over:()=>until('the Turn\'s end',()=>events().find(event=>event.kind==='end'))}; };

await main(async()=>{
 console.log(`engine ${imageLine()}`);
 if((await provideAgent(at,{name:T,instructions:'An Agent.'})).state!=='provided') fail('make the Agent',T);
 docker('exec','-u','pn',sandbox,'mkdir','-p',`/work/${T}`);

 await openTurns(at,{conversation,session:null}); let page=told(conversation);
 const {turn}=await sendTurn({conversation,text:words('enter_code')});
 let ask=await page.asked(); let given=await giveSignIn({conversation,turn,request:ask.id,value:code()}); let how=await page.how(), end=await page.over();
 console.log(`the Conversation's page is told: ${JSON.stringify(ask)}; given: ${JSON.stringify(given)}; then: ${JSON.stringify(how)}; the Turn: ${end.outcome}`);
 check('9-private',ask.kind==='signIn'&&given.state==='given'&&how.given===true&&end.outcome==='done','gtmworks\'s server is asked on the Conversation\'s socket; what is typed reaches the Engine and the same Turn carries on');

 const {session}=await openBotChat(at,{name:'Lead'}); const key=teamChatKey(agent);
 const send=async text=>{ const sent={session,input:`Message from Mona: ${randomUUID()}\n${text}`,idempotencyKey:`team-chat:${randomUUID()}`}; return until('the send to be taken',async()=>{ const run=await sendBotChat(at,sent); return typeof run==='string'?run:null; }); };
 // Sent with no page on the chat: nobody is asked, and the Turn goes on at once.
 const read=async()=>(await must('read the Team chat',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${T}&order=oldest&limit=200`))).messages;
 const sentAt=Date.now(); await send(words('enter_code'));
 const alone=JSON.stringify(await until('the Turn with nobody there',async()=>{ const rows=await read(); return rows.at(-1)?.role==='assistant'&&JSON.stringify(rows.at(-1)).includes('went on')&&rows; }));
 const took=Math.round((Date.now()-sentAt)/1000);
 console.log(`with nobody there the Agent is told: ${alone.slice(-1500)}`);
 check('9-alone',alone.includes('nobody_here')&&alone.includes('the one-time code for http://shop.test is missing')&&took<60,`a Team chat's Turn nobody has open opens no box, is told which site waits, and goes on (${took} seconds, the page's opening among them)`);
 const watch=watchTeamChat(at,{agent,company:randomUUID()}); await watch.attached;
 page=told(key); await send(words('enter_code'));
 ask=await page.asked(); given=await giveTeamSignIn(agent,{request:ask.id,value:code()},at); [how,end]=[await page.how(),await page.over()];
 console.log(`the Team chat's page is told: ${JSON.stringify(ask)}; given: ${JSON.stringify(given)}; then: ${JSON.stringify(how)}; the Turn: ${end.outcome}`);
 check('9-team',ask.kind==='signIn'&&given.state==='given'&&how.given===true&&end.outcome==='done','a Team chat\'s Turn, begun by a Run, asks its viewer over the plugin\'s route; what is typed reaches the Engine and the same Turn carries on');

 // The Conversation opened the browser, and the Team chat opened its page in it: the browser is the Screen's, and stays.
 const {live,link}=chatOf(conversation); await tell(link,'session.close',{session_id:live}); await sleep(5000);
 page=told(key); await send([call('browser_vault',{action:'enter_code'}),'REPLY went on'].join('\n'));
 const first=await until('the box or the end of the Turn',()=>page.events().find(event=>event.kind==='asking'||event.kind==='end'));
 if(first.ask) { await giveTeamSignIn(agent,{request:first.ask.id,value:''},at); await page.over(); }
 check('12-closed',first.kind==='asking','the chat that opened the browser is closed, and another chat\'s page is still open in it');

 page=told(key); await send(words('enter_code'));
 ask=await page.asked(); const since=Date.now(); how=await page.how(); const waited=Math.round((Date.now()-since)/1000); end=await page.over();
 const after=await giveTeamSignIn(agent,{request:ask.id,value:code()},at); watch.leave();
 check('10-late',how.late===true&&waited>=170&&waited<=190&&end.outcome==='done'&&after.state==='gone',`a box nobody answers ends after ${waited} seconds and is told as late, the Turn goes on, and a press after it sends nothing (${after.state})`);
 forgetWatches(); forgetTurns();
});
