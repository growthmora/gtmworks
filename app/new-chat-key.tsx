'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { takenBeside } from '@/app/beside-store';
import { inDockFrame } from '@/lib/early-frame';
import { typingAMessage, watchMessageBox } from '@/lib/message-letters';
import { askComposerFocus, startsNewChat } from '@/lib/composer-focus';
import { askNewTask, startsNewTask } from '@/lib/new-task-key';

// The shell draws this only for a person who can write; it listens for "N" (lib/composer-focus) and opens the new chat
// with its composer focused. Already on the new chat, it only focuses the composer; anywhere else it opens nothing while the
// letter may be a message's (lib/message-letters, #4983). In Lead's dock, whose frame shows a chat and nothing else, it does nothing.
export default function NewChatKey({href}:{href:string}) {
 const router=useRouter();
 useEffect(watchMessageBox,[]);
 useEffect(()=>{
  const press=(event:KeyboardEvent)=>{
   if(inDockFrame()||!startsNewChat(event)) return;
   const away=location.pathname!==href||!!location.search;
   if(away&&typingAMessage()) return;
   event.preventDefault();
   askComposerFocus(href);
   if(away&&!takenBeside(href)) router.push(href);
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
   const form=`/c/${slug}/work/new`; if(!askNewTask()&&!takenBeside(form)) router.push(form);
  };
  document.addEventListener('keydown',press); return ()=>document.removeEventListener('keydown',press);
 },[slug,router]);
 return null;
}
