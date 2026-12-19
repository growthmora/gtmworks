import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { longestPhoto, photoOf } from '@/lib/person-profile.mjs';
import { logActionFailure } from '@/lib/diagnostics.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's logo (#3704, Settings › Company), kept as a person's photo is (app/api/profile/photo/route.ts): GET reads it
// for any Member of the Company (the bucket's read policy holds that), PUT stores the bytes of an image the Administrator
// chose (PNG, JPEG or WebP, at most 2 MB, told by its first bytes alone) in the Company's own folder of the private
// `company-logos` bucket and names it on the Company (public.set_company_logo, which checks the Administrator), DELETE
// removes it. The file the logo replaced is removed from the bucket once no row names it.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const bucket='company-logos';
const types:Record<string,string>={png:'image/png',jpg:'image/jpeg',webp:'image/webp'};
const logoHref=(company:string,logo:string|null)=>logo?`/api/company-logo?company=${company}&v=${encodeURIComponent(logo.split('/').pop()??'')}`:null;
const toKeys:Record<string,string>={photoTooLarge:'companyLogoTooLarge',photoNotImage:'companyLogoNotImage'};

async function boundedBytes(request:NextRequest) {
 if(Number(request.headers.get('content-length')??0)>longestPhoto||!request.body) return request.body?null:new Uint8Array(0);
 const reader=request.body.getReader(); const parts:Uint8Array[]=[]; let size=0;
 for(;;) {
  const {done,value}=await reader.read();
  if(done) break;
  size+=value.byteLength;
  if(size>longestPhoto) { await reader.cancel(); return null; }
  parts.push(value);
 }
 return new Uint8Array(Buffer.concat(parts));
}
async function caller(request:NextRequest,method:'GET'|'PUT'|'DELETE') {
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 const company=request.nextUrl.searchParams.get('company');
 if(!user) return {refused:method==='GET'?new NextResponse(null,{status:401,headers:{'Cache-Control':'no-store'}}):reply({error:'companyProfileNotAllowed'},401)} as const;
 if(!isUuid(company)) return {refused:method==='GET'?new NextResponse(null,{status:404}):reply({error:'companyLogoFailed'},400)} as const;
 if(method!=='GET'&&crossSiteWrite(request.headers)) return {refused:reply({error:'companyProfileNotAllowed'},403)} as const;
 const allowed=await routePermission(db,'app/api/company-logo/route.ts',method,company,user.id);
 if(allowed!=='allowed') return {refused:method==='GET'?new NextResponse(null,{status:404,headers:{'Cache-Control':'no-store'}}):reply({error:'companyProfileNotAllowed'},allowed==='failed'?503:403)} as const;
 return {db,company:company as string} as const;
}
async function removeOld(db:Awaited<ReturnType<typeof supabase>>,before:unknown) {
 if(typeof before!=='string'||!before) return;
 const {error}=await db.storage.from(bucket).remove([before]);
 if(error) logActionFailure('companyLogo',error);
}

export async function GET(request:NextRequest) {
 try {
  const asked=await caller(request,'GET');
  if('refused' in asked) return asked.refused;
  const {db,company}=asked;
  const {data:row}=await db.from('companies').select('logo').eq('id',company).maybeSingle();
  const logo=typeof row?.logo==='string'?row.logo:null;
  if(!logo) return new NextResponse(null,{status:404,headers:{'Cache-Control':'no-store'}});
  const tag=`"${logo}"`;
  const kept={'Cache-Control':'private, no-cache',ETag:tag,'X-Content-Type-Options':'nosniff'};
  if(request.headers.get('if-none-match')===tag) return new NextResponse(null,{status:304,headers:kept});
  const {data:file,error}=await db.storage.from(bucket).download(logo);
  if(error||!file) return new NextResponse(null,{status:404,headers:{'Cache-Control':'no-store'}});
  return new NextResponse(file.stream(),{headers:{...kept,'Content-Type':types[logo.split('.').pop()??'']??'application/octet-stream',"Content-Security-Policy":"default-src 'none'"}});
 } catch { return new NextResponse(null,{status:404}); }
}

export async function PUT(request:NextRequest) {
 try {
  const asked=await caller(request,'PUT');
  if('refused' in asked) return asked.refused;
  const {db,company}=asked;
  const bytes=await boundedBytes(request);
  if(bytes===null) return reply({error:'companyLogoTooLarge'},413);
  const kind=photoOf(bytes);
  if(!kind.ok) return reply({error:toKeys[kind.error]},kind.error==='photoTooLarge'?413:400);
  const path=`${company}/${randomBytes(16).toString('hex')}.${kind.ext}`;
  const stored=await db.storage.from(bucket).upload(path,bytes,{contentType:kind.type,upsert:false});
  if(stored.error) { logActionFailure('companyLogo',stored.error); return reply({error:'companyLogoFailed'},500); }
  const {data:before,error}=await db.rpc('set_company_logo',{c:company,chosen_logo:path});
  if(error) {
   await db.storage.from(bucket).remove([path]);
   logActionFailure('companyLogo',error);
   return error.code==='42501'?reply({error:'companyProfileNotAllowed'},403):reply({error:'companyLogoFailed'},500);
  }
  await removeOld(db,before);
  return reply({logo:logoHref(company,path)});
 } catch { return reply({error:'companyLogoFailed'},400); }
}

export async function DELETE(request:NextRequest) {
 try {
  const asked=await caller(request,'DELETE');
  if('refused' in asked) return asked.refused;
  const {db,company}=asked;
  const {data:before,error}=await db.rpc('set_company_logo',{c:company,chosen_logo:null});
  if(error) { logActionFailure('companyLogo',error); return error.code==='42501'?reply({error:'companyProfileNotAllowed'},403):reply({error:'companyLogoFailed'},500); }
  await removeOld(db,before);
  return reply({logo:null});
 } catch { return reply({error:'companyLogoFailed'},400); }
}
