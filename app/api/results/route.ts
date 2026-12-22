import type { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { failed, gate, reply, written } from '../studio/gate';

// The Company's figures (lab): any Member reads them, a Contributor and up keeps a sheet or a day and takes the newest keep
// back, and a Manager sets the month's goals. The database decides each again (public.results_*).
const file='app/api/results/route.ts';
export async function GET(request:NextRequest) {
 const at=await gate(request.nextUrl.searchParams.get('company'),(db,company,person)=>routePermission(db,file,'GET',company,person));
 if(at.refused) return at.refused;
 const {data,error}=await at.db.rpc('results_read',{c:at.company,since:null});
 return error?failed(error):data?reply(data):reply({error:'notAllowed'},403);
}
export async function POST(request:NextRequest) {
 const body=await written(request,2_000_000); if(!body) return reply({error:'invalid'},400);
 const at=await gate(body.company,(db,company,person)=>routePermission(db,file,'POST',company,person)); if(at.refused) return at.refused;
 const currency=typeof body.currency==='string'?body.currency:'';
 const {data,error}=await (body.act==='keep'&&isUuid(body.keep)&&Array.isArray(body.rows)?at.db.rpc('results_save',{c:at.company,source:body.source==='typed'?'typed':'pasted',keep:body.keep,new_rows:body.rows,new_currency:currency})
  :body.act==='undo'&&isUuid(body.keep)?at.db.rpc('results_undo',{c:at.company,keep:body.keep})
  :body.act==='goals'?at.db.rpc('result_goals_save',{c:at.company,new_goals:body.goals??{},new_currency:currency})
  :Promise.resolve({data:null,error:{code:'22023',message:'invalid'}}));
 return error?failed(error):reply(data);
}
