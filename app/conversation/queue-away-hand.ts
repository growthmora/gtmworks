import { carriedRef } from '@/lib/carried-boards.mjs';
import { cutOffSince, onReach } from '@/lib/install-reach';
import { queuedElsewhere } from './queued-elsewhere';
import { changeQueue, cutIn, nextUp, ownsQueue, queueActs, readQueue, whileClosed } from './queue-store';

// A message sent while the page was cut off (#5796) goes once the install answers again, also when its person has left the chat since:
// the chat's own composer hands its queue on only while it is open (composer.tsx). As from there, each goes under its send key and only
// while no Turn runs, one tab at a time. Whatever else the server says of one waits for the chat to be opened, which tells its person.
const again=[2000,5000,10_000,30_000];

/** Hands on the next message; whether there is more to do a moment later. */
async function hand(person:string,conversation:string):Promise<boolean> {
 // An answer may come once another person has signed in, in another tab: what they wrote is not written over.
 const change=(act:Parameters<typeof changeQueue>[2])=>{ if(ownsQueue(person)) changeQueue(person,conversation,act); };
 const entry=nextUp(readQueue(person,conversation)), company=readQueue(person,conversation).entries.find(each=>each.cut)?.cut;
 if(!entry||!company) return false;
 change(queue=>queueActs.handing(queue,entry.id,true));
 const response=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,message:entry.text,sendKey:entry.key,idle:true,
  ...(entry.handing||entry.unsure?{again:true}:{}),...(entry.pressed?{pressed:entry.pressed}:{}),...(entry.carries?{carry:JSON.stringify(entry.carries.map(carriedRef))}:{})})}).catch(()=>null);
 if(response?.ok) { change(queue=>queueActs.remove(queue,entry.id)); return true; }
 const error=response&&await response.json().then((said:{error?:string})=>said.error,()=>null);
 if(!error||error==='conversationFailed') { change(queue=>queueActs.handing(queue,entry.id,false,{unsure:true})); return true; }
 if(error==='queueBusy') { change(queue=>queueActs.handing(queue,entry.id,false)); return true; }
 if(error==='queueUnknown') { change(queue=>queueActs.doubt(queue,entry.id)); return true; }
 change(queue=>queueActs.uncut(queueActs.handing(queue,entry.id,false))); return false;
}

/** Hands on, from any page of the Company, what this person sent while cut off in chats no page has open. Answers how to end it. */
export function handsOn(person:string):()=>void {
 const waits=new Map<string,ReturnType<typeof setTimeout>|undefined>();
 let over=false;
 const go=async(conversation:string,tries:number)=>{
  if(over||cutOffSince()!==null) { waits.delete(conversation); return; }
  waits.set(conversation,undefined);
  const before=readQueue(person,conversation).entries.length;
  // Open in a tab, its composer hands it on; should it be left before it has, this does.
  const more=await whileClosed(conversation,()=>hand(person,conversation))??!!nextUp(readQueue(person,conversation));
  if(over||!more||!cutIn(person).includes(conversation)) { waits.delete(conversation); return; }
  const next=readQueue(person,conversation).entries.length<before?0:tries+1;
  waits.set(conversation,setTimeout(()=>void go(conversation,next),again[Math.min(next,again.length-1)]));
 };
 const start=()=>{ for(const conversation of cutIn(person)) if(!waits.has(conversation)) void go(conversation,0); };
 const off=onReach(start), deaf=queuedElsewhere(start); start();
 return ()=>{ over=true; off(); deaf(); for(const timer of waits.values()) clearTimeout(timer); };
}
