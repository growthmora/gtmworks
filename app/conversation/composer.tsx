'use client';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { MessageBox, postMessage, postMessageAnswer, sendAnswered, type BoxEditing, type MessageBoxHandle, type ReferenceList, type ReferenceSource, type Sent, type SlashList, type SlashSource } from '@/app/conversation-composer';
import { addCommandNote, type CommandSaid } from '@/lib/command-notes';
import { useSidebarRefresh } from '@/app/sidebar-live';
import type { ConversationMessage } from '@/lib/conversations';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { locale } from '@/lib/i18n.mjs';
import type { Accepted, Send } from '@/lib/sending';
import { counted } from '@/lib/i18n.mjs';
import type { ThreadConversation } from '@/app/conversation/record';
import type { PressNow } from '@/app/conversation/page-press';
import type { LinkedChat } from '@/app/conversation/linked-chat-row';
import { useConversationText } from '@/app/conversation/text';
import { useLiveHeld } from '@/app/live-voice';
import { toast } from '@/app/toast';
import { QueuePanel } from '@/app/conversation/queue';
import { ShelfPanel } from '@/app/conversation/shelf';
import { citesOf } from '@/lib/cites.mjs';
import { nextUp, oneHand, queueActs, readQueue, useQueue, type Queued } from '@/app/conversation/queue-store';

// What goes under the messages (design-reference: composerHTML): the composer for a person who may write, whose stop
// square stops the open run for the person who started it, or a Manager or Owner; the view-only line for a Viewer. The
// Conversation's own page adds its usage line; a Card's sheet draws none. While the record is still on its way (#172) it
// already takes a message, with no stop square, and keeps the usage line's place.
// A message sent is drawn in the transcript at once (`sending`, #756), so the box lets it go as it is sent and takes it
// back if the send is refused. One sent before the transcript is drawn stays in the box until it is answered, and the
// transcript draws it once it is there (#1896, live-store.ts).
// A Conversation whose messages are the Engine's steers its open Run through `steer` (#878): its stop square stops the
// Run the page follows, and while the Run waits on a question the person's typed words answer it (`answer`) rather than
// start another Run; a refused answer stays in the box.
// "/" in a private Conversation (#1490): the list gtmworks has filtered for the person (app/api/conversation-commands),
// and a message that begins with "/" run there first. A command's words come back as a quiet line of the thread; a
// Skill's run, or a command that writes a message, is the Conversation's next Turn; a refusal says who can run it; and
// words that name no command (`words`) go as a message, as they were typed.
const commandRefusals={writer:'commandRefusedWriter',manager:'commandRefusedManager',administrator:'commandRefusedAdministrator',nobody:'commandRefusedNobody',hidden:'commandRefusedHidden'} as const;
export type Agents=Extract<CommandSaid,{kind:'agents'}>;
type CommandAnswer={state:'words'}|{state:'refused',name:string,who:keyof typeof commandRefusals}|{state:'output',name:string,output:string}|{state:'prefill',name:string,text:string,turns?:number,notice?:string}
 // #1509: a command the Engine runs once the reply ends, and an /undo with nothing to take back.
 |{state:'busy'|'nothing',name:string}
 |{state:'started',name:string,run?:string,queued?:boolean,row?:number,notice?:string}
 // Hermes's own commands of #1502, worded here in the reader's language (lib/conversation-commands.mjs).
 |{state:'whoami',name:string,role:string}|{state:'needsWords',name:string}|{state:'background',name:string,conversation:string}|{state:'side',name:string,asked:string,answer:string|null}
 |({state:'agents',name:string}&Omit<Agents,'kind'>);
// The answers a line in the thread says, and what it says.
function saidOf(answer:CommandAnswer):CommandSaid|null {
 switch(answer.state) {
 case 'whoami': return {kind:'whoami',role:answer.role};
 case 'needsWords': return {kind:'needsWords'};
 case 'background': return {kind:'background',conversation:answer.conversation};
 case 'side': return {kind:'side',asked:answer.asked,answer:answer.answer};
 case 'agents': return {kind:'agents',agents:answer.agents,processes:answer.processes};
 case 'busy': return {kind:'busy'};
 case 'nothing': return {kind:'nothing'};
 default: return null;
 }
}
function slashSource(company:string,conversation:string,agent:string|null):SlashSource {
 return {complete:async typed=>{
  // What can follow the command typed (#1509): asked of gtmworks, which asks the Engine and filters it for the Role.
  try {
   // In the body, never the address: the words are not sent yet.
   const response=await fetch('/api/conversation-commands',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,...(agent?{agent}:{}),intent:'complete',text:typed})});
   if(!response.ok) return null;
   return await response.json() as {items:{text:string,description:string}[],from:number};
  } catch { return null; }
 },read:async()=>{
  try {
   const response=await fetch(`/api/conversation-commands?${new URLSearchParams({company,conversation,...(agent?{agent}:{})})}`,{cache:'no-store'});
   if(!response.ok) return null;
   const read=await response.json() as {commands:SlashList['commands'],skills:SlashList['skills'],plugins:SlashList['commands']};
   return {commands:[...read.commands,...read.plugins],skills:read.skills};
  } catch { return null; }
 }};
}
// "@" in a private Conversation (#1501): one folder of the Agent's own work folder and its tools, as gtmworks lists them
// for the person (app/api/conversation-references); '' is the folder's top.
function referenceSource(company:string,conversation:string,agent:string|null):ReferenceSource {
 return {read:async folder=>{
  try {
   const response=await fetch(`/api/conversation-references?${new URLSearchParams({company,conversation,...(agent?{agent}:{}),...(folder?{folder}:{})})}`,{cache:'no-store'});
   if(!response.ok) return null;
   return await response.json() as ReferenceList;
  } catch { return null; }
 }};
}
async function runCommand(body:{company:string,conversation:string,agent?:string,text:string,sendKey:string}):Promise<{failure:string|null,answer:CommandAnswer|null}> {
 try {
  const response=await fetch('/api/conversation-commands',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok) return {failure:((await response.json()).error as string)||'conversationFailed',answer:null};
  return {failure:null,answer:await response.json() as CommandAnswer};
 } catch { return {failure:'conversationFailed',answer:null}; }
}
const sentBefore=(messages:readonly ConversationMessage[])=>messages.filter(message=>message.author==='person').map(message=>citesOf(message.body).words).filter(words=>words.trim()).reverse();
// `steer` (#1499): the words sent into the Turn the page follows while it runs; a failure is the line the box shows.
// `retry` (#1509): Regenerate on the person's last message, as typed /retry runs it ('nothing': none to run again;
// 'busy': one sent here the Engine has not written yet); `undone`: the session lost turns to /undo, so the page reads it again.
export type Steer={stop?:()=>Promise<string|null>,answer?:(text:string)=>Promise<string|null>,steer?:(text:string,key?:string)=>Promise<string|null>,
 retry?:()=>Promise<'nothing'|'busy'|null>,undone?:()=>void};
// The Conversation's Turn as the queue above the box reads it (#1500): `busy` while a Turn runs, a sent message waits its
// Turn, a retry waits or a lost turn holds the rest back; `held` while a reply waits to be continued (a rate limit's
// retry, #1493). `person` is whose browser keeps the queue.
export type QueueTurn={busy:boolean,held:boolean,person:string};
// The waits before a queue refused because a Turn runs, or whose hand-off got no answer, looks again: the first, doubled
// each time in a row up to the last.
const firstLookAgain=1000, lastLookAgain=8000;
const isCommand=(typed:string)=>/^\/\w/.test(typed)&&!/^\/agent(\s|$)/.test(typed);
// The typed session commands the page runs as their buttons do (#1509, B59; Hermes Desktop's slash-session-commands.ts):
// /steer and /queue (and their aliases /s and /q) on the page's steer and queue, /retry as Regenerate on the last message. /undo is
// the Engine's own (lib/conversation-commands.mjs). A preview is a message's first 50 characters, as Desktop clips it.
const sessionCommand=(typed:string)=>{
 const found=/^\/(steer|s|queue|q|retry)(?:\s+([\s\S]*))?$/i.exec(typed);
 if(!found) return null;
 const name=found[1].toLowerCase();
 return {name:({q:'/queue',s:'/steer'} as Record<string,string>)[name]??`/${name}`,words:(found[2]??'').trim()};
};
const previewOf=(text:string)=>`${text.slice(0,50)}${text.length>50?'…':''}`;
// Both the box's own ref and the composer's: Edit puts a queued message in the box and leaves the box's words aside.
function bothRefs(own:{current:MessageBoxHandle|null},outer?:Ref<MessageBoxHandle>) {
 return (handle:MessageBoxHandle|null)=>{
  own.current=handle;
  if(typeof outer==='function') outer(handle); else if(outer) outer.current=handle;
 };
}
// The Conversation's Turns run on the Engine's socket, so the box takes any file and links (#1494, #1511).
// `turn`: the Conversation's Turns run on the Engine's socket, and a message sent while one runs waits in the queue above
// the box (#1500): the person's browser keeps it, and hands each message to the Engine once the Turn before it ends.
export function ConversationComposer({company,conversation,record,writer,asked,sending,box,press,usage,sent,steer,turn}:{company:string,conversation:ThreadConversation,record:ConversationRecord|null,writer:boolean,asked:(turn?:string)=>void,sending?:Send,box?:Ref<MessageBoxHandle>,press?:Ref<PressNow|null>,usage:boolean,sent?:()=>void,steer?:Steer,turn?:QueueTurn}) {
 const {t}=useI18n(); const {c}=useConversationText();
 // A Run waiting on its person's answer is not working (#138): the box keeps its send arrow, as the reference's does.
 const working=record?.asking?null:record?.working; const canStop=record?.canStop;
 const count=(value:number)=>new Intl.NumberFormat(locale).format(value);
 // What the person sent in this Conversation, the newest first, for Up in the empty box (#1468, A10): Hermes Desktop
 // reads it from the session's own messages each time (composer-input-history.ts), and so does this, from the record.
 const messages=record?.messages; const history=useMemo(()=>sentBefore(messages??[]),[messages]);
 const slash=useMemo(()=>slashSource(company,conversation.id,conversation.agent_id),[company,conversation.id,conversation.agent_id]);
 const references=useMemo(()=>referenceSource(company,conversation.id,conversation.agent_id),[company,conversation.id,conversation.agent_id]);
 const refreshList=useSidebarRefresh();
 // A message as the Conversation's next Turn: drawn at once, and the reply followed once the Engine took it.
 // `idle`: a message from the queue above the box (#1500), which the server refuses while a Turn runs (`queueBusy`).
 // `again`: a queued message's hand-off asked again under its key. It is not drawn: the server answers only with the
 // Turn it already started (`again` in its answer), which is the session's, begun and maybe ended, or refuses it.
 const sendNow=async(message:string,sendKey:string,files:File[],links:string[],chats:LinkedChat[],idle=false,again=false,pressed?:string):Promise<Sent>=>{
  // A message on its way names its files and its links under it, as it will once sent.
  // A Conversation it links (#1505) is named by its title, as the box showed it.
  // What it carries is kept in this tab too, so "Send again" sends it with the words if its answer is lost (#1940).
  const draw=()=>sending?.(sendKey,message,[...files,...links.map(link=>({name:link})),...chats.map(chat=>({name:chat.title}))],{files,links,chats:chats.map(chat=>chat.id),...(pressed?{pressed}:{})});
  const drawn=again?undefined:draw();
  const fields={company,conversation:conversation.id,message,sendKey,...(links.length?{links}:{}),...(chats.length?{chats:chats.map(chat=>chat.id)}:{}),...(idle?{idle:true}:{}),...(again?{again:true}:{}),...(pressed?{pressed}:{})};
  // The queue asks again by itself (below); any other send is asked again here (#4240).
  const {failure,answer}=idle?await postMessageAnswer(fields):await sendAnswered(fields,files);
  if(again&&(failure||answer?.again)) return failure??{accepted:answer};
  const settled=drawn??draw();
  // A Run whose end the page was told before this answer (#1101) is not followed again: a read would find no Run and
  // take back the line its end gave.
  const over=settled?.(failure,answer)===true;
  // The Turn it started is followed by its name (#1511), so one that ended before the read is told by its own end.
  if(!failure) { if(!over) asked(answer?.run); sent?.(); }
  return failure??{accepted:answer};
 };
 // The queue above the box (#1500), this person's in this browser, for Turns on the Engine's socket only: a Run each
 // message starts on the Run API waits its turn in the Engine's own queue, one Run per message (#877).
 const queueing=writer&&turn?turn:null;
 const [queue,change]=useQueue(queueing?.person??null,conversation.id);
 // A press on a page of a reply (#4565) goes from the tab it was made in, so what refuses it is said there; behind a Turn or
 // other messages it waits in the queue, as one whose answer was lost does, to be asked again under its key.
 useImperativeHandle<PressNow|null,PressNow|null>(press,()=>writer?async(words,page)=>{
  const id=crypto.randomUUID();
  const wait=(unsure:boolean)=>{
   if(!queueing) return 'conversationFailed';
   change(queue=>{ const added=queueActs.add(queue,words,id,id,page); return unsure?queueActs.handing(added,id,false,{unsure}):added; });
   return null;
  };
  if(queueing&&(queueing.busy||queue.entries.length>0)) return wait(false);
  const answered=await sendNow(words,id,[],[],[],true,false,page);
  return typeof answered!=='string'?null:answered==='queueBusy'?wait(false):answered==='conversationFailed'?wait(true):answered;
 }:null);
 const own=useRef<MessageBoxHandle|null>(null);
 const boxRef=useMemo(()=>bothRefs(own,box),[box]);
 // The queued message in the box, and the words the box held before it, which come back once it is saved or left.
 const [editing,setEditing]=useState<{id:string,aside:string}|null>(null);
 const handing=useRef(false);
 // What each message this page queued was taken as, told once the queue hands it over (`queued` in its send's answer): a
 // live voice conversation knows its own request by it (#1511). One that leaves the queue another way is told null.
 const handedOver=useRef(new Map<string,(accepted:Accepted|null)=>void>());
 const handedTo=(id:string,accepted:Accepted|null)=>{ handedOver.current.get(id)?.(accepted); handedOver.current.delete(id); };
 useEffect(()=>{ for(const id of [...handedOver.current.keys()]) if(!queue.entries.some(entry=>entry.id===id)) handedTo(id,null); },[queue]);
 // Each hand-off that settled, so the queue is looked at again after it: the Turn may have ended while it was on its way.
 const [handed,setHanded]=useState(0);
 // A look again after the server refused a hand-off because a Turn runs, or did not answer it, and how many came in a row.
 const lookAgain=useRef<ReturnType<typeof setTimeout>|undefined>(undefined); const lookTries=useRef(0);
 useEffect(()=>()=>clearTimeout(lookAgain.current),[]);
 // The browser back on its network looks at once: nothing else wakes a queue whose Turn ended while it was off (#4175).
 useEffect(()=>{
  const back=()=>{ clearTimeout(lookAgain.current); lookTries.current=0; setHanded(count=>count+1); };
  window.addEventListener('online',back); return ()=>window.removeEventListener('online',back);
 },[]);
 // The next message is handed to the Engine as its own Turn: by one tab, reading the queue again in its turn, and only
 // while it is still the next one and the queue is not paused, unless it is the one Send next sends now (`alone`). The
 // server sends it only while no Turn runs, whichever tab or device started that Turn (`idle`). It stays kept, marked
 // on its way, until the Engine took it (queue-store.ts, `handing`). Refused because a Turn runs, it waits first in
 // line for that Turn's end; refused otherwise, the queue pauses, so it is not sent again and again.
 // A message left on its way by a page now gone, or whose hand-off got no answer, may have reached the Engine. It is
 // asked again under its send key: the server answers the Turn it started. A key it does not know it never sends,
 // since the first asking may still be on its way or have been taken before a restart (lib/conversation-start.mjs), and
 // the Engine's socket carries no key, so the same words in the session may be another device's: it refuses it as
 // unknown. The message is then neither sent nor dropped: it stays, marked "Maybe sent", for its person to send again or
 // delete (queue-store.ts, `doubt`).
 const hand=useCallback(async(id:string,alone=false)=>{
  const person=queueing?.person; if(!person||handing.current) return;
  // Looked at again only after a hand-off this tab made: another tab's on its way, or a Turn running, changes nothing.
  handing.current=true; let again=false, later=false;
  try {
   await oneHand(conversation.id,async()=>{
    const now=readQueue(person,conversation.id);
    const entry=now.entries.find(each=>each.id===id);
    if(!entry||!alone&&(now.paused||nextUp(now)?.id!==id)) return;
    const asked=entry.handing===true||entry.unsure===true;
    change(queue=>queueActs.handing(queue,id,true));
    const answered=await sendNow(entry.text,entry.key,[],[],[],true,asked,entry.pressed);
    if(typeof answered!=='string') { again=true; handedTo(id,answered&&'accepted' in answered?answered.accepted:null); change(queue=>queueActs.remove(queue,id)); }
    else if(answered==='queueUnknown') { again=true; change(queue=>queueActs.doubt(queue,id)); }
    else if(answered==='queueBusy') { later=true; change(queue=>queueActs.handing(queue,id,false)); }
    // A press that was refused (#4565) says why and is gone: nothing of it waits in the person's name.
    else if(entry.pressed&&answered!=='conversationFailed') { again=true; toast(t(typeof answered==='string'?answered:'conversationFailed'),{icon:'alert'}); change(queue=>queueActs.remove(queue,id)); }
    // No answer at all (`conversationFailed`): the Engine may have taken it. It stays first, asked again under its key
    // as the page next looks at the queue: a moment later, longer each time in a row, or as the network comes back
    // (#4175). Refused otherwise, the queue pauses.
    else if(answered==='conversationFailed') { later=true; change(queue=>queueActs.handing(queue,id,false,{unsure:true})); }
    else change(queue=>queueActs.pause(queueActs.handing(queue,id,false)));
   });
  } finally {
   handing.current=false;
   // Refused because a Turn runs that this page may already have seen end (the server hears of a Turn's end a moment after
   // the page can, #3535): no end may come to wake the queue, so it looks again after a wait, longer each time it is
   // refused in a row.
   if(later) { const wait=Math.min(firstLookAgain*2**lookTries.current,lastLookAgain); lookTries.current+=1; clearTimeout(lookAgain.current); lookAgain.current=setTimeout(()=>setHanded(count=>count+1),wait); }
   else lookTries.current=0;
   if(again) setHanded(count=>count+1);
  }
 },[queueing?.person,conversation.id,change]); // eslint-disable-line react-hooks/exhaustive-deps, react-hooks/memo-dependencies -- sendNow reads this render's sending
 const head=nextUp(queue);
 useEffect(()=>{
  if(!queueing||queueing.busy||queue.paused||!head||editing?.id===head.id) return;
  // With no network the message would only be marked as maybe sent: it waits, whole, for the browser to be back on it.
  if(navigator.onLine===false) return;
  void hand(head.id);
 },[queueing?.busy,queue.paused,head?.id,editing?.id,handed]); // eslint-disable-line react-hooks/exhaustive-deps
 // While a live voice conversation takes the box's place, no queued message is edited in it: what the person says would be
 // saved as its new words.
 const talking=useLiveHeld(conversation.id);
 const edit=(entry:Queued)=>{
  const aside=editing?editing.aside:own.current?.read()??'';
  setEditing({id:entry.id,aside});
  own.current?.fill(entry.text);
 };
 const boxEditing:BoxEditing|undefined=editing?{line:c('queueEditingLine'),cancel:c('queueEditCancel'),save:c('queueSave'),leave:()=>{ own.current?.fill(editing.aside); setEditing(null); }}:undefined;
 // Stop pauses the queue (design-reference-conversation PROPOSALS 14): paused before the stop is asked, so the Turn's end
 // never hands the next message on. A stop that seemed to fail may still have stopped the Turn (its answer lost), so the
 // queue stays paused either way, with Resume beside it.
 const stopping=(stop:()=>Promise<string|null>)=>async()=>{
  if(queueing) change(queueActs.pause);
  return await stop();
 };
 // Steer with this (#1499; design q8): the message leaves the line and goes into the running Turn; refused, it is back where
 // it was. It stays kept, on its way, until the Agent took it (#4235), and no tab hands it on meanwhile (`oneHand`): a page closed
 // before the answer loses nothing, and one whose answer never came is "Maybe sent", never sent as the next message.
 const steerWith=(into:(text:string,key?:string)=>Promise<string|null>)=>async(entry:Queued)=>{
  await oneHand(conversation.id,async()=>{
   change(queue=>queueActs.handing(queue,entry.id,true));
   const failure=await into(entry.text,entry.key).catch(()=>'steerMaybeSent');
   change(queue=>!failure?queueActs.remove(queue,entry.id):failure==='steerMaybeSent'?queueActs.doubt(queue,entry.id):queueActs.handing(queue,entry.id,false));
  });
  setHanded(count=>count+1);
 };
 const stopFor=steer?.stop?{label:c('conversationStop',conversation.agent_name),run:stopping(steer.stop)}:working&&canStop?{label:c('conversationStop',conversation.agent_name),run:stopping(async()=>{
  const failure=await postMessage({company,conversation:conversation.id,intent:'stop'});
  if(!failure) asked();
  return failure;
 })}:undefined;
 return <>
  {/* The Agent's work above the queue (#1508): its goal, its to-do list and its background processes, on the socket only. */}
  {turn&&<ShelfPanel company={company} conversation={conversation.id} agent={conversation.agent_name} agentId={conversation.agent_id} person={turn.person} busy={turn.busy} writer={writer}/>}
  {queueing&&<QueuePanel queue={queue} change={change} busy={queueing.busy} held={queueing.held} agent={conversation.agent_name} editing={editing?.id??null}
   acts={{...(talking?{}:{edit}),sendNow:entry=>void hand(entry.id,true),resume:()=>change(queueActs.resume),...(steer?.steer&&!steer.answer?{steer:steerWith(steer.steer)}:{})}}/>}
  {writer?<MessageBox key={conversation.id} draft={conversation.id} ref={boxRef} escStops={!record?.asking} history={history} anyFile agent={conversation.agent_name} placeholder={editing?c('queueEditPlaceholder'):t('writeTo',conversation.agent_name)} voice={conversation.agent_id?{company,agent:conversation.agent_id}:undefined} to={conversation.agent_id} stop={editing?undefined:stopFor}
   editing={boxEditing} sendLabel={queueing?.busy&&!steer?.answer?c(queueing.held?'queueSendHeld':'queueSend'):undefined} drawn={!!record&&!!sending&&!steer?.answer} steer={steer?.steer&&!steer.answer&&!editing?{label:c('conversationSteerLabel',conversation.agent_name),name:c('conversationSteer'),run:(words:string)=>steer.steer!(words)}:undefined} slash={slash} references={references} linkChats={conversation.id} send={async(message,sendKey,files,_after,links,chats,saidByChat=false):Promise<Sent>=>{
   const typed=message.trim();
   // A message with cites (#5034) goes as one with a file does: at once, never as the edit of a queued one, an answer or a command.
   const attached=files.length>0||links.length>0||chats.length>0||citesOf(message).cites.length>0;
   // Saved, the queued message takes the box's words in its place, and the words set aside come back into the box. One
   // another tab sent meanwhile is queued again as these words. What the chat says by itself (an App that finished
   // connecting) is a message of its own, never the edit's words nor an answer to the Turn's question (#4650).
   if(editing&&!saidByChat) {
    // A queued message is words alone: a file, a link or a linked Conversation added while editing is not dropped
    // quietly, Save is refused with the line.
    if(attached) return 'queueSaveFiles';
    const {id,aside}=editing; setEditing(null);
    change(queue=>queue.entries.some(each=>each.id===id)?queueActs.edit(queue,id,typed):queueActs.add(queue,typed));
    return {fill:aside};
   }
   // While the Turn waits on its question, the box's words answer it (#138): Send keeps its name, never queued. A typed
   // session command is never the answer to a question (#1509): it does what its button does.
   if(steer?.answer&&!saidByChat&&!attached&&!(queueing&&sessionCommand(typed))) return await steer.answer(message);
   // While a Turn runs, or messages already wait, a message of words alone waits in the queue for its own Turn (#1500).
   // One with files or links, and a command, goes to the Engine as before. It waits under the box's send key (#3696): the
   // same message sent again after its answer was lost keeps its first key, so its hand-off replays the Turn it started.
   const canWait=!!queueing&&!!typed&&!attached&&!isCommand(typed);
   const wait=()=>{
    const id=crypto.randomUUID();
    change(queue=>queueActs.add(queue,typed,id,sendKey));
    return {queued:new Promise<Accepted|null>(resolve=>handedOver.current.set(id,resolve))};
   };
   if(canWait&&(queueing.busy||queue.entries.length>0)) return wait();
   // A message that begins with "/" (not gtmworks's own /agent) is run as a command first, when it names one (#1490).
   if(!attached&&isCommand(typed)) {
    const after=record?.messages.at(-1)?.id??null;
    const session=queueing?sessionCommand(typed):null;
    if(session) {
     const note=(said:CommandSaid)=>addCommandNote(conversation.id,{name:session.name,output:'',after,said});
     const {name,words}=session;
     if(name==='/retry'&&steer?.retry) {
      const ran=await steer.retry();
      if(ran) note({kind:ran});
      return null;
     }
     if(name==='/steer'&&!words) { note({kind:'needsWords'}); return null; }
     // Into the running Turn as Steer sends it; with none running to steer, the words wait as the next message (and
     // with one running that takes no steer, a Turn waiting on the person's answer, they wait in the queue).
     if(name==='/steer'&&steer?.steer&&!steer.answer) {
      const failure=await steer.steer(words);
      if(failure) return failure;
      note({kind:'steerQueued',preview:previewOf(words)});
      return null;
     }
     if(name==='/queue'&&!words) { note({kind:'queueCount',count:queue.entries.length}); return null; }
     if(name!=='/retry') {
      change(queue=>queueActs.add(queue,words));
      note({kind:name==='/steer'&&!queueing?.busy?'steerNext':'queued',preview:previewOf(words)});
      return null;
     }
    }
    const {failure,answer}=await runCommand({company,conversation:conversation.id,...(conversation.agent_id?{agent:conversation.agent_id}:{}),text:typed,sendKey});
    if(failure||!answer) return failure??'conversationFailed';
    if(answer.state==='refused') return {blocked:t(commandRefusals[answer.who]??'commandRefusedHidden',answer.name),name:answer.name};
    if(answer.state==='output') { addCommandNote(conversation.id,{name:answer.name,output:answer.output,after}); return null; }
    // /undo (#1509): the session lost its last turns, so the page reads it again; the message taken back is in the box.
    if(answer.state==='prefill') {
     if(answer.turns||answer.notice) addCommandNote(conversation.id,{name:answer.name,output:answer.notice??'',after,...(answer.turns?{said:{kind:'undid',turns:answer.turns}}:{})});
     steer?.undone?.();
     return {fill:answer.text};
    }
    const said=saidOf(answer);
    if(said&&'name' in answer) {
     addCommandNote(conversation.id,{name:answer.name,output:'',after,said});
     // A /bg's background session is a Conversation of the person's own: the list shows it at once.
     if(said.kind==='background') refreshList?.();
     return null;
    }
    if(answer.state==='started') {
     // A Turn a command starts may come with the Engine's notice (/moa's model for this one Turn): a line of its own.
     if(answer.notice) addCommandNote(conversation.id,{name:answer.name,output:answer.notice,after});
     // The Skill's run is drawn as the message the person sent, as any message is, while its Turn works.
     sending?.(sendKey,typed,[])?.(null,{...(answer.run?{run:answer.run}:{}),...(answer.queued?{queued:true}:{}),...(answer.row!==undefined?{row:answer.row}:{})});
     asked(answer.run); sent?.();
     return null;
    }
   }
   const answered=await sendNow(message,sendKey,files,links,chats);
   // Another person's reply runs that this page has not heard of yet (#3903): the message waits as one sent once it had.
   return answered==='conversationOthersTurn'&&canWait?wait():answered;
  }}/>:<p className="ro-line" role="note"><ShellIcon name="eye"/><span>{t('viewOnly')}</span></p>}
  {usage&&(record?.usage?<p className="chat-usage" data-usage title={record.usage.cached?t('conversationUsageCached',count(record.usage.cached)):undefined}>{t(...counted('conversationUsage',record.usage.input+record.usage.output,count(record.usage.input+record.usage.output),count(record.usage.input),count(record.usage.output)))}</p>
   :<p className="chat-usage" aria-hidden="true">{'\u00a0'}</p>)}
 </>;
}
