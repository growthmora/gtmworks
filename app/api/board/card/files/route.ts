import { NextRequest } from 'next/server';
import { isTaskId } from '@/lib/task-id.mjs';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { bodyLengthRefused } from '@/lib/attachments.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { addCardFile, cardFileLimit, removeCardFile } from '@/lib/company-card-files.mjs';
import { notAllowed, reply, writing } from '../../guard';
import { isUuid } from '@/lib/uuid.mjs';
import { boardSlugOf } from '@/lib/board-slug.mjs';

// A person adds a file to a Card (spec #831, #843): one file of a form, `company`, `card` and `file`, made a Kanban
// attachment on the Company's Engine under the person's name (lib/company-card-files.mjs). An Owner, a Manager or a
// Contributor; a Viewer is refused here before anything reaches the Engine, and a person who is no Member finds no such
// Card. A file past the Engine's own cap is refused before its bytes are read: the form may be at most the cap and the
// room its other fields take, and a form that declares no length is refused too. No answer names the Engine, its address,
// its key, a profile or where the Engine keeps the file.
const file='app/api/board/card/files/route.ts';
const formRoom=64*1024;
const failures:Record<string,[string,number]>={invalid:['cardFileInvalid',400],tooLarge:['cardFileTooLarge',413],missing:['cardNotFound',404],archived:['cardArchived',409],
 noEngine:['cardNoEngine',503],unreachable:['cardUnreachable',503],failed:['cardUnreachable',503]};

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'cardNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('multipart/form-data')||crossSiteWrite(request.headers)) return reply({error:'cardNotAllowed'},403);
  if(bodyLengthRefused(request.headers.get('content-length'),cardFileLimit+formRoom)) return reply({error:'cardFileTooLarge'},413);
  const company=request.nextUrl.searchParams.get('company'); const card=request.nextUrl.searchParams.get('card');
  const named=request.nextUrl.searchParams.get('board');
  const board=named===null||named===''?'default':boardSlugOf(named);
  if(!isUuid(company)||!isTaskId(card)||!board) return reply({error:'cardInvalid'},400);
  const refused=await notAllowed({db,person:user.id,company,board},await routePermission(db,file,'POST',company,user.id),'card'); if(refused) return refused;
  const chosen=(await request.formData()).get('file');
  if(!(chosen instanceof File)) return reply({error:'cardFileInvalid'},400);
  if(chosen.size>cardFileLimit) return reply({error:'cardFileTooLarge'},413);
  const added=await addCardFile(db,{company,card,person:user.id,file:{name:chosen.name,type:chosen.type,body:new Uint8Array(await chosen.arrayBuffer())},board});
  if(added.state==='attached') return reply({added:true});
  const [error,status]=failures[added.state]; return reply({error},status);
 } catch { return reply({error:'cardFailed'},500); }
}

// A person removes one of a Task's files (spec #2118, #2158): one of its own attachments, by its key `a<id>`, removed on
// the Company's Engine. An Owner, a Manager or a Contributor; a Viewer is refused here, before anything reaches the
// Engine. No answer names the Engine, its address, its key or where it keeps the file.
export async function DELETE(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'DELETE',company,person)); if('answer' in who) return who.answer;
  const removed=await removeCardFile(who.db,{company:who.company,card:who.sent.card,person:who.person,file:who.sent.file,board:who.board});
  if(removed.state==='removed') return reply({removed:true});
  const [error,status]=failures[removed.state]; return reply({error},status);
 } catch { return reply({error:'cardFailed'},500); }
}
