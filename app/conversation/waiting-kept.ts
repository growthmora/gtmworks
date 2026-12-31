'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { queueActs, useQueue, type Waiting } from '@/app/conversation/queue-store';
import { holdsWords } from '@/app/conversation/queued-rows';
import { carriedOf, type Carried, type Sending } from '@/lib/sending';
import type { ConversationMessage } from '@/lib/conversations';

// A message with files or links that waits in the Engine's queue (ADR 0049 item 3) is held by the Engine in memory alone:
// a restart loses it and retires its row, and with its page closed by then nothing tells its person. So the browser that
// sent it keeps it (./queue-store.ts) until a read of the session holds the row that took its place, a Stop lets it go or
// its person deletes it. A Conversation opened again that holds no row of it draws it as not sent; nothing sends it again
// by itself.
type Page={messages:ConversationMessage[],hasMore:boolean};

/** What a read of the session says of a kept message: it `ran` (a row newer than the send holds its words, alone or with
 * others), its row is there still (`waits`), the page does not reach back far enough to say (`unknown`), or it is `lost`. */
function keptState(kept:Waiting,{messages,hasMore}:Page):'ran'|'waits'|'unknown'|'lost' {
 const said=messages.filter(message=>message.author==='person');
 const holds=(message:ConversationMessage)=>kept.text.trim()?holdsWords(message.body,kept.text):!message.body.trim()&&!!message.files?.length;
 if(said.some(message=>!message.queued&&(message.row??0)>kept.after&&holds(message))) return 'ran';
 // The row the Engine queued it on has no row number here.
 if(said.some(message=>(message.queued||message.row===undefined)&&holds(message))) return 'waits';
 return hasMore&&!said.some(message=>message.row!==undefined&&message.row<=kept.after)?'unknown':'lost';
}

/** Keeps what `sends` left waiting in the Engine, and answers those the chat lost, as the thread draws them by `name`. `page` is the session as read;
 * `read` says a read made since this page opened has answered. Only what was kept before the page opened is judged: a page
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
   const after=Math.max(0,...page?.messages.map(message=>message.author==='person'?message.row??0:0)??[]);
   change(queue=>queueActs.keep(queue,{key:send.key,run:send.run!,text:send.body,at:send.at,after,files:send.files,links,chats,...(send.pressed?{pressed:send.pressed}:{}),...(send.carries?{carries:send.carries}:{})}));
  }
 },[sends,page,conversation,change,seen]);
 const judged=useMemo(()=>read&&page?(queue.waiting??[]).filter(each=>opened.has(each.key)).map(each=>({each,state:keptState(each,page)})):[],[read,page,queue.waiting,opened]);
 const ran=judged.filter(one=>one.state==='ran').map(one=>one.each.key).join(' ');
 useEffect(()=>{ for(const key of ran?ran.split(' '):[]) change(queue=>queueActs.unkeep(queue,key)); },[ran,change]);
 // One this tab draws itself, still on its way or already not sent, is left to it.
 const lost=useMemo(()=>judged.filter(({each,state})=>state==='lost'&&!sends.some(send=>send.run===each.run&&(!send.ended||send.lost))).map(one=>one.each),[judged,sends]);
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
