import { dismissToast, toast } from '@/app/toast';
import { fetchFor } from '@/lib/drawn-for.mjs';

// A page open after its session ended, or after another account signed in on this browser (#4225). Every read and write of it is
// refused from then on, each in words of its own ("not found", "your role cannot"), so the page says the one thing that is
// true, with the way back. A write such a page still sends is refused by the request proxy, since it says whom it was drawn for. The Company's one poll (app/sidebar-live.tsx) hears it: 401 is
// signed out, 409 another account, and 404 one who is no Member of the Company any more: a reload then says so, with the
// way on (app/no-company).

/** Every write this page sends says whom it was drawn for (proxy.ts refuses it once another person is signed in), its server
 * actions and the Plan board's, which are sent through this page, among them; until the page goes. */
let drawnFor:string|null=null;
/** The person this page was drawn for, for a write that goes past the request proxy (app/set-password-form.tsx: the password
 * goes straight to the auth service); null on a page of no Company. */
export const pagePerson=()=>drawnFor;
export function writesAre(person:string) {
 let standing=true; drawnFor=person;
 window.fetch=fetchFor(window.fetch.bind(window),{person,origin:location.origin,on:()=>standing});
 return ()=>{ standing=false; drawnFor=null; };
}

/** Sign in, and back to this page. */
export const signInHref=()=>typeof location==='undefined'?'/sign-in':`/sign-in?next=${encodeURIComponent(location.pathname+location.search+location.hash)}`;

// One refusal may be the auth server's moment, so it takes two in a row; said again about every minute while it lasts, as
// any other toast takes its place.
const saidAfter=2; const againEvery=12; const shownFor=65000;
/** What the poll's answers say of the session, told each one. */
export function sessionWatch() {
 let refused=0;
 return (status:number,say:(key:string)=>string)=>{
  if(status!==401&&status!==409&&status!==404) { if(refused>=saidAfter&&status===200) dismissToast(); if(status===200) refused=0; return; }
  refused+=1;
  if(refused<saidAfter||(refused-saidAfter)%againEvery) return;
  if(status===401) toast(say('sessionSignedOut'),{icon:'alert',time:shownFor,action:{label:say('signInAgain'),run:()=>location.assign(signInHref())}});
  else toast(say(status===404?'sessionNoMember':'sessionOther'),{icon:'alert',time:shownFor,action:{label:say('sessionReload'),run:()=>location.reload()}});
 };
}
