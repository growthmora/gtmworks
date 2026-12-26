'use client';
import { useState } from 'react';
import { useComposerPlace } from '@/app/composer-place';
import { openPage } from '@/app/beside-store';
import { boardIcons } from '@/app/conversation/carried';
import { toast } from '@/app/toast';
import { useRouter } from 'next/navigation';
import { ShellIcon } from '@/components/shell-icon';
import { boardAddress, cardAddress } from '@/lib/card-address';
import { carriedKey, type Carried } from '@/lib/carried-boards.mjs';
import type { CarriedThere } from '@/lib/carried-check.mjs';
import { useI18n } from '@/lib/i18n-client';
import { boardTab } from '@/lib/chat-tabs.mjs';

/** Where what a message carried is: a Task opens over its board, and a node is found on its whiteboard. */
const addressOf=(slug:string,{board,thing}:Carried)=>board.kind==='kanban'?thing?cardAddress(slug,thing.id,board.id):boardAddress(slug,board.id)
 :`/c/${slug}/${boardTab(board)}${thing?`?node=${encodeURIComponent(thing.id)}`:''}`;

// What a sent message carried (#5173), under its words: the board it was written beside, and the Tasks and nodes put into it, by the names
// they had then. A press asks first whether it is still there, so one deleted since says so in place of a page with nothing on it.
export function SentCarried({carries,slug}:{carries?:readonly Carried[],slug:string}) {
 const {t}=useI18n(); const router=useRouter(); const place=useComposerPlace(); const [asking,setAsking]=useState<string|null>(null);
 if(!carries?.length) return null;
 const open=async(one:Carried,key:string,name:string)=>{
  if(asking) return; setAsking(key);
  const asked=new URLSearchParams({company:place?.company??'',kind:one.board.kind,board:one.board.id,...(one.thing?{thing:one.thing.id}:{})});
  // One that could not be asked about is opened: its page says what it finds.
  const there=await fetch(`/api/carried-board?${asked}`,{cache:'no-store'}).then(async response=>response.ok?(await response.json() as {there:CarriedThere}).there:'unread').catch(()=>'unread');
  setAsking(null);
  if(there==='boardGone') { toast(t('carriedBoardGone',one.board.name||t('carriedUntitled')),{icon:'alert'}); return; }
  if(there==='thingGone') toast(t('carriedThingGone',name),{icon:'alert'});
  openPage(addressOf(slug,there==='thingGone'?{board:one.board}:one),router.push);
 };
 return <div className="msg-files msg-carried" role="group" aria-label={t('carriedSent')}>{carries.map(one=>{
  const key=carriedKey(one), name=(one.thing?one.thing.words:one.board.name)||t(one.thing?'carriedUnnamed':'carriedUntitled');
  return <button key={key} type="button" className="file-chip file-chip--ref" data-carried={one.thing?one.board.kind==='kanban'?'task':'node':'board'} title={name} aria-busy={asking===key||undefined}
   aria-label={t(one.thing?'carriedOpenThing':'carriedOpenBoard',name,one.board.name||t('carriedUntitled'))} onClick={()=>void open(one,key,name)}>
   <ShellIcon name={!one.thing?boardIcons[one.board.kind]:one.board.kind==='kanban'?'todo':'branch'}/><bdi dir="auto">{name}</bdi></button>; })}</div>;
}
