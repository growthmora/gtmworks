'use client';
import { useLayoutEffect, useRef } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { whileSaving } from './while-saving';

// The part a button stood in takes the keyboard once what it stood beside is drawn in its place: the nearest one still on
// the page. Whatever took the keyboard meanwhile keeps it.
function keep(around:HTMLElement[]) {
 if(document.activeElement&&document.activeElement!==document.body) return;
 const there=around.filter(box=>box.isConnected);
 const part=there.find(box=>box.matches('section,[role="tabpanel"],[role="dialog"],[role="menu"],dialog,main,.panel-card'))??there[0];
 if(!part) return;
 if(!part.hasAttribute('tabindex')) part.setAttribute('tabindex','-1');
 part.focus({preventScroll:true});
}

// The one "Try again" beside a part that could not be read. A press asks once and waits while that request is out. A read
// that comes takes the button away with its line, and the keyboard with it unless it is kept.
export function TryAgain({again,asking=false,className='link-btn',words}:{again:()=>void,asking?:boolean,className?:string,words?:string}) {
 const {t}=useI18n(); const button=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{
  const pressed=button.current!; const around:HTMLElement[]=[];
  for(let box=pressed.parentElement;box&&box!==document.body;box=box.parentElement) around.push(box);
  return ()=>{ if(document.activeElement===pressed) requestAnimationFrame(()=>keep(around)); };
 },[]);
 return <button ref={button} type="button" className={`${className} tap44`} onClick={()=>{ if(!asking) again(); }} {...whileSaving(asking)}>{words??t('tryAgain')}</button>;
}
