'use client';
import { useEffect } from 'react';
import { saidCommand } from '@/lib/said-command.mjs';

// A chat opened with a learning command in its address (lib/said-command.mjs) fills its box with it once, and the address
// loses it, so a reload or Back does not fill it again.
export function useSaidCommand(fill:(text:string)=>void,ready=true) {
 useEffect(()=>{
  if(!ready) return;
  const address=new URL(window.location.href);
  const text=saidCommand(address.searchParams.get('say'),address.searchParams.get('about'));
  if(!address.searchParams.has('say')) return;
  address.searchParams.delete('say'); address.searchParams.delete('about');
  window.history.replaceState(window.history.state,'',`${address.pathname}${address.search}${address.hash}`);
  if(text) fill(text);
 },[ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the box is there
}
