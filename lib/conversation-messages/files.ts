import 'server-only';
import type { SessionMessage } from '../engine.mjs';
import { agentEngine, type ProfileEngine } from '../engine/handle.mjs';
import { ownReplyFile, readReplyFile } from '../reply-files.mjs';
import { listOnce, type FolderFiles, type Listings } from '../reply-message-files';
import { diffFiles } from '../turn-cards.mjs';
import { sharedSpace } from '../shared-skills.mjs';
import { readVoiceNote } from '../reply-voice-notes.mjs';
import { fileKey, heldBeside, idOf, messageParts, pageMessages, personImageTrust, type Database } from '../conversation-messages';
import { answerFiles, answerImages, answerRow } from './answers';
import { readableConversation } from '../conversation-access';

// A Conversation's files (#880, #1331, #1753): one read by its key, and every file of the Conversation as its Files tab
// lists them. Where each concern of the Conversation lives: docs/conversation-code.md.

// One file of a Conversation (#880), by its key, read from the Engine each time and kept nowhere: a person's image from
// the message in the session that carried it to the Agent, or a file the Agent's reply names from that Agent's own work
// folder in the Company's work sandbox, through the Engine's file routes. The Conversation's owner or an Administrator of
// its Company reads it (lib/conversation-access). `notNow` is an Engine or a work sandbox that cannot be read now, never
// a file that is gone.
export async function readConversationFile(db:Database,{company,person,conversation,file,look}:{company:string,person:string,conversation:string,file:string,look?:boolean}):Promise<{state:'found',name:string,type:string,body:Uint8Array<ArrayBuffer>}|{state:'missing'|'notNow'|'tooLarge'}> {
 const key=fileKey.exec(file);
 if(!key) return {state:'missing'};
 const id=Number(key[2]); const n=Number(key[3]);
 const guarded=await readableConversation<{agent_id:string|null,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'agent_id,hermes_session_id'});
 if(guarded.state==='failed') return {state:'notNow'};
 if(guarded.state==='missing') return {state:'missing'};
 const found=guarded.row;
 if(!found.agent_id||!found.hermes_session_id) return {state:'missing'};
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='missing'||target.state==='noEngine'||target.state==='invalid') return {state:'missing'};
 if(target.state!=='found') return {state:'notNow'};
 const {sessions}=target.engine; const session=found.hermes_session_id;
 // Those that went with an answer to a question (#5400) are read the same way, from the row that holds the answer.
 if(key[1]==='i'||key[1]==='a') {
  const answer=key[1]==='a';
  // A person's image is read only as the thread draws it: a Run-based Conversation's typed `@image:` line is words, and
  // one an imported Conversation's log wrote draws none (#2009).
  const sent=await sessions.find(session,(each:SessionMessage)=>(answer?answerRow(each):each.role==='user')&&idOf(each)===id,{message:id});
  if(sent.state!=='found') return {state:sent.state==='missing'?'missing':'notNow'};
  const trust=await personImageTrust(target.engine,session,[sent.message]);
  // A marker image of a session whose record or images folder could not be read is not gone, only not readable now.
  if(trust===null) return {state:'notNow'};
  const images=answer?answerImages(sent.message,{profile:target.engine.profile,images:trust}):messageParts(sent.message,target.engine.profile,trust).images;
  if(n>=images.length) return {state:'missing'};
  const read=await target.engine.files.personImage(images[n]);
  if(read.state==='found') return {state:'found',name:`image-${n+1}.${read.type.slice('image/'.length).replace('jpeg','jpg')}`,type:read.type,body:new Uint8Array(read.body)};
  return {state:read.state==='missing'||read.state==='tooLarge'?read.state:'notNow'};
 }
 if(key[1]==='c') {
  const changed=await sessions.find(session,(each:SessionMessage)=>each.role==='tool'&&idOf(each)===id&&n<diffFiles(each).length,{message:id});
  if(changed.state!=='found') return {state:changed.state==='missing'?'missing':'notNow'};
  return readReplyFile(target.engine,diffFiles(changed.message)[n].path,company,{look});
 }
 const note=await readVoiceNote(target.engine,session,file,{company,idOf,look});
 if(note) return note;
 const reply=await sessions.find(session,(each:SessionMessage)=>each.role==='assistant'&&idOf(each)===id,{message:id});
 if(reply.state!=='found') return {state:reply.state==='missing'?'missing':'notNow'};
 const {paths,beside}=messageParts(reply.message,target.engine.profile);
 const path=[...paths,...beside][n];
 return path?readReplyFile(target.engine,path,company,{look}):{state:'missing'};
}

// One file of a Conversation as its Files tab lists it (#1331): its key under its message (the thread's own, so it opens
// by the same route), the number of the message it is drawn on, its name, whose message carried it, whether it is a picture, its size where the Engine lists one,
// and the time of its message. `notNow` is a file that cannot be read now (the work sandbox stopped, as the thread says),
// `gone` one its Agent's folder no longer holds.
// shortcut: a person's image has no size: the session's page holds only the line naming it, and its bytes are read only
// when it is opened. Upgrade if the Engine ever lists an image's size beside the line.
export type ConversationFile={key:string,message:number,name:string,author:'person'|'agent',image:boolean,size:number|null,at:string,state:'found'|'notNow'|'gone'};

// Every file attached to a message of one Conversation (#1331), newest first: the thread's own files, the person's images
// and the files the Agent's replies named (pageMessages over the rows of the whole session that decide them, #4482), read
// from the Engine's session each time and kept nowhere (#880, ADR 0033). The Conversation's owner or an Administrator of its Company reads them
// (lib/conversation-access); another Member's Conversation with the same Agent is missing. An Agent's file is looked for
// in the folder it lies in, one listing a folder, for its size, and is `gone` when the folder no longer holds it.
export async function conversationFiles(db:Database,{company,person,conversation}:{company:string,person:string,conversation:string}):Promise<{state:'found',files:ConversationFile[]}|{state:'missing'|'notNow'}> {
 const guarded=await readableConversation<{agent_id:string|null,agent_name:string,hermes_session_id:string|null}>(db,{company,person,conversation,columns:'agent_id,agent_name,hermes_session_id'});
 if(guarded.state==='failed') return {state:'notNow'};
 if(guarded.state==='missing') return {state:'missing'};
 const found=guarded.row;
 if(!found.agent_id||!found.hermes_session_id) return {state:'found',files:[]};
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='missing') return {state:'missing'};
 // An Engine the Company cannot reach now is no Conversation without files; an Agent whose profile is gone holds none.
 if(target.state==='invalid'||target.state==='profileMissing') return {state:'found',files:[]};
 if(target.state!=='found') return {state:'notNow'};
 return sessionFiles(filesOf(target.engine),{company,agentName:found.agent_name,session:found.hermes_session_id});
}

/** One Agent's folders and its Company's work sandbox, each asked of the Engine once however many Conversations are read
 * through it. `listings`: shared by the Agents of one read, so the Company's shared folder is listed once for all of them. */
export type AgentFiles={engine:ProfileEngine,list:FolderFiles['list'],sandbox:()=>Promise<{state:string}|null>};
export function filesOf(engine:ProfileEngine,listings?:Listings):AgentFiles {
 let asked:Promise<{state:string}|null>|undefined;
 return {engine,list:listOnce(engine,listings),sandbox:()=>asked??=engine.files.sandbox().catch(()=>null)};
}

/** The files of one Conversation's session, as `conversationFiles` lists them: for a caller that knows the Conversation is
 * its reader's and has its Agent's Engine (the Library, which reads many, #4814). */
export async function sessionFiles({engine,list,sandbox:asked}:AgentFiles,{company,agentName,session}:{company:string,agentName:string,session:string}):Promise<{state:'found',files:ConversationFile[]}|{state:'notNow'}> {
 const read=await engine.sessions.files(session);
 if(read.state==='missing') return {state:'found',files:[]};
 if(read.state!=='found') return {state:'notNow'};
 // A message read twice (a page moved under a Run that wrote meanwhile) is taken once, so its files are listed once.
 const raw=new Map<number,SessionMessage>(read.messages.map((message:SessionMessage)=>[idOf(message),message]));
 const taken=new Set<number>();
 const once=read.messages.filter((message:SessionMessage)=>{ const id=idOf(message); if(taken.has(id)) return false; taken.add(id); return true; });
 const trusted=await personImageTrust(engine,session,once);
 // Each folder an Agent's file lies in is listed once; one that cannot be listed now leaves its files `notNow`.
 const held=await heldBeside(once,{profile:engine.profile,files:{list}},company);
 const shown=pageMessages(once,[],[],agentName,{profile:engine.profile,images:trusted===null?new Set<string>():trusted,held},true).filter(message=>message.files?.length||answerFiles(message).length);
 const places=new Map<string,{root:import('../engine/files.mjs').LibraryRoot,folder:string,space?:string}>();
 const placeOf=new Map<string,{place:string,name:string}>();
 // A file in another Company's shared folder is never readable: it is left out of the list, not told as waiting on the sandbox.
 const refused=new Set<string>();
 for(const message of shown) if(message.author==='agent') for(const file of message.files??[]) {
  // A question's row is named by the question (#1637) while its files keep the key of the message that wrote them, so the
  // message a file belongs to is the one its key names; a reply's key names its own row.
  const named=/^[a-z](\d+)-\d+$/.exec(file.key??'');
  const {paths,beside}=messageParts(raw.get(named?Number(named[1]):message.id),engine.profile);
  const path=[...paths,...beside][file.id]; const at=path?ownReplyFile(path,engine.profile):null;
  if(!at||!file.key) continue;
  // A file of the Company's shared folder (#2481) is listed in that folder, and only the Company's own space is read.
  if(at.space&&at.space!==sharedSpace(company)) { refused.add(file.key); continue; }
  const place=`${at.root}:${at.space??''}:${at.folder}`; places.set(place,{root:at.root,folder:at.folder,...(at.space?{space:at.space}:{})}); placeOf.set(file.key,{place,name:at.name});
 }
 const [listed,sandbox]=await Promise.all([
  Promise.all([...places].map(async([place,{root,folder,space}])=>[place,await list(folder,root,space).catch(()=>({state:'unreachable',entries:null}))] as const)),
  // A file of the Agent's work folder is read from the work sandbox, and cannot be while it is stopped; one the Engine
  // generated (its images and videos roots) is read from the Engine itself, sandbox or not.
  [...places.values()].some(place=>place.root==='work')?asked():null,
 ]);
 const folders=new Map(listed);
 const running=sandbox?.state==='running';
 // A person's images are numbered through the whole Conversation, oldest first, so no two rows share a name.
 let images=0;
 const answered=new Set<string>(); // A picture given to several parts of a question is listed once.
 const files=shown.flatMap(message=>[...(message.files??[]).map(file=>({file,author:message.author})),...answerFiles(message).filter(file=>!!file.key&&!answered.has(file.key)&&answered.add(file.key)).map(file=>({file,author:'person'}))].flatMap(({file,author}):ConversationFile[]=>{
  // A voice note is part of what the reply says (#4567), never a file of the Conversation.
  if(!file.key||refused.has(file.key)||file.said!==undefined) return [];
  if(author==='person') return [{key:file.key,message:message.id,name:`image-${++images}`,author:'person',image:true,size:null,at:message.created_at,state:'found'}];
  const at=placeOf.get(file.key); const list=at?folders.get(at.place):undefined;
  const entry=list?.state==='found'?(list.entries as {name:string,isFolder:boolean,size:number|null}[]).find(each=>!each.isFolder&&each.name===at?.name):undefined;
  const gone=list?.state==='missing'||list?.state==='found'&&!entry;
  return [{key:file.key,message:message.id,name:file.name,author:'agent',image:!!file.image,size:entry?.size??null,at:message.created_at,state:gone?'gone':entry&&(running||!at?.place.startsWith('work:'))?'found':'notNow'}];
 }));
 // Newest first; a message's own files keep their order.
 return {state:'found',files:files.map((file,index)=>({file,index})).sort((a,b)=>Date.parse(b.file.at)-Date.parse(a.file.at)||a.index-b.index).map(({file})=>file)};
}
