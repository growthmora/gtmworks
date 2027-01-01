import { NextResponse } from 'next/server';
import { asOneRequest } from './one-request.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { buildHeader, linesType } from './page-read.mjs';
import { landedRead, wholeRead, type ScreenInParts, type ScreenInPieces, type ScreenRead } from './screen-read';

/** Whether a screen's read is asked for in lines, as for a page being opened: its parts then come as they land. */
export const inLines=(request:Request)=>request.headers.get('accept')===linesType;

/** The read as its route answers it: all three kinds are 200, and a read that failed is 503, never "not found". One in pieces is one
 * answer with every piece in it, or, asked for in lines, the screen on the first line, which names the pieces still to come, and each
 * of them on a line of its own as it lands, which no gateway holds back; one that failed has a line without a value. One in parts
 * has one piece, its `rest` (#5792). */
export async function screenAnswer(read:()=>Promise<ScreenRead<unknown>|ScreenInParts<object,object>|ScreenInPieces<object,object>>,request?:Request) {
 const headers={'Cache-Control':'no-store',...(process.env.NEXT_DEPLOYMENT_ID?{[buildHeader]:process.env.NEXT_DEPLOYMENT_ID}:{})};
 const reply=(body:object,status:number)=>NextResponse.json(body,{status,headers});
 try {
  return await asOneRequest(async()=>{
   const found=await read();
   if(!('rest' in found||'parts' in found)) return reply(found,200);
   if(!request||!inLines(request)) return reply(await ('rest' in found?wholeRead(found):landedRead(found)),200);
   const {person,data}=found, parts='rest' in found?{rest:found.rest}:found.parts;
   return new Response(lines({kind:'screen',person,data,parts}),{headers:{...headers,'Content-Type':linesType,'X-Accel-Buffering':'no'}});
  });
 }
 catch(error) { logActionFailure('screenRead',error); return reply({error:'screenUnread'},503); }
}

/** A read in pieces, line by line. */
function lines({parts,...read}:Extract<ScreenInPieces<object,object>,{kind:'screen'}>) {
 const named=Object.entries(parts) as [string,Promise<unknown>|null][], text=new TextEncoder();
 return new ReadableStream<Uint8Array>({async start(out) {
  const line=(value:object)=>out.enqueue(text.encode(`${JSON.stringify(value)}\n`));
  // A reader who has gone takes no more: the write throws, and there is nobody to tell.
  try {
   line({...read,data:{...read.data,...Object.fromEntries(named.map(([name])=>[name,null]))},coming:named.flatMap(([name,part])=>part?[name]:[])});
   await Promise.all(named.map(async([name,part])=>{
    if(!part) return;
    let said:object; try { said={part:name,value:await part}; } catch(error) { logActionFailure('screenRead',error); said={part:name}; }
    line(said);
   }));
   out.close();
  } catch { /* Nobody reads it any more. */ }
 }});
}
