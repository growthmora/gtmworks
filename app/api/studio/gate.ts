import { NextResponse, type NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// What every route of the Studio asks before it answers (lab): who is signed in, that a write came from gtmworks's own
// page, and that the person's Role reaches the route in that Company, which each route asks of its own entry
// (lib/route-permissions.mjs routePermission). The database's own
// functions decide again; this only answers sooner and in the same words.
export const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
type Db=Awaited<ReturnType<typeof supabase>>;
export type Gate={refused:NextResponse}|{refused?:undefined,db:Db,user:string,company:string};
export async function gate(company:unknown,permitted:(db:Db,company:string,person:string)=>Promise<string>):Promise<Gate> {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return {refused:reply({error:'signedOut'},401)};
 if(!isUuid(company)) return {refused:reply({error:'invalid'},400)};
 const permission=await permitted(db,company as string,user.id);
 if(permission==='failed') return {refused:reply({error:'unavailable'},503)};
 if(permission==='refused') return {refused:reply({error:'notAllowed'},403)};
 return {db,user:user.id,company:company as string};
}
/** A write's body, from gtmworks's own page and no longer than `most`; null for any other. */
export async function written(request:NextRequest,most=200_000):Promise<Record<string,unknown>|null> {
 if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return null;
 const raw=await request.text(); if(raw.length>most) return null;
 try { const body=JSON.parse(raw); return body&&typeof body==='object'&&!Array.isArray(body)?body:null; } catch { return null; }
}
/** A refusal of the database's, as the page reads it. */
export const failed=(error:{code?:string,message?:string})=>error.code==='42501'?reply({error:'notAllowed'},403)
 :error.code==='40001'?reply({error:'changed'},409):error.code==='22023'?reply({error:/^[a-zA-Z]{1,60}$/.test(error.message??'')?error.message:'invalid'},400):reply({error:'unavailable'},503);
