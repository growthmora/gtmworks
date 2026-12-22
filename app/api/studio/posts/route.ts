import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { handBack } from '@/lib/studio/hand-back.mjs';
import { cleanContent } from '@/lib/studio/posts.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { failed, gate, reply, written } from '../gate';

// The Studio's posts (lab): any Member reads them; a Contributor and up makes and changes them. Approving, publishing and
// what a change does to an approval are the database's own to decide (public.post_act, public.post_save).
const file='app/api/studio/posts/route.ts';
const stamp=(value:string|null)=>value&&value.length<80?value:null;
export async function GET(request:NextRequest) {
 const query=request.nextUrl.searchParams;
 const at=await gate(query.get('company'),(db,company,person)=>routePermission(db,file,'GET',company,person));
 if(at.refused) return at.refused;
 const {data,error}=await at.db.rpc('posts_read',{c:at.company,since:stamp(query.get('since'))});
 if(error) return failed(error);
 return data?reply(data):reply({error:'notAllowed'},403);
}
const acts=['send','approve','changes','back','publish','unpublish','note','archive','restore'];
const instant=(value:unknown)=>value===null||value===undefined?null:typeof value==='string'&&!Number.isNaN(Date.parse(value))?new Date(value).toISOString():undefined;
export async function POST(request:NextRequest) {
 const body=await written(request);
 if(!body||!isUuid(body.post)) return reply({error:'invalid'},400);
 const at=await gate(body.company,(db,company,person)=>routePermission(db,file,'POST',company,person));
 if(at.refused) return at.refused;
 const expected=Number.isInteger(body.expected)?body.expected as number:null;
 if(body.act==='save') {
  const day=instant(body.at);
  if(day===undefined) return reply({error:'invalid'},400);
  const {data,error}=await at.db.rpc('post_save',{c:at.company,post:body.post,new_content:cleanContent(body.content),new_at:day,expected:expected??0});
  return error?failed(error):reply({post:data});
 }
 if(body.act==='numbers') {
  const {data,error}=await at.db.rpc('post_count',{c:at.company,post:body.post,new_numbers:body.numbers??{}});
  return error?failed(error):reply({post:data});
 }
 if(typeof body.act!=='string'||!acts.includes(body.act)) return reply({error:'invalid'},400);
 const {data,error}=await at.db.rpc('post_act',{c:at.company,post:body.post,act:body.act,note:typeof body.note==='string'?body.note:null,url:typeof body.url==='string'?body.url:null,expected});
 if(error) return failed(error);
 return reply(body.act==='changes'?{post:data,task:await handBack(at.db,{company:at.company,person:at.user,post:data,note:String(body.note??'')})}:{post:data});
}
