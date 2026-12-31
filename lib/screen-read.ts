import { notFound, redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { asOneRequest } from './one-request.mjs';
import { logActionFailure } from './diagnostics.mjs';

// What a whole screen needs, read by one function for both its doors (#5781, ADR 0115): the page the server draws, and
// `GET /api/screens/<screen>`. How a screen gets its read: docs/agents/screen-reads.md.
export type ScreenRead<Data>=
 |{kind:'screen',person:string,data:Data} // only what JSON carries, or the promise of it: no element, no function
 |{kind:'go',to:string}                   // where the page redirects
 |{kind:'missing'};                       // where the page answers "not found"

/** The read as a page takes it: what to draw, or Next's own redirect or "not found". */
export function drawnFrom<Data>(read:ScreenRead<Data>) {
 if(read.kind==='go') redirect(read.to);
 if(read.kind==='missing') notFound();
 return read;
}

/** A value of the address as its page takes it: Next gives a page a list for a name written twice, which is no value. */
export const givenOnce=(asked:URLSearchParams,name:string)=>{ const values=asked.getAll(name); return values.length===1?values[0]:undefined; };

/** The values after a page's address, as Next gives them to it: a list for a name written twice. */
export type PageParams=Record<string,string|string[]|undefined>;
/** The same values as a route is asked with them, so a read that takes many takes one thing through both its doors. */
export const pageParams=(asked:URLSearchParams):PageParams=>Object.fromEntries([...new Set(asked.keys())].map(name=>{ const values=asked.getAll(name); return [name,values.length===1?values[0]:values]; }));

/** The read as its route answers it: all three kinds are 200, and a read that failed is 503, never "not found". A part
 * of `data` still on its way, which the page draws as it lands, is waited for here (#5784). */
export async function screenAnswer(read:()=>Promise<ScreenRead<object>>) {
 const reply=(body:object,status:number)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
 const landed=async(answer:ScreenRead<object>)=>answer.kind==='screen'?{...answer,data:Object.fromEntries(await Promise.all(Object.entries(answer.data).map(async([name,value])=>[name,await value])))}:answer;
 try { return reply(await asOneRequest(async()=>landed(await read())),200); }
 catch(error) { logActionFailure('screenRead',error); return reply({error:'screenUnread'},503); }
}
