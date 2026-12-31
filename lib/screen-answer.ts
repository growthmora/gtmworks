import { NextResponse } from 'next/server';
import { asOneRequest } from './one-request.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { buildHeader } from './page-read.mjs';
import type { ScreenRead } from './screen-read';

/** The read as its route answers it: all three kinds are 200, and a read that failed is 503, never "not found". */
export async function screenAnswer(read:()=>Promise<ScreenRead<unknown>>) {
 const reply=(body:object,status:number)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store',...(process.env.NEXT_DEPLOYMENT_ID?{[buildHeader]:process.env.NEXT_DEPLOYMENT_ID}:{})}});
 try { return reply(await asOneRequest(read),200); }
 catch(error) { logActionFailure('screenRead',error); return reply({error:'screenUnread'},503); }
}
