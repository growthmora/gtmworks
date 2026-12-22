import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { failed, gate, reply } from '../../gate';

// What happened to one post, newest first, for any Member (lab, public.post_history).
const file='app/api/studio/posts/history/route.ts';
export async function GET(request:NextRequest) {
 const query=request.nextUrl.searchParams, post=query.get('post');
 if(!isUuid(post)) return reply({error:'invalid'},400);
 const at=await gate(query.get('company'),(db,company,person)=>routePermission(db,file,'GET',company,person));
 if(at.refused) return at.refused;
 const {data,error}=await at.db.rpc('post_history',{c:at.company,post});
 return error?failed(error):reply({events:data??[]});
}
