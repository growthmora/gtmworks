'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { queueActs, useQueue, type Waiting } from '@/app/conversation/queue-store';
import { timesHeld } from '@/app/conversation/queued-rows';
import { carriedOf, type Carried, type Sending } from '@/lib/sending';
import type { ConversationMessage } from '@/lib/conversations';

// A message with files or links that waits in the Engine's queue (ADR 0049 item 3) is held by the Engine in memory alone:
// a restart loses it and retires its row, and with its page closed by then nothing tells its person. So the browser that
// sent it keeps it (./queue-store.ts) until a read of the session holds the row that took its place, a Stop lets it go or
// its person deletes it. A Conversation opened again that holds no row of it draws it as not sent; nothing sends it again
// by itself.
type Page={messages:ConversationMessage[],hasMore:boolean};

/** What a read of the session says of the kept messages, oldest first. One `ran` when a message it did not hold as it was
 * sent holds its words, alone or with others, and as many files and links as it carried (the Engine renames a file of a
 * name it has, and draws a link as a file). Each file and each copy of the words stands for one kept message, so of two
 * alike only as many ran as the chat holds. A message summed up since keeps its id, and is read still. Of the rest, one
 * whose row is there still `waits`, one the page does not reach back far enough to say of is `unknown`, and any other is
 * `lost`. */
function keptStates(kept:readonly Waiting[],{messages,hasMore}:Page) {
 const said=messages.filter(message=>message.author==='person');
 const files=new Map<number,number>(); const words=new Map<string,number>();
 return kept.map(each=>{
  const carried=each.files.length+each.links.length; const typed=!!each.text.trim();
  const times=(message:ConversationMessage)=>typed?timesHeld(message.body,each.text):message.body.trim()||!carried?0:1;
  // The row the Engine queued it on has no row number here.
  const by=said.find(message=>!message.queued&&message.row!==undefined&&!each.before.includes(message.id)
   &&(message.files?.length??0)-(files.get(message.id)??0)>=carried&&times(message)>(words.get(`${message.id}:${each.text}`)??0));
  if(by) {
   files.set(by.id,(files.get(by.id)??0)+carried); words.set(`${by.id}:${each.text}`,(words.get(`${by.id}:${each.text}`)??0)+1);
   return {each,state:'ran' as const,row:by.id};
  }
  if(said.some(message=>(message.queued||message.row===undefined)&&times(message)>0)) return {each,state:'waits' as const};
  return {each,state:hasMore&&!said.some(message=>each.before.includes(message.id))?'unknown' as const:'lost' as const};
 });
}

/** Keeps what `sends` left waiting in the Engine, and answers those the chat lost, as the thread draws them by `name`. `page` is the session as read;
 * `read` says a read made since this page opened has answered. One the page shows to have run is let go at once, so that a
 * later /undo or edit of it cannot make it look lost. Only what was kept before the page opened is taken as lost: a page
 * already open is told of a loss by its live read, and its copy of the session may be older than another tab's send. */
export function useWaitingKept(person:string,name:string,conversation:string,sends:readonly Sending[],page:Page|null,read:boolean) {
 const [queue,change]=useQueue(person||null,conversation);
 const [opened]=useState(()=>new Set(queue.waiting?.map(each=>each.key)));
 const [seen]=useState(()=>new Set<string>());
 useEffect(()=>{
  for(const send of sends) {
   if(!send.queued||!send.run||send.posting||send.ended||seen.has(send.key)) continue;
   const {files,links,chats}=carriedOf(conversation,send.key);
   if(!files.length&&!links.length&&!chats.length) continue;
   seen.add(send.key);
   const before=page?.messages.flatMap(message=>message.author==='person'&&message.row!==undefined?[message.id]:[])??[];
   change(queue=>queueActs.keep(queue,{key:send.key,run:send.run!,text:send.body,at:send.at,before,files:send.files,links,chats,...(send.pressed?{pressed:send.pressed}:{}),...(send.carries?{carries:send.carries}:{})}));
  }
 },[sends,page,conversation,change,seen]);
 const judged=useMemo(()=>page?keptStates(queue.waiting??[],page):[],[page,queue.waiting]);
 const ran=judged.flatMap(one=>one.state==='ran'?[one]:[]);
 const ranKeys=ran.map(one=>one.each.key).join(' '); const ranRows=ran.map(one=>one.row).join(' ');
 useEffect(()=>{ if(ranKeys) change(queue=>queueActs.ran(queue,ranKeys.split(' '),ranRows.split(' ').map(Number))); },[ranKeys,ranRows,change]);
 // One this tab draws itself, still on its way or already not sent, is left to it.
 const lost=useMemo(()=>judged.filter(({each,state})=>read&&state==='lost'&&opened.has(each.key)&&!sends.some(send=>send.run===each.run&&(!send.ended||send.lost))).map(one=>one.each),[judged,sends,read,opened]);
 const forget=useCallback((turnOrKey:string)=>{ change(queue=>queueActs.unkeep(queue,turnOrKey)); },[change]);
 const drawn=useMemo(()=>lost.map((each,at):ConversationMessage=>({id:keptId(at),author:'person',author_name:name,body:each.text,created_at:each.at,kind:'sending',ended:true,unsent:true,
  ...(each.files.length?{files:each.files.map((file,id)=>({id,name:file}))}:{}),waited:{add:each.files.length?[...each.files,...each.links]:[],drop:()=>forget(each.key)}})),[lost,name,forget]);
 return {lost,drawn,forget};
}

const keptId=(at:number)=>-1_000_000_000-at;
/** The lost message drawn under `id`, and what Send again sends where its person need add nothing. */
export function keptSend(lost:readonly Waiting[],id:number):{kept:Waiting,send:[Sending,Carried]}|null {
 const kept=lost.find((_,at)=>keptId(at)===id); if(!kept) return null;
 const along={...(kept.pressed?{pressed:kept.pressed}:{}),...(kept.carries?{carries:kept.carries}:{})};
 return {kept,send:[{id,key:kept.key,body:kept.text,files:[],at:kept.at,posting:false,...along},{files:[],links:kept.links,chats:kept.chats,...along}]};
}
