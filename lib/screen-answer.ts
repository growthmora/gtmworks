import { NextResponse } from 'next/server';
import { asOneRequest } from './one-request.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { buildHeader, partsHeader, partsType } from './page-read.mjs';
import { wholeRead, type ScreenInParts, type ScreenRead } from './screen-read';

const failed={error:'screenUnread'};

/** The read as its route answers it: all three kinds are 200, and a read that failed is 503, never "not found". A read in parts
 * is answered whole, unless the Device app `asks` for its parts: then its head goes out on a line of its own, and the rest, or that it
 * could not be read, on the next as it comes. */
export async function screenAnswer(read:()=>Promise<ScreenRead<unknown>|ScreenInParts<object,object>>,asks?:{headers:Headers}) {
 const headers={'Cache-Control':'no-store',...(process.env.NEXT_DEPLOYMENT_ID?{[buildHeader]:process.env.NEXT_DEPLOYMENT_ID}:{})};
 const unread=(error:unknown)=>{ logActionFailure('screenRead',error); return failed; };
 try {
  return await asOneRequest(async()=>{
   const found=await read();
   if(!('rest' in found)) return NextResponse.json(found,{headers});
   if(!asks?.headers.has(partsHeader)) return NextResponse.json(await wholeRead(found),{headers});
   const {rest,...head}=found, line=(part:object)=>`${JSON.stringify(part)}\n`;
   // The gateway holds an answer until its end unless the answer says not to.
   return new Response(new ReadableStream<string>({async start(out) {
    out.enqueue(line(head)); out.enqueue(line(await rest.then(rest=>({rest}),unread))); out.close();
   }}).pipeThrough(new TextEncoderStream()),{headers:{...headers,'Content-Type':partsType,'X-Accel-Buffering':'no'}});
  });
 } catch(error) { return NextResponse.json(unread(error),{status:503,headers}); }
}
