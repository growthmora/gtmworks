import { dismissToast, toast } from '@/app/toast';

// A page open after its session ended, or after another account signed in on this browser (#4225). Every read and write of it is
// refused from then on, each in words of its own ("not found", "your role cannot"), so the page says the one thing that is
// true, with the way back. The Company's one poll (app/sidebar-live.tsx) hears it: 401 is signed out, 409 another account, and 404 one
// who is no Member of the Company any more: a reload then says so, with the way on (app/no-company).

/** Sign in, and back to this page. */
export const signInHref=()=>typeof location==='undefined'?'/sign-in':`/sign-in?next=${encodeURIComponent(location.pathname+location.search)}`;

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
