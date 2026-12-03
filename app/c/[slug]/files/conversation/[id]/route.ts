import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { conversationFiles } from '@/lib/conversation-messages';
import { isUuid } from '@/lib/uuid.mjs';

// The files of one Conversation, for its Files tab (#1331): every file attached to one of its messages, the person's and
// the Agent's, newest first, read from its Engine session each time (lib/conversation-messages.ts conversationFiles) and
// kept nowhere. Each opens by the route beside it ([file]), with the same check. Only the Conversation's own person reads
// the list; another Member, someone outside the Company and a Conversation that is not there all find the missing page,
// alike. An Engine that cannot be read now answers 503, never a Conversation with no files.
const notFound=()=>new Response('Not found',{status:404});
const notNow=()=>new Response('Could not be read now',{status:503,headers:{'Retry-After':'30','Cache-Control':'no-store'}});

export async function GET(_request:Request,{params}:{params:Promise<{slug:string,id:string}>}) {
 const {slug,id}=await params;
 if(!isUuid(id)) return notFound();
 const db=await supabase(); const {data:{user}}=await db.auth.getUser();
 if(!user) return notFound();
 const company=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
 if(company.error) return notNow();
 if(!company.data) return notFound();
 const allowed=await routePermission(db,'app/c/[slug]/files/conversation/[id]/route.ts','GET',company.data.id,user.id);
 if(allowed==='failed') return notNow();
 if(allowed!=='allowed') return notFound();
 const read=await conversationFiles(db,{company:company.data.id,person:user.id,conversation:id});
 if(read.state==='found') return NextResponse.json({files:read.files},{headers:{'Cache-Control':'no-store'}});
 return read.state==='missing'?notFound():notNow();
}
