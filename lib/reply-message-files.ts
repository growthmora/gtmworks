import 'server-only';
import type { ConversationMessage, MessageFile } from './conversations';
import { replyMediaKind } from './file-preview.mjs';
import { fileTagName, replyFileTags } from './media-tags.mjs';
import { ownReplyFile } from './reply-files.mjs';

// The files an Agent's message hands over, as a private Conversation (lib/conversation-messages.ts) and a Team chat
// (lib/team-chat.ts) both draw them (#4445, ADR 0028): one reader, so a file is a chip, an image or a player in both, and
// never a path. The words and the paths come from lib/media-tags.mjs replyFileTags; nothing here is kept.

/** Whose folders a message's files are read in: the profile of the Agent that wrote it, the files named alone that their
 * folder holds (`held`), and a path the chat never serves (`refuses`: a Team chat's `attachments/`). */
export type FileReader={profile:string,held?:ReadonlySet<string>,refuses?:(path:string)=>boolean};
// A file an Agent named is read from its own work folder in the Company's work sandbox, or its own generated videos or
// images folder on the Engine (lib/reply-files.mjs ownReplyFile): one a tag names anywhere else is told as not
// attached, by its name, and never read. `work` marks a file of the work folder, the only one that waits on the work
// sandbox (#1338): it is the page's own, and never leaves it.
export type NamedFile=MessageFile&{work?:true};

/** The files the Agent's message `id` names, each under the key `f<id>-<n>`, and the names of those it could not hand over. */
export function filesNamed(id:number,{paths,beside}:{paths:string[],beside:string[]},{profile,held,refuses}:FileReader):{files:NamedFile[],missed:string[]} {
 const files:NamedFile[]=[]; const missed:string[]=[];
 [...paths,...beside].forEach((path,n)=>{
  // A name written alone beside a path is a file only when its folder holds it, and once when the reply also gave its path.
  if(n>=paths.length&&(!held?.has(path)||paths.includes(path))) return;
  const name=fileTagName(path); const at=refuses?.(path)?null:ownReplyFile(path,profile);
  if(!at) { missed.push(name); return; }
  const kind=replyMediaKind(name);
  files.push({id:n,name,...(kind==='image'?{image:true as const}:kind==='video'||kind==='audio'?{media:kind}:{}),key:`f${id}-${n}`,...(at.root==='work'?{work:true as const}:{})});
 });
 return {files,missed};
}

/** The files an Agent handed over before a call it made in the same Turn, for the reply that ends it (Omar, 2026-12-23): the words
 * beside a call are not drawn, and a file in them was lost with them. Only a `MEDIA:` tag counts there: a path in those words
 * is what the Agent is about to work on. Each keeps the key of the message that named it (`read` reads one message's files);
 * one the reply (`said`) names again is the reply's own. */
export function earlierFiles(calls:{id:number,text:string}[],said:string,profile:string,read:(call:{id:number,text:string})=>NamedFile[]):NamedFile[] {
 const again=new Set(replyFileTags(said,[profile]).paths);
 return calls.flatMap(call=>{
  if(!/media:/i.test(call.text)) return [];
  // With no folder of the Agent's given, only the tags are read.
  const tagged=new Set(replyFileTags(call.text,[]).paths); const {paths}=replyFileTags(call.text,[profile]);
  return read(call).filter(file=>{ const path=paths[file.id]; const take=!!path&&tagged.has(path)&&!again.has(path); if(take) again.add(path); return take; });
 });
}

/** The messages as a page hands them on: a file an Agent named is listed whether or not its work sandbox runs; while it is
 * stopped a file of its work folder says it cannot be read now. One the Engine generated (its images and videos roots) is
 * read from the Engine itself, sandbox or not (#1338). The sandbox is asked once, and only for a page that names a work
 * folder's file. */
export async function withSandboxState<Message extends Pick<ConversationMessage,'author'|'files'|'changed'>>(messages:Message[],files:{sandbox():Promise<{state:string}>}):Promise<Message[]> {
 const agentFiles=(message:Message)=>message.author!=='person'?[...message.files??[],...message.changed??[]] as NamedFile[]:[];
 const stopped=messages.some(message=>agentFiles(message).some(file=>file.work))&&(await files.sandbox().catch(()=>null))?.state!=='running';
 const settled=<File extends NamedFile>({work,...file}:File)=>stopped&&work?{...file,state:'notNow' as const}:file;
 return messages.map(message=>message.author!=='person'&&(message.files||message.changed)
  ?{...message,...(message.files?{files:message.files.map(settled)}:{}),...(message.changed?{changed:message.changed.map(settled)}:{})}:message);
}
