'use client';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { addonStanding, type AddonRow } from '@/lib/addons.mjs';

// An Add-on's sidebar entry (#1367) shows while the Add-on is on for the Company. The Shell draws it from the server's read
// (public.addons_on), and the Add-ons page tells it what it reads back after an install, a removal or the updater's end
// (app/settings-addons.tsx): at Settings' own address the page cannot draw the sidebar again (app/settings-redraw.ts,
// #3035), and the entry must show at once all the same (#3141). What the page told holds only until the server reads them
// again (`drawn` changes; a failed read has no say), or the entry is gone (another Company's sidebar): then the server's read holds.
const told=new Map<string,boolean>();
const listeners=new Set<()=>void>();
const keyOf=(company:string,addon:string)=>`${company} ${addon}`;
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const notify=()=>listeners.forEach(listener=>listener());
const forget=(key:string)=>{ if(told.delete(key)) notify(); };

/** The Add-ons page's rows for a Company, as it read them: each Add-on's entry follows whether it is on. */
export function addonsShown(company:string,rows:AddonRow[]) {
 let changed=false;
 for(const row of rows) {
  const key=keyOf(company,row.addon), on=addonStanding(row).on;
  if(told.get(key)!==on) { told.set(key,on); changed=true; }
 }
 if(changed) notify();
}

/** Whether the Add-on is on for the Company now: `on` as the server read it, or as the Add-ons page told since. */
export const useAddonOn=(company:string,addon:string,on:boolean)=>useSyncExternalStore(subscribe,()=>told.get(keyOf(company,addon))??on,()=>on);

/**
 * `children` (the entry) while the Add-on is on for the Company: `on` as the server read it, or as the Add-ons page told
 * since. `drawn` marks the server's read of `on`, a new one for each, and is null when that read failed: it then has no say.
 */
export function SidebarAddon({company,addon,on,drawn,children}:{company:string,addon:string,on:boolean,drawn:number|null,children:ReactNode}) {
 const key=keyOf(company,addon);
 const shown=useAddonOn(company,addon,on);
 const read=useRef(drawn);
 useEffect(()=>{
  if(drawn===null||read.current===drawn) return;
  read.current=drawn;
  forget(key);
 },[key,drawn]);
 useEffect(()=>()=>forget(key),[key]);
 return shown?children:null;
}
