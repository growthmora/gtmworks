import { notFound, redirect } from 'next/navigation';

// What a whole screen needs, read by one function for both its doors (#5781, ADR 0115): the page the server draws, and
// `GET /api/screens/<screen>`. How a screen gets its read: docs/agents/screen-reads.md.
// The route's own half is lib/screen-answer.ts, which no page loads.
export type ScreenEnds=
 |{kind:'go',to:string}                   // where the page redirects
 |{kind:'missing'};                       // where the page answers "not found"
export type ScreenRead<Data>=
 |{kind:'screen',person:string,data:Data,alone?:true} // only what JSON carries: no element, no function; `alone`: no frame of the Company's stands around it
 |ScreenEnds;
/** The read of a screen whose page draws its head first and the rest as it arrives (#172, #3385): `data` is known with the
 * reader, `rest` follows. Its route answers both as one (`wholeRead`), or each on a line of its own to the Device app (lib/screen-answer.ts). */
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

/** The read of a screen whose page draws more than one part as it arrives, each on its own (#5784): `parts` holds a promise for
 * each, so none waits for another; null stands for a part there is none of. Its route answers them as one (`landedRead`),
 * or in lines, each as it lands (lib/screen-answer.ts). */
export type ScreenInPieces<First,Parts>={kind:'screen',person:string,data:First,parts:Parts}|ScreenEnds;
/** A read in pieces as one, once every piece is here. */
export async function landedRead<First,Parts extends object>(read:ScreenInPieces<First,Parts>):Promise<ScreenRead<First&{[Name in keyof Parts]:Awaited<Parts[Name]>}>> {
 if(read.kind!=='screen') return read;
 const landed=await Promise.all(Object.entries(read.parts).map(async([name,part])=>[name,await part]));
 return {kind:'screen',person:read.person,data:{...read.data,...Object.fromEntries(landed)}};
}

/** A value of the address as its page takes it: Next gives a page a list for a name written twice, which is no value. */
export const givenOnce=(asked:URLSearchParams,name:string)=>{ const values=asked.getAll(name); return values.length===1?values[0]:undefined; };

/** The values after a page's address, as Next gives them to it: a list for a name written twice. */
export type PageParams=Record<string,string|string[]|undefined>;
/** The same values as a route is asked with them, so a read that takes many takes one thing through both its doors. */
export const pageParams=(asked:URLSearchParams):PageParams=>Object.fromEntries([...new Set(asked.keys())].map(name=>{ const values=asked.getAll(name); return [name,values.length===1?values[0]:values]; }));
