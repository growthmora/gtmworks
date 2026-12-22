import type { NextRequest } from 'next/server';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { keepMedia, largestMedia } from '@/lib/studio/media.mjs';
import { gate, reply } from '../gate';

// A picture or a video for a post (lab), sent as the request's body by a Contributor or up; the answer is its new name.
const file='app/api/studio/media/route.ts';
export async function POST(request:NextRequest) {
 if(crossSiteWrite(request.headers)) return reply({error:'notAllowed'},403);
 const at=await gate(request.nextUrl.searchParams.get('company'),(db,company,person)=>routePermission(db,file,'POST',company,person));
 if(at.refused) return at.refused;
 if(Number(request.headers.get('content-length'))>largestMedia) return reply({error:'tooLarge'},413);
 const kept=await keepMedia(at.company,request.body);
 return 'name' in kept?reply({name:kept.name}):reply({error:kept.refused},kept.refused==='tooLarge'?413:kept.refused==='notMedia'?415:503);
}
