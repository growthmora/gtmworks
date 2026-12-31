import { createContext, startTransition, useContext, useOptimistic, type ComponentProps } from 'react';
import { opensHere } from '@/lib/opens-here';
import { router } from './router';

// next/link for gtmworks's components, answered by the Device app's own router (device/next-navigation.ts says how). It is given an
// address in words, the only kind they give.
type Given=Omit<ComponentProps<'a'>,'href'>&{href:string,replace?:boolean,scroll?:boolean,prefetch?:unknown};
const Status=createContext({pending:false});
export const useLinkStatus=()=>useContext(Status);

export default function Link({href,replace=false,scroll,prefetch,onClick,children,...rest}:Given) {
 void prefetch; // lib/link.tsx prepares a page itself, as the person points at its link.
 const [status,setStatus]=useOptimistic({pending:false});
 return <a {...rest} href={href} onClick={event=>{
  onClick?.(event);
  if(event.defaultPrevented||!opensHere(event,event.currentTarget)) return;
  event.preventDefault();
  startTransition(()=>{ setStatus({pending:true}); router[replace?'replace':'push'](href,{scroll}); });
 }}><Status value={status}>{children}</Status></a>;
}
