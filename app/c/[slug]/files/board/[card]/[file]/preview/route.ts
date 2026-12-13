import { NextResponse, type NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routePermission } from '@/lib/route-permissions.mjs';
import { previewCardFile } from '@/lib/company-card-files.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';

// One file of a Card read for the Library's read-only preview (#2984, wish #3097): its kind, its whole size, whether more
// follows and, for text and a table, its first part; a workbook's first sheet. The same people as the file itself read
// it (the file route beside this one), through the same reader (lib/company-card-files.mjs), so the answer carries the
// file's name and what the dialog draws only, never a path or an Engine address.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest,{params}:{params:Promise<{slug:string,card:string,file:string}>}) {
 try {
  const {slug,card,file}=await params;
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'cardFileMissing'},404);
  const company=await db.from('companies').select('id').eq('slug',slug).maybeSingle();
  if(company.error) return reply({error:'cardFileNotNow'},503);
  if(!company.data) return reply({error:'cardFileMissing'},404);
  const allowed=await routePermission(db,'app/c/[slug]/files/board/[card]/[file]/preview/route.ts','GET',company.data.id,user.id);
  if(allowed==='failed') return reply({error:'cardFileNotNow'},503);
  if(allowed!=='allowed') return reply({error:'cardFileMissing'},404);
  const named=request.nextUrl.searchParams.get('board');
  const board=named===null||named===''?'default':boardSlugOf(named);
  if(!board) return reply({error:'cardFileMissing'},404);
  const read=await previewCardFile(db,{company:company.data.id,card,me:user.id,file,board});
  if(read.state==='found') return reply(read.preview);
  if(read.state==='tooLarge') return reply({error:'cardFileTooLarge'},413);
  return read.state==='missing'?reply({error:'cardFileMissing'},404):reply({error:'cardFileNotNow'},503);
 } catch { return reply({error:'cardFileNotNow'},500); }
}
