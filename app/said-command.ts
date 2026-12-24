'use client';
import { useEffect, useRef } from 'react';
import { saidCommand } from '@/lib/said-command.mjs';

// A chat opened with a learning command in its address (lib/said-command.mjs) starts its box with it once, and the address
// loses it, so a reload or Back does not write it again; an unsent message there waits aside. The box is read when the box is ready, whichever
// render gave it.
export function useSaidCommand(fill:(text:string)=>void,ready=true) {
 const filling=useRef(fill);
 useEffect(()=>{ filling.current=fill; });
 useEffect(()=>{
  if(!ready) return;
  const address=new URL(window.location.href);
  if(!address.searchParams.has('say')) return;
  const text=saidCommand(address.searchParams.get('say'),address.searchParams.get('about'));
  address.searchParams.delete('say'); address.searchParams.delete('about');
  window.history.replaceState(window.history.state,'',`${address.pathname}${address.search}${address.hash}`);
  if(text) filling.current(text);
 },[ready]);
}
