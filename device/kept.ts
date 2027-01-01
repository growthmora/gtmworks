import { useSyncExternalStore } from 'react';
import { buildHeader, linesType } from '@/lib/page-read.mjs';
import { cutOffSince, doubtReach, noInstall, onReach, reaches } from '@/lib/install-reach';
import { deviceAppOn } from '@/lib/device-door';
import { forgetReads, lastForgotten, readsOfPerson } from '@/lib/kept-reads';
import { movedScreen } from '@/lib/device-screens.mjs';

// The last reads (#5796, ADR 0115): each answer a page is drawn from is kept in this browser, for the signed-in person alone, and given
// in the install's place while it does not answer. A page drawn from one is marked with the time it was read (app/reach-line.tsx) and
// read again once the install is back (device/router.ts). Only reads: a write is never answered here.
const most=60;
// What is asked and not answered by then raises the question whether the install is there at all.
const slow=3000;
// `to`: a screen that only sends on to another moved one (Work to its board). `alone`: no Company's frame stands around it.
type Kept={person:string,at:number,data:Record<string,unknown>,pieces:string[],to?:string,alone?:true};

/** Who this browser's session says is signed in. It only chooses whose kept reads may be shown: the install checks the session itself. */
function signedIn():string|null {
 try {
  const parts=document.cookie.split('; ').flatMap(each=>{ const [,part,value]=/^sb-.+-auth-token(?:\.(\d+))?=(.*)$/.exec(each)??[]; return value===undefined?[]:[{part:Number(part??0),value}]; });
  const packed=decodeURIComponent(parts.sort((a,b)=>a.part-b.part).map(({value})=>value).join(''));
  const open=(text:string)=>atob(text.replaceAll('-','+').replaceAll('_','/'));
  const session=JSON.parse(packed.startsWith('base64-')?open(packed.slice(7)):packed) as {access_token:string};
  return (JSON.parse(open(session.access_token.split('.')[1])) as {sub?:string}).sub??null;
 } catch { return null; }
}

// Which reads were last answered from here, by their address, with the time each was read.
let fromHere:ReadonlyMap<string,number>=new Map();
const listeners=new Set<()=>void>();
function say(address:string,at:number|null) {
 if(at===(fromHere.get(address)??null)) return;
 const next=new Map(fromHere); if(at===null) next.delete(address); else next.set(address,at);
 fromHere=next; listeners.forEach(each=>each());
}
/** When a read last answered from here was read, in ms; null for one the install answered. */
export const keptAt=(address:string)=>fromHere.get(address)??null;
export const useKeptAt=(address:string)=>useSyncExternalStore(changed=>{ listeners.add(changed); return ()=>{ listeners.delete(changed); }; },()=>keptAt(address));

const stored=()=>'caches' in globalThis;
/** An answer in lines (lib/screen-answer.ts), or whole, as one; null for one that is not all there. */
function whole(text:string,type:string|null) {
 type Said={kind:string,to?:string,alone?:true,person?:string,data?:Record<string,unknown>,coming?:string[]};
 if(type!==linesType) return {...JSON.parse(text) as Said,pieces:[] as string[]};
 const [head,...said]=text.trimEnd().split('\n').map(line=>JSON.parse(line) as Said&{part:string,value?:unknown});
 const pieces=said.filter(line=>'value' in line);
 return pieces.length===(head.coming?.length??0)?{...head,data:{...head.data,...Object.fromEntries(pieces.map(({part,value})=>[part,value]))},pieces:pieces.map(({part})=>part)}:null;
}
// A read as it is asked for: its place among them all, and what was forgotten last by then.
type Begun={at:number,forgotten:string};
let asks=0;
const begin=():Begun=>({at:++asks,forgotten:lastForgotten()});
/** Whether what came for it may be kept still: nothing was forgotten since, and the Device app is on. */
const may=({forgotten}:Begun)=>lastForgotten()===forgotten&&deviceAppOn();
// The newest ask kept at each address. Two reads of one may cross, and the earlier one never takes the later one's place.
const newest=new Map<string,number>();
async function put(begun:Begun,person:string,address:string,read:Omit<Kept,'person'|'at'>) {
 if(!may(begun)||begun.at<(newest.get(address)??0)) return;
 newest.set(address,begun.at);
 const mine=await caches.open(readsOfPerson(person));
 await mine.put(address,Response.json({person,at:Date.now(),...read} satisfies Kept));
 if(signedIn()===person) await forgetReads(person);
 const held=await mine.keys(); await Promise.all(held.slice(0,Math.max(0,held.length-most)).map(each=>mine.delete(each)));
 // They signed out while this was on its way, or what was read was forgotten. Only theirs goes: another may have signed in, and be reading.
 if(signedIn()!==person) await caches.delete(readsOfPerson(person)); else if(!may(begun)) await mine.delete(address);
}
const keptRead=async(address:string):Promise<Kept|null>=>{
 const person=signedIn(); if(!person||!stored()) return null;
 const held=await caches.match(address,{cacheName:readsOfPerson(person)}).catch(()=>undefined);
 return held?await held.json() as Kept:null;
};

/** Keeps the answer to a screen's read. One that sends the person away or finds nothing ends what was kept of it, and, as it may be that they
 * are no Member of the Company any more, which it does not say, every other read kept for them: those are kept again as they are opened. */
async function keepScreen(begun:Begun,address:string,answer:Response) {
 const person=signedIn(), read=whole(await answer.text(),answer.headers.get('content-type')); if(!read) return;
 if(read.kind==='go'&&read.to?.startsWith('/sign-in')) { await forgetReads(); return; }
 if(read.kind==='missing'||read.to?.startsWith('/no-company')) { await forgetReads(''); return; }
 if(read.to!==undefined&&movedScreen(read.to.split(/[?#]/)[0])) { if(person) await put(begun,person,address,{data:{},pieces:[],to:read.to}); return; }
 if(read.kind!=='screen') { if(person) await (await caches.open(readsOfPerson(person))).delete(address); return; }
 if(person&&read.person===person) await put(begun,person,address,{data:read.data??{},pieces:read.pieces,...(read.alone?{alone:true}:{})});
}
// A Conversation's newest messages are read by its transcript (app/conversation/engine-page.ts) again and again as it grows, so the last
// of those reads is what its page opens with. That read itself is never answered from here: the transcript would take it for the Engine's word.
const messagesOf=(conversation:string)=>`/api/conversations/kept/${conversation}`;
// `person`: who it was asked for, since the answer names nobody and another may have signed in meanwhile.
async function keepMessages(begun:Begun,person:string|null,address:string,answer:Response) {
 const read=await answer.json() as {state?:string};
 if(person&&person===signedIn()&&(read.state==='found'||read.state==='none')) await put(begun,person,address,{data:read,pieces:[]});
}

/** The kept answer to a screen's read, as it was asked for: in lines, or whole. */
async function keptScreen(address:string,lines:boolean):Promise<Response|null> {
 const held=await keptRead(address); if(!held) return null;
 if(held.to!==undefined) return Response.json({kind:'go',to:held.to});
 const {person,data}=held, head={kind:'screen',person,...(held.alone?{alone:true}:{})}, url=new URL(address,location.origin); let {pieces}=held;
 if(url.pathname==='/api/screens/conversation') {
  const messages=await keptRead(messagesOf(url.searchParams.get('id')??''));
  // Read whole, its page has its messages already.
  data.messages=lines?messages?.data??data.messages:null;
  pieces=[...new Set([...pieces,...data.messages?['messages']:[]])];
 }
 say(address,held.at);
 // What follows a screen's head (`rest`, lib/screen-answer.ts) stands beside it in a read that comes whole.
 if(!lines) { const {rest,...first}=data; return Response.json({...head,data:pieces.includes('rest')?{...first,...rest as object}:data}); }
 const said=[{...head,data:{...data,...Object.fromEntries(pieces.map(name=>[name,null]))},coming:pieces},...pieces.map(part=>({part,value:data[part]}))];
 return new Response(said.map(line=>`${JSON.stringify(line)}\n`).join(''),{headers:{'Content-Type':linesType}});
}

/** A newer release's read is not for these files to draw (device/reads.ts), so it takes no kept one's place. */
const ofThisRelease=({headers}:Response)=>{ const own=process.env.NEXT_DEPLOYMENT_ID; return !own||(headers.get(buildHeader)??own)===own; };
/** The install's answer, or null where it gave none, or the page is cut off while it is waited for. */
async function answerOf(ask:()=>Promise<Response>):Promise<Response|null> {
 const doubt=setTimeout(doubtReach,slow); let off=()=>{};
 const cut=new Promise<null>(resolve=>{ off=onReach(()=>{},()=>resolve(null)); });
 try { const answer=await Promise.race([ask(),cut]); return answer&&!noInstall(answer)?answer:null; }
 catch(error) { if(error instanceof DOMException) throw error; return null; }
 finally { clearTimeout(doubt); off(); }
}
async function screenRead(address:string,lines:boolean,ask:()=>Promise<Response>):Promise<Response> {
 // Asked once more where the install turns out to be there: one request lost is not an install that is gone.
 for(const last of [false,true]) {
  if(cutOffSince()!==null) { const held=await keptScreen(address,lines); if(held) return held; }
  const begun=begin(), answer=await answerOf(ask);
  if(answer) { say(address,null); if(answer.ok&&stored()&&ofThisRelease(answer)) void keepScreen(begun,address,answer.clone()).catch(()=>undefined); return answer; }
  if(!last&&!await reaches()) { const held=await keptScreen(address,lines); if(held) return held; break; }
 }
 throw new TypeError(`${address.split('?')[0]} could not be read`);
}

/** Every read a page is drawn from goes through here from now on, under whatever else the page puts around `fetch`. */
export function keepReads() {
 const ask=window.fetch.bind(window);
 window.fetch=async(input,init)=>{
  const url=new URL(input instanceof Request?input.url:String(input),location.href), method=init?.method??(input instanceof Request?input.method:'GET');
  const send=()=>ask(input,init);
  // Turned off, in this tab or another, the app keeps nothing more (app/settings-account-parts.tsx).
  if(method.toUpperCase()!=='GET'||url.origin!==location.origin||!deviceAppOn()) return send();
  // The Plan board's page is a frame of its own, which only the install fills.
  if(url.pathname.startsWith('/api/screens/')&&url.pathname!=='/api/screens/plan') return screenRead(url.pathname+url.search,new Headers(init?.headers).get('accept')===linesType,send);
  const conversation=url.pathname==='/api/conversations'&&url.searchParams.get('intent')==='read'&&url.searchParams.get('offset')==='0'&&url.searchParams.get('conversation');
  if(!conversation||!stored()) return send();
  const begun=begin(), person=signedIn(), answer=await send(); if(answer.ok) void keepMessages(begun,person,messagesOf(conversation),answer.clone()).catch(()=>undefined);
  return answer;
 };
}
