import type { ScreenRead } from '@/lib/screen-read';
import type { FrameScreen } from '@/app/c/[slug]/frame-read';
import { buildHeader, linesType, pageReadHeader } from '@/lib/page-read.mjs';
import type { Place } from './address';

/** `ahead`: for a page only prepared; `first`: for the page the browser just opened; `whole`: for the page already drawn, which has its
 * parts, its messages too, and takes its read as one. */
type How={ahead?:boolean,first?:boolean,whole?:boolean};
type Drawn<Data>=Extract<ScreenRead<Data>,{kind:'screen'}>;
/** What a place is drawn from, all asked at once; null where the person is told "not found". `to` is where they are sent
 * instead, and then the others never answer: what is on the page stays until the browser has gone. `frameRead`: the frame's read as it was
 * answered, for the next page of the same Company to be drawn in. */
/** `newer`: the page on screen was read again and a newer release answered, which has nothing for these files to draw. */
export type Reads={frameRead:Promise<Answer<FrameScreen>>,frame:Promise<Drawn<FrameScreen>|null>,around:Promise<Drawn<unknown>|null>|null,screen:Promise<Drawn<unknown>|null>,to:Promise<string|null>,newer:Promise<boolean>};

type Answer<Data>=ScreenRead<Data>|{kind:'newer'};
export const never=new Promise<never>(()=>{});
/** The build these files are of, said as Next's own requests say it: the gateway answers an open page from its own build
 * (lib/pages-route.mjs). A development server has none. */
export const build:Record<string,string>=process.env.NEXT_DEPLOYMENT_ID?{'x-deployment-id':process.env.NEXT_DEPLOYMENT_ID}:{};

/** An answer of another release than these files are of (the tab was open through an update, and its own release is gone) is not
 * drawn: the address is loaded anew, as Next does with its own pages. Never the page that just started, which would load for ever, nor
 * one only read again where it stands (`whole`), which takes a release at a quiet moment (#5796, app/page-open.tsx). */
async function asked<Data>(address:string,{pathname,href}:Place,{ahead,first,whole}:How):Promise<Answer<Data>> {
 const answer=await fetch(address,{headers:{[pageReadHeader]:pathname,...build,...whole?{}:{accept:linesType}},priority:ahead?'low':'auto',cache:'no-store'});
 const of=answer.headers.get(buildHeader);
 if(!first&&of&&process.env.NEXT_DEPLOYMENT_ID&&of!==process.env.NEXT_DEPLOYMENT_ID) return whole?{kind:'newer'}:{kind:'go',to:href};
 if(!answer.ok) throw new Error(`${address.split('?')[0]} was answered with status ${answer.status}`);
 return answer.body&&answer.headers.get('content-type')===linesType?inPieces<Data>(answer.body):await answer.json() as ScreenRead<Data>;
}

/** A read that comes in lines (lib/screen-answer.ts), as its first says it: each piece still coming is a promise in `data`, as the page
 * on the server has it, and one that failed fails alone. An answer cut short fails the pieces that did not come. */
async function inPieces<Data>(body:ReadableStream<Uint8Array<ArrayBuffer>>):Promise<ScreenRead<Data>> {
 const text=body.pipeThrough(new TextDecoderStream()).getReader(); let held='';
 const line=async():Promise<Record<string,unknown>|null>=>{
  while(!held.includes('\n')) { const {done,value}=await text.read(); if(done) return null; held+=value; }
  const end=held.indexOf('\n'), said=held.slice(0,end); held=held.slice(end+1);
  return JSON.parse(said) as Record<string,unknown>;
 };
 const cut=()=>new Error('A read ended before all of it had come');
 const head=await line(); if(!head) throw cut();
 const {coming,...read}=head as {coming:string[],data:object};
 const pieces=new Map(coming.map(name=>[name,Promise.withResolvers<unknown>()]));
 for(const {promise} of pieces.values()) promise.catch(()=>undefined);
 void (async()=>{
  try { for(let said;(said=await line());) { const piece=pieces.get(String(said.part)); if('value' in said) piece?.resolve(said.value); else piece?.reject(new Error(`The server could not read the ${String(said.part)}`)); } throw cut(); }
  catch(error) { for(const {reject} of pieces.values()) reject(error); }
 })();
 return {...read,data:{...read.data,...Object.fromEntries([...pieces].map(([name,{promise}])=>[name,promise]))}} as unknown as ScreenRead<Data>;
}

/** A place's reads, the frame's not asked again when it is held. */
export function readsOf(place:Place,{frameRead:held,...how}:{frameRead?:Reads['frameRead']}&How):Reads {
 const screenRead=asked<unknown>(place.ask,place,how), aroundRead=place.around===null?null:asked<unknown>(place.around,place,how);
 const frameRead=held??asked<FrameScreen>(place.frame,place,how);
 // The screen's own word first: its way back from sign-in is the exact one. Reads for two people (another signed in on this
 // browser between them) are one page's again once it is loaded.
 const all=Promise.all<Answer<unknown>>([screenRead,...aroundRead?[aroundRead]:[],frameRead]), newer=all.then(reads=>reads.some(({kind})=>kind==='newer'));
 const to=all.then(all=>{
  const sent=all.find(read=>read.kind==='go')??(all.some(({kind})=>kind==='newer')?{to:place.href}:undefined);
  return sent?sent.to:new Set(all.flatMap(read=>read.kind==='screen'?[read.person]:[])).size>1?place.href:null;
 });
 const drawn=async<Data>(read:Promise<Answer<Data>>)=>{ if(await to!==null) return never; const found=await read; return found.kind==='screen'?found:null; };
 const reads={frameRead,frame:drawn(frameRead),around:aroundRead&&drawn(aroundRead),screen:drawn(screenRead),to,newer};
 // One that nobody waits for (a page only prepared) fails to nobody; a page that is drawn from it says so there.
 for(const read of Object.values(reads)) read?.catch(()=>undefined);
 return reads;
}
