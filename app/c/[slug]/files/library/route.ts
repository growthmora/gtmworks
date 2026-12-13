import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { getI18n } from '@/lib/i18n-server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { readLibrary } from '@/lib/library';

// The Library's list (#2786): every file an Agent made in the reader's own Conversations and in the Company's Tasks they
// may see, newest first, read from the Engine each time (lib/library.ts) and kept nowhere. Any Member reads it, a Viewer
// too, as each file's own route lets them. Someone outside the Company finds the missing page; a Company whose Engine and
// Conversations cannot be read now answers 503, never a Library with no files.
const notFound=()=>new Response('Not found',{status:404});
const notNow=()=>new Response('Could not be read now',{status:503,headers:{'Retry-After':'30','Cache-Control':'no-store'}});

export async function GET(_request:Request,{params}:{params:Promise<{slug:string}>}) {
 const {slug}=await params;
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return notFound();
 const company=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
 if(company.error) return notNow();
 if(!company.data) return notFound();
 const allowed=await routePermission(db,'app/c/[slug]/files/library/route.ts','GET',company.data.id,user.id);
 if(allowed==='failed') return notNow();
 if(allowed!=='allowed') return notFound();
 const {t,language}=await getI18n();
 const read=await readLibrary(db,{company:company.data.id,person:user.id},t,language);
 if(read.state!=='found') return notNow();
 return NextResponse.json({files:read.files,agents:read.agents,partial:read.partial},{headers:{'Cache-Control':'no-store'}});
}
