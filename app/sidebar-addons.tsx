'use client';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { addonStanding, type AddonRow } from '@/lib/addons.mjs';

// An Add-on's sidebar entry (#1367) shows while the Add-on is on for the Company. The Shell draws it from the server's read
// (public.addons_on), and the Add-ons page tells it what it reads back after an install, a removal or the updater's end
// (app/settings-addons.tsx): at Settings' own address the page cannot draw the sidebar again (app/settings-redraw.ts,
// #3035), and the entry must show at once all the same (#3141). What the page told is kept per Company and Add-on until the
// server's read changes, which is then followed again.
const told=new Map<string,boolean>();
const listeners=new Set<()=>void>();
const keyOf=(company:string,addon:string)=>`${company} ${addon}`;
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };

/** The Add-ons page's rows for a Company, as it read them after a change: each Add-on's entry follows whether it is on. */
export function addonsShown(company:string,rows:AddonRow[]) {
 let changed=false;
 for(const row of rows) {
  const key=keyOf(company,row.addon), on=addonStanding(row).on;
  if(told.get(key)!==on) { told.set(key,on); changed=true; }
 }
 if(changed) listeners.forEach(listener=>listener());
}

/** `children` (the entry) while the Add-on is on for the Company: `on` as the server read it, or as the Add-ons page last told. */
export function SidebarAddon({company,addon,on,children}:{company:string,addon:string,on:boolean,children:ReactNode}) {
 const key=keyOf(company,addon);
 const shown=useSyncExternalStore(subscribe,()=>told.get(key)??on,()=>on);
 const read=useRef(on);
 useEffect(()=>{
  if(read.current===on) return;
  read.current=on;
  if(told.delete(key)) listeners.forEach(listener=>listener());
 },[key,on]);
 return shown?children:null;
}
