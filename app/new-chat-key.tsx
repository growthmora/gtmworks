'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { inDockFrame } from '@/lib/early-frame';
import { typingAMessage, watchMessageBox } from '@/lib/message-letters';
import { askComposerFocus, startsNewChat } from '@/lib/composer-focus';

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
   if(away) router.push(href);
  };
  document.addEventListener('keydown',press); return ()=>document.removeEventListener('keydown',press);
 },[href,router]);
 return null;
}
