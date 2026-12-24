'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { askComposerFocus, startsNewChat } from '@/lib/composer-focus';
import { askNewTask, startsNewTask } from '@/lib/new-task-key';

// The shell draws this only for a person who can write; it listens for "N" (lib/composer-focus) and opens the new chat
// with its composer focused. Already on the new chat, it only focuses the composer.
export default function NewChatKey({href}:{href:string}) {
 const router=useRouter();
 useEffect(()=>{
  const press=(event:KeyboardEvent)=>{
   if(!startsNewChat(event)) return;
   event.preventDefault();
   askComposerFocus(href);
   if(location.pathname!==href||location.search) router.push(href);
  };
  document.addEventListener('keydown',press); return ()=>document.removeEventListener('keydown',press);
 },[href,router]);
 return null;
}

/** "T" for New task (#4908, lib/new-task-key), beside it: the board on the page opens its form, any other page goes to it. */
export function NewTaskKey({slug}:{slug:string}) {
 const router=useRouter();
 useEffect(()=>{
  const press=(event:KeyboardEvent)=>{
   if(!startsNewTask(event)||location.pathname.startsWith(`/c/${slug}/plan`)) return;
   event.preventDefault();
   if(!askNewTask()) router.push(`/c/${slug}/work/new`);
  };
  document.addEventListener('keydown',press); return ()=>document.removeEventListener('keydown',press);
 },[slug,router]);
 return null;
}
