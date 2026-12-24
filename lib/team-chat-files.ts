import 'server-only';
import { replyFileTags } from './media-tags.mjs';
import { referenceValue } from './attachments.mjs';
import { pictureType } from './file-preview.mjs';
import { attachedFile } from './engine/handle.mjs';
import type { MessageFile } from './conversations';
import { inAttachments } from './reply-files.mjs';
import { earlierFiles, filesNamed, heldFiles, listOnce, type FolderFiles, type Listings, type NamedFile } from './reply-message-files';

// The files an Agent's message in a Team chat hands over (#4445), read as a private Conversation's are
// (lib/reply-message-files.ts), each message with the profile of the Agent that wrote it: another Agent's message names files
// of that Agent's own folder. lib/team-chat.ts draws the messages and reads one file by its key.
// The files a Member's message carried (#4534) are named by its own `@file:` lines, and stay where the Engine put them.

/** By profile, the files named alone beside a full path that their folder holds. */
export type HeldByProfile=ReadonlyMap<string,ReadonlySet<string>>;
/** What drawing a page needs and learns of its files. `profile`: the chat's own Agent's. `named`: the profile and the path
 * behind each file's key, the only way a key becomes a path (`attached`: a Member's file, on the Engine's own disk). `beside`: by profile, the files named alone, whose folders the
 * page lists. */
export type TeamFiles={profile:string,held?:HeldByProfile,named:Map<string,{profile:string,path:string,attached?:true}>,beside:Map<string,string[]>};
export const teamFiles=(profile:string,held?:HeldByProfile):TeamFiles=>({profile,held,named:new Map(),beside:new Map()});

/** A stored message's words, as the Engine keeps them. */
export const textOf=(content:unknown)=>{
 if(typeof content==='string') return content.toWellFormed();
 if(Array.isArray(content)) return content.flatMap(part=>part&&typeof part==='object'&&typeof (part as {text?:unknown}).text==='string'?[(part as {text:string}).text]:[]).join('');
 return '';
};
/** A stored message's words with no control character but a tab and a line's end. */
export const clean=(text:string)=>text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g,' ').trim();

/** The files the `@file:` lines (`ref`) over a Member's message name, each the Engine keeps in the `attachments/` of the chat's own
 * Agent under a key of the message drawn as `id`: gtmworks writes those lines, above the head no person's words come before. */
export const attachedFiles=(sent:MessageFile[],id:number,files:TeamFiles):MessageFile[]=>sent.map((file,n)=>{
 const path=referenceValue((file.ref??'').slice('@file:'.length));
 if(!attachedFile(path,files.profile)) return file;
 const key=`f${id}-${n}`; files.named.set(key,{profile:files.profile,path,attached:true});
 return {...file,key,...(pictureType(file.name)?{image:true as const}:{})};
});

/** An Agent's words without the files they name, and those files, for the message drawn as `id`. */
export function handedOver(text:string,id:number,profile:string,files:TeamFiles):{body:string,files?:NamedFile[],missed?:string[]} {
 const held=files.held?.get(profile); const refuses=inAttachments(profile);
 const {body,paths,beside}=replyFileTags(clean(text),[profile],held);
 if(!paths.length) return {body};
 const read=filesNamed(id,{paths,beside},{profile,held,refuses});
 [...paths,...beside].forEach((path,n)=>{ if(!refuses(path)) files.named.set(`f${id}-${n}`,{profile,path}); });
 if(beside.length) files.beside.set(profile,[...files.beside.get(profile)??[],...beside]);
 return {body,...(read.files.length?{files:read.files}:{}),...(read.missed.length?{missed:read.missed}:{})};
}

/** A reply with the files its Turn handed over beside a call before it (earlierFiles), each under its own message's key. */
export function withEarlierFiles<Reply extends {files?:NamedFile[]}>(reply:Reply,calls:{id:number,text:string}[],files:TeamFiles,said:string):Reply {
 const earlier=earlierFiles(calls.map(({id,text})=>({id,text:clean(text)})),clean(said),files.profile,({id,text})=>handedOver(text,id,files.profile,files).files??[]);
 return earlier.length?{...reply,files:[...earlier,...reply.files??[]]}:reply;
}

/** Whether an Agent's message says anything: words, or a file it named. */
export const says=(message:{body:string,files?:unknown[],missed?:unknown[]})=>!!message.body||!!message.files?.length||!!message.missed?.length;

/** Of the files a drawn page named alone, those their folders hold, each folder listed once by the Engine of the Agent that
 * named it (`engineOf`); null when the page named none. */
export async function heldBesideIn({beside}:TeamFiles,company:string,engineOf:(profile:string)=>Promise<{profile:string,files:FolderFiles}|null>):Promise<HeldByProfile|null> {
 if(!beside.size) return null;
 const listings:Listings=new Map();
 return new Map(await Promise.all([...beside].map(async([profile,paths])=>{
  const engine=await engineOf(profile).catch(()=>null);
  return [profile,engine?await heldFiles(paths,{list:listOnce(engine,listings)},{profile,company,refuses:inAttachments(profile)}):new Set<string>()] as const;
 })));
}
