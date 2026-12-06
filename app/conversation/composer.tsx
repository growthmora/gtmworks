'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { MessageBox, postMessage, postMessageAnswer, postMessageWithFilesAnswer, type BoxEditing, type MessageBoxHandle, type ReferenceList, type ReferenceSource, type Sent, type SlashList, type SlashSource } from '@/app/conversation-composer';
import { addCommandNote, type CommandSaid } from '@/lib/command-notes';
import { useSidebarRefresh } from '@/app/sidebar-live';
import type { ConversationMessage } from '@/lib/conversations';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { localeFor } from '@/lib/i18n.mjs';
import type { Send } from '@/lib/sending';
import { counted } from '@/lib/i18n.mjs';
import type { ThreadConversation } from '@/app/conversation/record';
import { useConversationText } from '@/app/conversation/text';
import { QueuePanel } from '@/app/conversation/queue';
import { keyKept, oneHand, queueActs, readQueue, useQueue, type Queued } from '@/app/conversation/queue-store';

// What goes under the messages (design-reference: composerHTML): the composer for a person who may write, whose stop
// square stops the open run for the person who started it, or a Manager or Owner; the view-only line for a Viewer. The
// Conversation's own page adds its usage line; a Card's sheet draws none. While the record is still on its way (#172) it
// already takes a message, with no stop square, and keeps the usage line's place.
// A message sent is drawn in the transcript at once (`sending`, #756), so the box lets it go as it is sent and takes it
// back if the send is refused.
// A Conversation whose messages are the Engine's steers its open Run through `steer` (#878): its stop square stops the
// Run the page follows, and while the Run waits on a question the person's typed words answer it (`answer`) rather than
// start another Run; a refused answer stays in the box.
// "/" in a private Conversation (#1490): the list gtmworks has filtered for the person (app/api/conversation-commands),
// and a message that begins with "/" run there first. A command's words come back as a quiet line of the thread; a
// Skill's run, or a command that writes a message, is the Conversation's next Turn; a refusal says who can run it; and
// words that name no command (`words`) go as a message, as they were typed.
const commandRefusals={writer:'commandRefusedWriter',manager:'commandRefusedManager',administrator:'commandRefusedAdministrator',nobody:'commandRefusedNobody',hidden:'commandRefusedHidden'} as const;
export type Agents=Extract<CommandSaid,{kind:'agents'}>;
type CommandAnswer={state:'words'}|{state:'refused',name:string,who:keyof typeof commandRefusals}|{state:'output',name:string,output:string}|{state:'prefill',name:string,text:string}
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
 default: return null;
 }
}
function slashSource(company:string,conversation:string,agent:string|null):SlashSource {
 return {read:async()=>{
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
const sentBefore=(messages:readonly ConversationMessage[])=>messages.filter(message=>message.author==='person'&&message.body.trim()).map(message=>message.body).reverse();
// `steer` (#1499): the words sent into the Turn the page follows while it runs; a failure is the line the box shows.
export type Steer={stop?:()=>Promise<string|null>,answer?:(text:string)=>Promise<string|null>,steer?:(text:string)=>Promise<string|null>};
// The Conversation's Turn as the queue above the box reads it (#1500): `busy` while a Turn runs, a sent message waits its
// Turn, a retry waits or a lost turn holds the rest back; `held` while a reply waits to be continued (a rate limit's
// retry, #1493). `person` is whose browser keeps the queue.
export type QueueTurn={busy:boolean,held:boolean,person:string};
const isCommand=(typed:string)=>/^\/\w/.test(typed)&&!/^\/agent(\s|$)/.test(typed);
// Both the box's own ref and the composer's: Edit puts a queued message in the box and leaves the box's words aside.
function bothRefs(own:{current:MessageBoxHandle|null},outer?:Ref<MessageBoxHandle>) {
 return (handle:MessageBoxHandle|null)=>{
  own.current=handle;
  if(typeof outer==='function') outer(handle); else if(outer) outer.current=handle;
 };
}
// `anyFile`: the Company's Conversations run their Turns on the Engine's socket, so the box takes any file and links (#1494).
// `turn`: the Conversation's Turns run on the Engine's socket, and a message sent while one runs waits in the queue above
// the box (#1500): the person's browser keeps it, and hands each message to the Engine once the Turn before it ends.
export function ConversationComposer({company,conversation,record,writer,asked,sending,box,usage,sent,steer,anyFile=false,turn}:{company:string,conversation:ThreadConversation,record:ConversationRecord|null,writer:boolean,asked:()=>void,sending?:Send,box?:Ref<MessageBoxHandle>,usage:boolean,sent?:()=>void,steer?:Steer,anyFile?:boolean,turn?:QueueTurn}) {
 const {t,language}=useI18n(); const {c}=useConversationText();
 // A Run waiting on its person's answer is not working (#138): the box keeps its send arrow, as the reference's does.
 const working=record?.asking?null:record?.working; const canStop=record?.canStop;
 const count=(value:number)=>new Intl.NumberFormat(localeFor(language)).format(value);
 // What the person sent in this Conversation, the newest first, for Up in the empty box (#1468, A10): Hermes Desktop
 // reads it from the session's own messages each time (composer-input-history.ts), and so does this, from the record.
 const messages=record?.messages; const history=useMemo(()=>sentBefore(messages??[]),[messages]);
 const slash=useMemo(()=>slashSource(company,conversation.id,conversation.agent_id),[company,conversation.id,conversation.agent_id]);
 const references=useMemo(()=>referenceSource(company,conversation.id,conversation.agent_id),[company,conversation.id,conversation.agent_id]);
 const refreshList=useSidebarRefresh();
 // A message as the Conversation's next Turn: drawn at once, and the reply followed once the Engine took it.
 // `idle`: a message from the queue above the box (#1500), which the server refuses while a Turn runs (`queueBusy`).
 // `again`: a queued message's hand-off asked again under its key: it is drawn only once the server says it sent it now,
 // since one the server had taken already (`again` in its answer) is the session's, its Turn begun, maybe ended.
 const sendNow=async(message:string,sendKey:string,files:File[],links:string[],idle=false,again=false):Promise<Sent>=>{
  // A message on its way names its files and its links under it, as it will once sent.
  const draw=()=>sending?.(sendKey,message,[...files,...links.map(link=>({name:link}))]);
  const drawn=again?undefined:draw();
  const fields={company,conversation:conversation.id,message,sendKey,...(links.length?{links}:{}),...(idle?{idle:true}:{})};
  const {failure,answer}=files.length?await postMessageWithFilesAnswer(fields,files):await postMessageAnswer(fields);
  if(again&&(failure||answer?.again)) return failure??{accepted:answer};
  const settled=drawn??draw();
  // A Run whose end the page was told before this answer (#1101) is not followed again: a read would find no Run and
  // take back the line its end gave.
  const over=settled?.(failure,answer)===true;
  if(!failure) { if(!over) asked(); sent?.(); }
  return failure??{accepted:answer};
 };
 // The queue above the box (#1500), this person's in this browser, for Turns on the Engine's socket only: a Run each
 // message starts on the Run API waits its turn in the Engine's own queue, one Run per message (#877).
 const queueing=writer&&anyFile&&turn?turn:null;
 const [queue,change]=useQueue(queueing?.person??null,conversation.id);
 const own=useRef<MessageBoxHandle|null>(null);
 const boxRef=useMemo(()=>bothRefs(own,box),[box]);
 // The queued message in the box, and the words the box held before it, which come back once it is saved or left.
 const [editing,setEditing]=useState<{id:string,aside:string}|null>(null);
 const handing=useRef(false);
 // Each hand-off that settled, so the queue is looked at again after it: the Turn may have ended while it was on its way.
 const [handed,setHanded]=useState(0);
 // The next message is handed to the Engine as its own Turn: by one tab, reading the queue again in its turn, and only
 // while it is still the next one and the queue is not paused, unless it is the one Send next sends now (`alone`). The
 // server sends it only while no Turn runs, whichever tab or device started that Turn (`idle`). It stays kept, marked
 // on its way, until the Engine took it (queue-store.ts, `handing`). Refused because a Turn runs, it waits first in
 // line for that Turn's end; refused otherwise, the queue pauses, so it is not sent again and again.
 // A message left on its way by a page now gone, or whose hand-off got no answer, may have reached the Engine. While the
 // server still remembers its send key (queue-store.ts, `keyKept`) it is asked again under that key: the server answers
 // the Turn it started, or sends it now if it never reached it, so the same words sent meanwhile from another device
 // never stand for it. Past that memory (a long wait), the session's record decides: the person's same words in a row
 // after the newest one there as its hand-off began (`after`) are taken as this message; a hand-off with no `after` is
 // never taken as sent. Left: a server restarted while it remembered the key (the message may run twice), and, past
 // that memory, the same words sent from another device after a hand-off that never reached the server (it is not sent).
 const read=useRef(record); useEffect(()=>{ read.current=record; },[record]);
 const sessionRows=()=>(read.current?.messages??[]).filter(message=>message.author==='person'&&message.kind!=='sending'&&typeof message.row==='number');
 const newestRow=()=>sessionRows().reduce((high,message)=>Math.max(high,message.row!),0);
 const tookIt=(entry:Queued)=>!keyKept(entry)&&entry.after!==undefined&&sessionRows().some(message=>message.row!>entry.after!&&message.body.trim()===entry.text.trim());
 const hand=useCallback(async(id:string,alone=false)=>{
  const person=queueing?.person; if(!person||handing.current) return;
  // Looked at again only after a hand-off this tab made: another tab's on its way, or a Turn running, changes nothing.
  handing.current=true; let again=false;
  try {
   await oneHand(conversation.id,async()=>{
    const now=readQueue(person,conversation.id);
    const entry=now.entries.find(each=>each.id===id);
    if(!entry||!alone&&(now.paused||now.entries[0]?.id!==id)) return;
    if(entry.handing||entry.unsure) {
     if(!read.current) return;
     if(tookIt(entry)) { again=true; change(queue=>queueActs.remove(queue,id)); return; }
    }
    // Asked again, a hand-off keeps when and after which row it began: the server's memory of its key runs from then.
    change(queue=>queueActs.handing(queue,id,true,entry.since!==undefined?{}:{after:newestRow(),since:Date.now()}));
    const answered=await sendNow(entry.text,entry.key,[],[],true,entry.since!==undefined);
    if(typeof answered!=='string') { again=true; change(queue=>queueActs.remove(queue,id)); }
    else if(answered==='queueBusy') change(queue=>queueActs.handing(queue,id,false));
    // No answer at all (`conversationFailed`): the Engine may have taken it. It stays first, asked again under its key
    // as the page next looks at the queue (a reload, a Turn's end). Refused otherwise, the queue pauses.
    else if(answered==='conversationFailed') change(queue=>queueActs.handing(queue,id,false,{unsure:true}));
    else change(queue=>queueActs.pause(queueActs.handing(queue,id,false)));
   });
  } finally { handing.current=false; if(again) setHanded(count=>count+1); }
 },[queueing?.person,conversation.id,change]); // eslint-disable-line react-hooks/exhaustive-deps -- sendNow reads this render's sending
 // A message whose hand-off got no answer leaves the queue once a read of the session holds it, past the server's memory
 // of its key (before that, asking again under the key says).
 useEffect(()=>{
  const taken=queue.entries.filter(entry=>entry.unsure&&tookIt(entry));
  if(taken.length) change(now=>taken.reduce((left,entry)=>queueActs.remove(left,entry.id),now));
 },[record,queue]); // eslint-disable-line react-hooks/exhaustive-deps -- tookIt reads the record through its ref
 const head=queue.entries[0];
 useEffect(()=>{
  if(!queueing||queueing.busy||queue.paused||!head||editing?.id===head.id) return;
  void hand(head.id);
 },[queueing?.busy,queue.paused,head?.id,editing?.id,handed]); // eslint-disable-line react-hooks/exhaustive-deps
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
 // Steer with this (#1499; design q8): the message leaves the line and goes into the running Turn; refused, it is put back
 // where it was.
 const steerWith=(into:(text:string)=>Promise<string|null>)=>async(entry:Queued)=>{
  const place=queueActs.placeOf(queue,entry.id);
  change(queue=>queueActs.remove(queue,entry.id));
  if(await into(entry.text).catch(()=>'conversationFailed')) change(queue=>queueActs.restore(queue,entry,place));
 };
 const stopFor=steer?.stop?{label:c('conversationStop',conversation.agent_name),run:stopping(steer.stop)}:working&&canStop?{label:c('conversationStop',conversation.agent_name),run:stopping(async()=>{
  const failure=await postMessage({company,conversation:conversation.id,intent:'stop'});
  if(!failure) asked();
  return failure;
 })}:undefined;
 return <>
  {queueing&&<QueuePanel queue={queue} change={change} busy={queueing.busy} held={queueing.held} agent={conversation.agent_name} editing={editing?.id??null}
   acts={{edit,sendNow:entry=>void hand(entry.id,true),resume:()=>change(queueActs.resume),...(steer?.steer&&!steer.answer?{steer:steerWith(steer.steer)}:{})}}/>}
  {writer?<MessageBox key={conversation.id} draft={conversation.id} ref={boxRef} history={history} anyFile={anyFile} agent={conversation.agent_name} placeholder={editing?c('queueEditPlaceholder'):t('writeTo',conversation.agent_name)} voice={conversation.agent_id?{company,agent:conversation.agent_id}:undefined} to={conversation.agent_id} stop={editing?undefined:stopFor}
   editing={boxEditing} sendLabel={queueing?.busy?c(queueing.held?'queueSendHeld':'queueSend'):undefined} drawn={!!sending&&!steer?.answer} steer={anyFile&&steer?.steer&&!steer.answer&&!editing?{label:c('conversationSteerLabel',conversation.agent_name),name:c('conversationSteer'),run:steer.steer}:undefined} slash={slash} references={references} send={async(message,sendKey,files,_after,links):Promise<Sent>=>{
   const typed=message.trim();
   // Saved, the queued message takes the box's words in its place, and the words set aside come back into the box. One
   // another tab sent meanwhile is queued again as these words.
   if(editing) {
    // A queued message is words alone: a file added while editing is not dropped quietly, Save is refused with the line.
    if(files.length) return 'queueSaveFiles';
    const {id,aside}=editing; setEditing(null);
    change(queue=>queue.entries.some(each=>each.id===id)?queueActs.edit(queue,id,typed):queueActs.add(queue,typed));
    return {fill:aside};
   }
   if(steer?.answer&&!files.length&&!links.length) return await steer.answer(message);
   // While a Turn runs, or messages already wait, a message of words alone waits in the queue for its own Turn (#1500).
   // One with files or links, and a command, goes to the Engine as before.
   if(queueing&&(queueing.busy||queue.entries.length>0)&&typed&&!files.length&&!links.length&&!isCommand(typed)) {
    change(queue=>queueActs.add(queue,typed));
    return null;
   }
   // A message that begins with "/" (not gtmworks's own /agent) is run as a command first, when it names one (#1490).
   if(!files.length&&!links.length&&isCommand(typed)) {
    const after=record?.messages.at(-1)?.id??null;
    const {failure,answer}=await runCommand({company,conversation:conversation.id,...(conversation.agent_id?{agent:conversation.agent_id}:{}),text:typed,sendKey});
    if(failure||!answer) return failure??'conversationFailed';
    if(answer.state==='refused') return {blocked:t(commandRefusals[answer.who]??'commandRefusedHidden',answer.name),name:answer.name};
    if(answer.state==='output') { addCommandNote(conversation.id,{name:answer.name,output:answer.output,after}); return null; }
    if(answer.state==='prefill') return {fill:answer.text};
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
     asked(); sent?.();
     return null;
    }
   }
   return await sendNow(message,sendKey,files,links);
  }}/>:<p className="ro-line" role="note"><ShellIcon name="eye"/><span>{t('viewOnly')}</span></p>}
  {usage&&(record?.usage?<p className="chat-usage" data-usage>{t(...counted('conversationUsage',record.usage.input+record.usage.output,count(record.usage.input+record.usage.output),count(record.usage.input),count(record.usage.output)))}</p>
   :<p className="chat-usage" aria-hidden="true">{'\u00a0'}</p>)}
 </>;
}
