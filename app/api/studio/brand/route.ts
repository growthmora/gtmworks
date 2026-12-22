import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { cleanKit } from '@/lib/studio/brand.mjs';
import { writeBrandSkill } from '@/lib/studio/brand-skill.mjs';
import { failed, gate, reply, written } from '../gate';

// The Brand of a Company (lab): any Member reads it and its earlier versions; an Administrator or a Manager saves a new
// version over the one they read. A save is then written for the Agents as their shared Skill; `agents` says whether the
// Engine holds it, so the page can say when they do not have it yet. The kit is kept either way.
const file='app/api/studio/brand/route.ts';
export async function GET(request:NextRequest) {
 const query=request.nextUrl.searchParams, at=await gate(query.get('company'),(db,company,person)=>routePermission(db,file,'GET',company,person));
 if(at.refused) return at.refused;
 const {data,error}=query.has('history')?await at.db.rpc('brand_history',{c:at.company}):await at.db.rpc('brand_read',{c:at.company});
 if(error) return failed(error);
 return data?reply(query.has('history')?{versions:data}:data):reply({error:'notAllowed'},403);
}
export async function POST(request:NextRequest) {
 const body=await written(request);
 if(!body) return reply({error:'invalid'},400);
 const at=await gate(body.company,(db,company,person)=>routePermission(db,file,'POST',company,person));
 if(at.refused) return at.refused;
 if(!Number.isInteger(body.expected)) return reply({error:'invalid'},400);
 const kit=cleanKit(body.kit);
 const {data,error}=await at.db.rpc('brand_save',{c:at.company,new_kit:kit,expected:body.expected});
 if(error) return failed(error);
 return reply({...data as object,agents:await writeBrandSkill(at.db,at.company,kit)});
}
