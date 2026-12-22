import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readMedia } from '@/lib/studio/media.mjs';
import { gate, reply } from '../../../gate';

// A post's picture or video, for the Members of its Company alone (lab). A name is never used again, so it is kept for good
// by the person's own browser and by nothing between.
const file='app/api/studio/media/[company]/[name]/route.ts';
export async function GET(request:NextRequest,{params}:{params:Promise<{company:string,name:string}>}) {
 const {company,name}=await params;
 const at=await gate(company,(db,asked,person)=>routePermission(db,file,'GET',asked,person));
 if(at.refused) return at.refused;
 const found=await readMedia(at.company,name,request.headers.get('range'));
 if(!found) return reply({error:'notFound'},404);
 const headers=new Headers({'Content-Type':found.type,'Cache-Control':'private, max-age=31536000, immutable','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"});
 for(const one of ['content-length','content-range','accept-ranges']) { const value=found.answer.headers.get(one); if(value) headers.set(one,value); }
 return new Response(found.answer.body,{status:found.answer.status,headers});
}
