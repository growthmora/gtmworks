import type { ScreenRead } from '@/lib/screen-read';
import type { FrameScreen } from '@/app/c/[slug]/frame-read';
import { buildHeader, pageReadHeader } from '@/lib/page-read.mjs';
import type { Place } from './address';

/** `ahead`: for a page only prepared; `first`: for the page the browser just opened. */
type How={ahead?:boolean,first?:boolean};
type Drawn<Data>=Extract<ScreenRead<Data>,{kind:'screen'}>;
/** What a place is drawn from, both asked at once; null where the person is told "not found". `to` is where they are sent
 * instead, and then the other two never answer: what is on the page stays until the browser has gone. */
export type Reads={frame:Promise<Drawn<FrameScreen>|null>,screen:Promise<Drawn<unknown>|null>,to:Promise<string|null>};

export const never=new Promise<never>(()=>{});
/** The build these files are of, said as Next's own requests say it: the gateway answers an open page from its own build
 * (lib/pages-route.mjs). A development server has none. */
export const build:Record<string,string>=process.env.NEXT_DEPLOYMENT_ID?{'x-deployment-id':process.env.NEXT_DEPLOYMENT_ID}:{};

/** An answer of another release than these files are of (the tab was open through an update, and its own release is gone) is not
 * drawn: the address is loaded anew, as Next does with its own pages. Never the page that just started, which would load for ever. */
async function asked<Data>(address:string,{pathname,href}:Place,{ahead,first}:How):Promise<ScreenRead<Data>> {
 const answer=await fetch(address,{headers:{[pageReadHeader]:pathname,...build},priority:ahead?'low':'auto',cache:'no-store'});
 const of=answer.headers.get(buildHeader);
 if(!first&&of&&process.env.NEXT_DEPLOYMENT_ID&&of!==process.env.NEXT_DEPLOYMENT_ID) return {kind:'go',to:href};
 if(!answer.ok) throw new Error(`${address.split('?')[0]} was answered with status ${answer.status}`);
 return await answer.json() as ScreenRead<Data>;
}

/** A place's two reads; `frame` is the one already held for its Company. */
export function readsOf(place:Place,{frame,...how}:{frame?:Reads['frame']}&How):Reads {
 const screenRead=asked<unknown>(place.ask,place,how);
 const frameRead:Promise<ScreenRead<FrameScreen>>=frame?frame.then(held=>held??{kind:'missing'}):asked<FrameScreen>(place.frame,place,how);
 // The screen's own word first: its way back from sign-in is the exact one. Two reads for two people (another signed in on
 // this browser between them) are one page's again once it is loaded.
 const to=Promise.all([screenRead,frameRead]).then(([screen,around])=>screen.kind==='go'?screen.to:around.kind==='go'?around.to
  :screen.kind==='screen'&&around.kind==='screen'&&screen.person!==around.person?place.href:null);
 const drawn=async<Data>(read:Promise<ScreenRead<Data>>)=>{ if(await to!==null) return never; const found=await read; return found.kind==='screen'?found:null; };
 const reads={frame:drawn(frameRead),screen:drawn(screenRead),to};
 // One that nobody waits for (a page only prepared) fails to nobody; a page that is drawn from it says so there.
 for(const read of Object.values(reads)) read.catch(()=>undefined);
 return reads;
}
