'use client';
// A region that reads says when it settled (#2752, spec #2749): its element holds `aria-busy="true"` while a read it owns
// is open and `false` once the answer is drawn, so a test (tests/settled.ts) and a screen
// reader wait on that one signal, never on a timer or a count of requests.
// A region whose reads live in one hook or store sets the attribute itself, from that owner's own count of open reads
// (the Conversation's page, the sidebar's poll, the apps' store). A region drawn from many parts that each read, such as
// an Agent's page, is a `ReadRegion`: each part that reads says so with `useReadOpen`, and the region is busy while any
// of them is.
import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ComponentPropsWithoutRef } from 'react';
import { readOrder, type ReadOrder } from '@/lib/read-order';

type Reads={hold:()=>()=>void,subscribe:(listener:()=>void)=>()=>void,busy:()=>boolean};
function makeReads():Reads {
 let open=0; const listeners=new Set<()=>void>();
 const tell=()=>listeners.forEach(listener=>listener());
 return {
  hold:()=>{ open++; tell(); let released=false; return ()=>{ if(released) return; released=true; open--; tell(); }; },
  subscribe:listener=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; },
  busy:()=>open>0,
 };
}
const Region=createContext<Reads|null>(null);

/** An element that is busy while a part inside it reads (`useReadOpen`), and settled once every part's answer is drawn; `busy` is
 a read its owner counts itself (the apps' store), held beside them. */
export function ReadRegion({children,busy:also=false,...props}:ComponentPropsWithoutRef<'div'>&{busy?:boolean}) {
 const [reads]=useState(makeReads);
 const busy=useSyncExternalStore(reads.subscribe,reads.busy,()=>false);
 return <div {...props} aria-busy={busy||also}><Region value={reads}>{children}</Region></div>;
}

/** A part that reads says it does while `open`: the nearest `ReadRegion` stays busy until it is not. No region, no effect. */
export function useReadOpen(open:boolean) {
 const region=useContext(Region);
 useLayoutEffect(()=>open&&region?region.hold():undefined,[open,region]);
}

/** A part's own reads (#4455, #4772): the order they are asked through (lib/read-order.ts), so an older answer never replaces a newer
 * one, and whether one is out, which the nearest `ReadRegion` is told too, so the part that orders its reads says when it
 * settled with nothing more to write. `atOnce`: the part reads as it is drawn, so it is busy from its first frame. A part
 * that reads again on a timer, with nothing for a person to wait for, takes `useState(readOrder)` instead and stays quiet. */
export function useReads(atOnce=false):readonly [ReadOrder,boolean] {
 const [out,setOut]=useState(atOnce?1:0);
 const [reads]=useState(()=>readOrder(setOut));
 useReadOpen(out>0);
 return [reads,out>0];
}
