import { notFound, redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { asOneRequest } from './one-request.mjs';
import { logActionFailure } from './diagnostics.mjs';

// What a whole screen needs, read by one function for both its doors (#5781, ADR 0115): the page the server draws, and
// `GET /api/screens/<screen>`. How a screen gets its read: docs/agents/screen-reads.md.
export type ScreenEnds=
 |{kind:'go',to:string}                   // where the page redirects
 |{kind:'missing'};                       // where the page answers "not found"
export type ScreenRead<Data>=
 |{kind:'screen',person:string,data:Data} // only what JSON carries: no element, no function
 |ScreenEnds;
/** The read of a screen whose page draws its head first and the rest as it arrives (#172, #3385): `data` is known with the
 * reader, `rest` follows. Its route answers both as one (`wholeRead`). */
export type ScreenInParts<First,Rest>={kind:'screen',person:string,data:First,rest:Promise<Rest>}|ScreenEnds;

/** The read as a page takes it: what to draw, or Next's own redirect or "not found". */
export function drawnFrom<Drawn extends {kind:'screen'}>(read:Drawn|ScreenEnds):Drawn {
 if(read.kind==='go') redirect(read.to);
 if(read.kind==='missing') notFound();
 return read;
}

/** A read in parts as one, once all of it is here. */
export async function wholeRead<First,Rest>(read:ScreenInParts<First,Rest>):Promise<ScreenRead<First&Rest>> {
 return read.kind==='screen'?{kind:'screen',person:read.person,data:{...read.data,...await read.rest}}:read;
}

/** A value of the address as its page takes it: Next gives a page a list for a name written twice, which is no value. */
export const givenOnce=(asked:URLSearchParams,name:string)=>{ const values=asked.getAll(name); return values.length===1?values[0]:undefined; };

/** The read as its route answers it: all three kinds are 200, and a read that failed is 503, never "not found". */
export async function screenAnswer(read:()=>Promise<ScreenRead<unknown>>) {
 const reply=(body:object,status:number)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
 try { return reply(await asOneRequest(read),200); }
 catch(error) { logActionFailure('screenRead',error); return reply({error:'screenUnread'},503); }
}
