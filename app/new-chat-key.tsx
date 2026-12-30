'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { openPage } from '@/app/beside-store';
import { inDockFrame } from '@/lib/early-frame';
import { letterOrShortcut, typingAMessage, watchMessageBox } from '@/lib/message-letters';
import { askComposerFocus, atRest, chatOnItsWay, keepLetter, startsNewChat } from '@/lib/composer-focus';
import { askNewTask, startsNewTask } from '@/lib/new-task-key';

// The shell draws this only for a person who can write; it listens for "N" (lib/composer-focus) and opens the new chat
// with its composer focused. Already on the new chat, it only focuses the composer; anywhere else it opens nothing while the
// letter may be a message's (lib/message-letters, #4983), and beside a message box it waits to see whether it begins a word (#5263).
// In Lead's dock, whose frame shows a chat and nothing else, it is a letter as any other.
export default function NewChatKey({href}:{href:string}) {
 const router=useRouter();
 useEffect(watchMessageBox,[]);
 // Before any key of the page's: they all let a letter pass that was taken already.
 useEffect(()=>{ const early=(event:KeyboardEvent)=>{ if(chatOnItsWay()&&atRest(event)) keepLetter(event); }; document.addEventListener('keydown',early,true); return ()=>document.removeEventListener('keydown',early,true); },[]);
 useEffect(()=>{
  const press=(event:KeyboardEvent)=>{
   if(inDockFrame()||!startsNewChat(event)) return;
   const away=location.pathname!==href||!!location.search;
   if(away&&typingAMessage()) return;
   event.preventDefault();
   letterOrShortcut(event,()=>{ askComposerFocus(href); if(away) openPage(href,router.push); });
  };
  document.addEventListener('keydown',press); return ()=>document.removeEventListener('keydown',press);
 },[href,router]);
 return null;
}

/** "T" for New task (#4908, lib/new-task-key), beside it: the board on the page opens its form, any other page but a chat goes to it. */
export function NewTaskKey({slug}:{slug:string}) {
 const router=useRouter();
 useEffect(()=>{
  const press=(event:KeyboardEvent)=>{
   if(!startsNewTask(event)) return;
   event.preventDefault();
   const form=`/c/${slug}/work/new`; if(!askNewTask()) openPage(form,router.push);
  };
  document.addEventListener('keydown',press); return ()=>document.removeEventListener('keydown',press);
 },[slug,router]);
 return null;
}
