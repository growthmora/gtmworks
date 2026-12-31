import { notFound, redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { asOneRequest } from './one-request.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { companyReader, removedHref } from './company-reader';

// What a whole screen needs, read by one function for both its doors (#5781, ADR 0115): the page the server draws, and
// `GET /api/screens/<screen>`. How a screen gets its read: docs/agents/screen-reads.md.
export type ScreenRead<Data>=
 |{kind:'screen',person:string,data:Data} // only what JSON carries: no element, no function
 |{kind:'go',to:string}                   // where the page redirects
 |{kind:'missing'};                       // where the page answers "not found"

/** Who reads a screen of a Company, or how its read ends for one who may not: signed out they go to sign in, with the way
 * `back` to the address they asked for; removed from the Company, where they are told so; and any other finds nothing. */
export async function screenReader(slug:string,back:string) {
 const reader=await companyReader(slug);
 if(!reader) return {kind:'go',to:`/sign-in?next=${encodeURIComponent(back)}`} as const;
 if(reader.removed) return {kind:'go',to:removedHref(reader.removed)} as const;
 const {user,person,company,role}=reader;
 return company?{kind:'reader',user,person,company,role} as const:{kind:'missing'} as const;
}

/** The read as a page takes it: what to draw, or Next's own redirect or "not found". */
export function drawnFrom<Data>(read:ScreenRead<Data>) {
 if(read.kind==='go') redirect(read.to);
 if(read.kind==='missing') notFound();
 return read;
}

/** A value of the address as its page takes it: Next gives a page a list for a name written twice, which is no value. */
export const givenOnce=(asked:URLSearchParams,name:string)=>{ const values=asked.getAll(name); return values.length===1?values[0]:undefined; };

/** The read as its route answers it: all three kinds are 200, and a read that failed is 503, never "not found". */
export async function screenAnswer(read:()=>Promise<ScreenRead<unknown>>) {
 const reply=(body:object,status:number)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
 try { return reply(await asOneRequest(read),200); }
 catch(error) { logActionFailure('screenRead',error); return reply({error:'screenUnread'},503); }
}
