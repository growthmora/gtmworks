import type { ScreenRead } from '@/lib/screen-read';
import type { FrameScreen } from '@/app/c/[slug]/frame-read';
import { buildHeader, pageReadHeader, partsHeader, partsType } from '@/lib/page-read.mjs';
import type { Place } from './address';
import type { Draw, drawingOf } from './screens';

/** `ahead`: for a page only prepared; `first`: for the page the browser just opened. */
type How={ahead?:boolean,first?:boolean};
/** A screen's read to draw; `rest` is on its way for a screen whose page draws its head first. */
type Drawn<Data>=Extract<ScreenRead<Data>,{kind:'screen'}>&{rest?:Promise<unknown>};
type Read<Data>=Exclude<ScreenRead<Data>,{kind:'screen'}>|Drawn<Data>;
/** What a place is drawn from, all asked at once; `screen` is null where the person is told "not found", and `frame` too where a
 * screen stands alone. `to` is where they are sent instead, and then neither answers: what is on the page stays until they are there.
 * `draw` is what draws the screen, whose code may still be on its way. */
export type Reads={frame:Promise<Drawn<FrameScreen>|null>,screen:Promise<Drawn<unknown>|null>,to:Promise<string|null>,draw:Promise<Draw>};

/** What draws a screen, given as the app starts (device/main.tsx): what is asked, and when, is told apart from the components drawn. */
let drawing:typeof drawingOf;
export const drawWith=(of:typeof drawingOf)=>{ drawing=of; };

export const never=new Promise<never>(()=>{});
/** The build these files are of, said as Next's own requests say it: the gateway answers an open page from its own build
 * (lib/pages-route.mjs). A development server has none. */
export const build:Record<string,string>=process.env.NEXT_DEPLOYMENT_ID?{'x-deployment-id':process.env.NEXT_DEPLOYMENT_ID}:{};

/** An answer of another release than these files are of (the tab was open through an update, and its own release is gone) is not
 * drawn: the address is loaded anew, as Next does with its own pages. Never the page that just started, which would load for ever. */
async function asked<Data>(address:string,{pathname,href}:Place,{ahead,first}:How):Promise<Read<Data>> {
 const answer=await fetch(address,{headers:{[pageReadHeader]:pathname,[partsHeader]:'1',...build},priority:ahead?'low':'auto',cache:'no-store'});
 const of=answer.headers.get(buildHeader);
 if(!first&&of&&process.env.NEXT_DEPLOYMENT_ID&&of!==process.env.NEXT_DEPLOYMENT_ID) return {kind:'go',to:href};
 const unread=(status:number)=>new Error(`${address.split('?')[0]} was answered with status ${status}`);
 if(!answer.ok) throw unread(answer.status);
 if(answer.headers.get('content-type')!==partsType) return await answer.json() as ScreenRead<Data>;
 const lines=linesOf(answer.body!), head=JSON.parse(await lines()) as Drawn<Data>;
 const rest=lines().then(line=>{ const said=JSON.parse(line) as {rest?:unknown}; if(!said.rest) throw unread(503); return said.rest; });
 // One nobody draws fails to nobody.
 rest.catch(()=>undefined);
 return {...head,rest};
}

/** An answer's lines, one at each call, as they come. */
function linesOf(body:ReadableStream<BufferSource>) {
 const parts=body.pipeThrough(new TextDecoderStream()).getReader(); let text='';
 return async()=>{
  for(;;) {
   const end=text.indexOf('\n');
   if(end>=0) { const line=text.slice(0,end); text=text.slice(end+1); return line; }
   const {done,value}=await parts.read();
   if(done) throw new Error('An answer ended before its last line');
   text+=value;
  }
 };
}

/** A place's two reads; `frame` is the one already held for its Company. */
export function readsOf(place:Place,{frame,...how}:{frame?:Reads['frame']}&How):Reads {
 const screenRead=asked<unknown>(place.ask,place,how);
 const frameRead:Promise<Read<FrameScreen>>=frame?frame.then(held=>held??{kind:'missing'}):asked<FrameScreen>(place.frame,place,how);
 // The screen's own word first: its way back from sign-in is the exact one. Two reads for two people (another signed in on
 // this browser between them) are one page's again once it is loaded.
 // A screen that stands alone (a Guest's Plan board, a public board's) has no word of the frame's: its page has none around it either.
 const to=screenRead.then(async screen=>{
  if(screen.kind==='go') return screen.to;
  // A page that is not there is so whatever the frame says, as the server's is: a removed Member's too.
  if(screen.kind==='missing'||screen.alone) return null;
  const around=await frameRead;
  return around.kind==='go'?around.to:around.kind==='screen'&&screen.person!==around.person?place.href:null;
 });
 const drawn=async<Data>(read:Promise<Read<Data>>)=>{ if(await to!==null) return never; const found=await read; return found.kind==='screen'?found:null; };
 const framed=screenRead.then(screen=>screen.kind==='screen'&&screen.alone?null:drawn(frameRead));
 const reads={frame:framed,screen:drawn(screenRead),to,draw:drawing(place.screen)};
 // The frame's own failure is nobody's while the screen's word is awaited.
 frameRead.catch(()=>undefined);
 // One that nobody waits for (a page only prepared) fails to nobody; a page that is drawn from it says so there.
 for(const read of Object.values(reads)) read.catch(()=>undefined);
 return reads;
}
