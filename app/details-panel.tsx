'use client';
import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { panelCookies } from '@/lib/panel-cookies';
import { readStore } from '@/lib/hydrated';
import { besideNow, onBeside } from '@/app/beside-store';
import { useShellPlace } from '@/app/shell-place';

// The Agent's details panel, shown or hidden (#4171, #4548). One state for the whole frame: the chat page draws the panel, and
// what shows and hides it stands in the Shell around the page (the top bar's button, the Agent's face in the strip) as well as
// in the chat's head. It is a store and not a context value, as the Shell's place is (app/shell-place): a value that changes
// while a page streams in would make React draw that page a second time (#172).
//
// From 1024px up the panel stands beside the chat as the person left it, kept in a cookie the frame's read has, so the first paint
// is theirs; below that it slides over the chat, starts closed, and opening it leaves the kept choice alone
// (design-reference: state.detailsOpen, overlayDetails, @media (max-width: 1023px) .details). So it does in a chat that shares
// the window with another page, whatever the window's width (app/shell/beside.css).
export type DetailsPanel={overlay:boolean,expanded:boolean,toggle:(opener?:HTMLElement|null)=>void,open:(opener?:HTMLElement|null)=>void,close:()=>void,returnFocus:()=>void};
// `of`: the Agent whose details the open chat has, null when it has none, undefined until a chat has said so.
// `instead`: closes what stands beside the chat in the panel's place, what an Agent made (app/artifact-pane.tsx, #4562); the panel
// is hidden until it closes, and asking for the panel closes it.
type Held={of:string|null|undefined,beside:boolean,over:boolean,instead:(()=>void)|null};

const overlayQuery='(max-width: 1023px)';
const subscribe=(notify:()=>void)=>{const media=window.matchMedia(overlayQuery);media.addEventListener('change',notify);const off=onBeside(notify);return ()=>{media.removeEventListener('change',notify);off();};};
// Half a window has no room for it beside the chat either (#5172).
const covers=()=>window.matchMedia(overlayQuery).matches||!!besideNow().guest;
const seen=(element:HTMLElement|null|undefined)=>element?.isConnected&&element.getClientRects().length?element:null;

function panelStore(first:boolean) {
 const {get,set,subscribe:listen}=readStore<Held>({of:undefined,beside:first,over:false,instead:null});
 let opener:HTMLElement|null=null;
 const show=(next:boolean,from?:HTMLElement|null)=>{
  if(next) opener=from??null;
  if(covers()) { set({...get(),over:next}); return; }
  if(next) get().instead?.();
  set({...get(),beside:next});
  document.cookie=`${panelCookies.details}=${next?1:0}; path=/; max-age=31536000; samesite=lax`;
 };
 return {get,listen,first,
  toggle:(from?:HTMLElement|null)=>show(!(covers()?get().over:get().beside&&!get().instead),from),
  open:(from?:HTMLElement|null)=>show(true,from),
  close:()=>show(false),
  /** Stands in the panel's place until the answer is called. */
  instead:(close:()=>void)=>{ set({...get(),instead:close}); return ()=>{ if(get().instead===close) set({...get(),instead:null}); }; },
  // To what opened the panel, else to the button that shows it at this width.
  returnFocus:()=>(seen(opener)??seen(document.getElementById('btn-details'))??seen(document.querySelector<HTMLElement>('.dp-toggle')))?.focus(),
  // A chat opens with the choice as the browser keeps it now: another tab may have made it since this one was loaded.
  enter:(of:string|null)=>{
   const kept=document.cookie.split('; ').find(item=>item.startsWith(`${panelCookies.details}=`));
   set({...get(),of,beside:kept?!kept.endsWith('=0'):get().beside});
   return ()=>set({...get(),of:undefined,over:false});
  }};
}
type PanelStore=ReturnType<typeof panelStore>;
const DetailsContext=createContext<PanelStore|null>(null);

/** Holds the panel's state around the top bar, the Agent strip and the page (app/frame.tsx). `open`: the kept choice, as the frame's read had it. */
export function DetailsHold({open,children}:{open:boolean,children:ReactNode}) {
 const [store]=useState(()=>panelStore(open));
 return <DetailsContext value={store}>{children}</DetailsContext>;
}

function useStore() { const shell=useContext(DetailsContext); const [own]=useState(()=>panelStore(true)); return shell??own; }
function usePanel({get,listen,first,toggle,open,close,returnFocus}:PanelStore):DetailsPanel {
 const overlay=useSyncExternalStore(subscribe,covers,()=>false);
 const beside=useSyncExternalStore(listen,()=>get().beside&&!get().instead,()=>first);
 const over=useSyncExternalStore(listen,()=>get().over,()=>false);
 return {overlay,expanded:overlay?over:beside,toggle,open,close,returnFocus};
}

/** Takes the panel's place beside the chat. */
export const useDetailsPlace=()=>useStore().instead;

/** The panel for the chat that draws it. `agent`: whose details the chat has, null for a chat that has none. */
export function useDetailsPanel(agent:string|null):DetailsPanel {
 const store=useStore();
 // Before the paint that shows the chat, so what stands in the Shell arrives with it.
 useLayoutEffect(()=>store.enter(agent),[store,agent]);
 return usePanel(store);
}

/** The panel for what stands in the Shell. `onChat`: a chat's page is open. `chatAgent`: the Agent that chat is with, details or
 * none. `detailsOf`: the Agent whose panel this is, null when the chat has none; until the chat has said so (the server's draw,
 * and while the page hydrates) it is taken to be the chat's Agent. */
export function useShellDetails():{panel:DetailsPanel,onChat:boolean,chatAgent:string|null,detailsOf:string|null} {
 const store=useStore(); const place=useShellPlace(); const onChat=place.chat||place.section==='team';
 const said=useSyncExternalStore(store.listen,()=>store.get().of,()=>undefined);
 const chatAgent=said||(onChat&&place.agent||null);
 return {panel:usePanel(store),onChat,chatAgent,detailsOf:said===undefined?chatAgent:said};
}
