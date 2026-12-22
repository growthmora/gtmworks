import { randomUUID } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { routePermission } from '@/lib/route-permissions.mjs';
import { companyNotFound, companyOf, failure, text, type PersonDb } from '@/lib/outside-assistant-gate';
import { cleanContent } from '@/lib/studio/posts.mjs';
import { deskError, studioDesk } from '@/lib/studio/desk.mjs';

// The Studio's tools of an Outside assistant (lab): the person's own Claude or ChatGPT reads their Company's Brand and
// calendar and writes posts in it, as that person, through the functions the Studio's own page calls and under the Role
// those routes ask (lib/route-permissions.mjs). It works the same desk as the Company's Agents (lib/studio/desk.mjs), so it is
// told the same Brand check. Approving and publishing stay on the page, where the person sees the post itself.
const file='app/api/studio/posts/route.ts';
const company=z.string().min(1).describe('The Company slug from list_companies.');
const post=z.string().uuid().describe('The post id from list_posts.');
const day=z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).describe('YYYY-MM-DD in the Company\'s time zone; empty takes the post off the calendar.');
const reasons:Record<string,string>={
 missing:'That post was not found in this Company, or this person may not change it.',
 changed:'The post changed since it was read. Read it again, fold the change into it and save again.',
 postMoved:'The post is not in a state for that.',
 postEmpty:'The post has no words yet.',
 unavailable:'The Studio could not be read. Try again.',
};
export function registerStudioTools(server:McpServer,{db,person}:{db:PersonDb;person:string}) {
 const act=async(slug:string,method:'GET'|'POST',work:(desk:ReturnType<typeof studioDesk>)=>Promise<Record<string,unknown>>)=>{
  const place=await companyOf(db,slug);
  if(!place) return failure(companyNotFound);
  if(await routePermission(db,file,method,place.id,person)!=='allowed') return failure('This person\'s Role in that Company may not do that in the Studio.');
  const c=place.id, one=async(name:string,values:object)=>{ const {data,error}=await db.rpc(name,{c,...values}); return error?{error:deskError(error)}:{post:data}; };
  const answer=await work(studioDesk({
   posts:async()=>{ const {data,error}=await db.rpc('posts_read',{c,since:null}); return error||!data?null:(data.posts??[]).filter((row:{archived:string|null})=>!row.archived).map((row:{content:unknown})=>({...row,content:cleanContent(row.content)})); },
   kit:async()=>(await db.rpc('brand_read',{c})).data?.kit,
   save:(id,content,at,expected)=>one('post_save',{post:id,new_content:content,new_at:at,expected}),
   act:(id,what,note)=>one('post_act',{post:id,act:what,note,url:null,expected:null}),
   count:(id,numbers)=>one('post_count',{post:id,new_numbers:numbers}),
   notes:async id=>((await db.rpc('post_history',{c,post:id})).data??[]).flatMap((row:{kind:string;note:string|null;at:string})=>row.note?[{kind:row.kind,note:row.note,at:row.at}]:[]).slice(0,20),
  }));
  if(!answer.error) return text(answer);
  if(Array.isArray(answer.findings)&&answer.error==='findings') return failure(`The post still breaks a rule. Fix these with save_post, then send it again:\n${answer.findings.join('\n')}`);
  return failure(typeof answer.why==='string'?answer.why:reasons[String(answer.error)]??'The Studio could not use that request.');
 };
 server.registerTool('read_brand',{description:'Read how a Company\'s marketing sounds and what its posts may say: voice, words, rules, content pillars, offerings, key dates and rhythm, and what has worked best so far. Read it before writing any post.',inputSchema:{company}},({company:slug})=>act(slug,'GET',desk=>desk.brand()));
 server.registerTool('list_posts',{description:'List the posts of a Company\'s content calendar: each with its id, title, state (idea, draft, review, changes, approved, published), day, pillar, format and channels.',inputSchema:{company,from:day.optional(),to:day.optional(),status:z.enum(['idea','draft','review','changes','approved','published']).optional()}},({company:slug,...asked})=>act(slug,'GET',desk=>desk.list(asked)));
 server.registerTool('read_post',{description:'Read one post whole: its words on each channel, its slides, its numbers, what the Brand check finds and what people said about it.',inputSchema:{company,post}},({company:slug,post:id})=>act(slug,'GET',desk=>desk.read(id)));
 server.registerTool('save_post',{
  description:'Make a post in a Company\'s calendar as this person, or change one (name it in `post`). Only what is sent changes. Its slides are drawn from the caption in the Company\'s own colours. The answer lists what the Company\'s rules or a channel would stop: change every line marked FIX and save again.',
  inputSchema:{company,post:post.optional(),title:z.string().max(200).optional().describe('A short working name for the calendar.'),caption:z.string().max(20000).optional().describe('The post\'s words, its hashtags included.'),channels:z.array(z.string()).max(12).optional().describe('From `channels` in read_brand.'),format:z.string().optional().describe('From `formats` in read_brand.'),pillar:z.string().optional().describe('A pillar\'s key.'),offering:z.string().optional(),link:z.string().max(2000).optional(),notes:z.string().max(8000).optional().describe('The angle, for the people who work on it; never published.'),day:day.optional(),time:z.string().regex(/^\d\d:\d\d$/).optional(),slides:z.array(z.object({layout:z.string(),title:z.string().optional(),body:z.string().optional(),kicker:z.string().optional(),items:z.array(z.string()).optional(),art:z.string().optional()})).max(20).optional(),design:z.boolean().optional().describe('True draws the slides again from the words.')},
 },({company:slug,post:id,...given})=>act(slug,'POST',desk=>desk.save(id??randomUUID(),given,!id)));
 server.registerTool('send_post_for_review',{description:'Send a finished post to the people who approve it. Refused while the Brand check still has something to fix. Approving and publishing are done by a person in gtmworks.',inputSchema:{company,post,note:z.string().max(4000).optional()}},({company:slug,post:id,note})=>act(slug,'POST',desk=>desk.send(id,note)));
 server.registerTool('note_on_post',{description:'Leave a note on a post for the people and Agents who work on it.',inputSchema:{company,post,text:z.string().min(1).max(4000)}},({company:slug,post:id,text:note})=>act(slug,'POST',desk=>desk.note(id,note)));
 const count=z.number().int().min(0).max(1e9).optional();
 server.registerTool('record_post_results',{description:'Keep what a published post brought back, as its channel counts it.',inputSchema:{company,post,reach:count,likes:count,comments:count,saves:count,shares:count,clicks:count}},({company:slug,post:id,...numbers})=>act(slug,'POST',desk=>desk.numbers(id,numbers)));
}
