import type { SessionMessage } from '../engine.mjs';
import { engineImagePath, imagesAfter, pastedContent, referencePattern, referenceValue } from '../attachments.mjs';
import { carriedOf, type BoardCarried } from '../carried-boards.mjs';
import type { MessageFile } from '../conversations';
import { linkedSession } from '../conversation-links.mjs';
import { replyFileTags } from '../media-tags.mjs';
import { outsideAssistantOf } from '../outside-assistant-mark.mjs';
import { pressOf } from '../page-press.mjs';
import { queuedRow } from '../queued-rows.mjs';
import { referencesIn, stagedName } from '../reference-text.mjs';
import { sentText } from '../sent-ask.mjs';
import { spokenReply } from '../silent-reply.mjs';
import { partedByCopies, withoutAttachedContext } from '../team-chat-words.mjs';

// A stored message as a person reads it: its words, and the images, files, links and linked Conversations it carries
// (lib/conversation-messages.ts draws the thread from it).

/** @param {unknown} content */
export function textOf(content:unknown) {
 if(typeof content==='string') return content.toWellFormed();
 if(Array.isArray(content)) return content.flatMap(part=>part&&typeof part==='object'&&typeof (part as {text?:unknown}).text==='string'?[(part as {text:string}).text]:[]).join('');
 return '';
}
// The words of a stored message as a person reads them, and what it carries (#880). An Agent's: a tool block gtmworks
// wrote into an old reply is not words, so it is taken out here; this is the display's own removal, never a call read
// back (#1059). Then each MEDIA: tag (ADR 0028) is taken out and kept as the path of a file it names, each path once, and
// a bare path in the Agent's own work folder (#1319) is a file it names, as a tag is. A person's (#1316): the lines the Engine
// writes after the words for its images are taken out, in either shape it writes them (imagesAfter, lib/attachments.mjs, #5653), and
// each path kept, in order, for its image to be read from (lib/engine/files.mjs readPersonImage); the person never reads one. The
// Engine puts its own question in place of words a message with images alone has none of; that question is not the person's.
// lib/attachments.mjs also refuses a send whose words would read back as those lines (#1632, imageMarkerWords), so a marker in a row
// written from then on is the Engine's own.
// shortcut: a person who types exactly the Engine's question with an image reads no words; upgrade if the Engine ever
// marks the question as its own.
const engineQuestion='What do you see in this image?';
const oldToolBlock=/```gtmworks-tool[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*```[ \t]*/g;
// A Turn on the Engine's socket (#1494, docs/engine-probes/conversation-socket.md section 18) keeps the person's row as it
// was sent: each file's `@file:` line and each link's `@url:` line at its head, a blank line, then the words. Those lines are taken
// out: a file and a link are named under the message. Only a whole head
// of such lines followed by a blank line (or nothing) is read so, as gtmworks sends it; a later message joined into the
// row has a head of its own (messagesOf).
// A Conversation the message links (#1505) heads it the same way, as an `@session:<profile>/<id>` line (lib/conversation-links.mjs).
const refLine=new RegExp(`^@(file|url):${referencePattern}$|^@session:\\S+$`);
const unquoted=referenceValue;
export type MessageRef={kind:'file'|'url'|'session',value:string,line:string,copy?:string};
// Who a page is read for: the Agent's profile, and — for a session imported from another app (#2009) — the images a
// Turn of this session staged (`images`), the only ones its rows may draw. `images` absent: every marker is read as it
// always was. `held`: the files a reply names alone, beside a full path, that their folder holds (#4445, heldBeside).
export type Reader={profile:string,images?:ReadonlySet<string>,held?:ReadonlySet<string>};
// The reference lines that head a message from line `at`: a whole head of them, followed by a blank line or nothing.
function headAt(lines:string[],at:number):MessageRef[] {
 const refs:MessageRef[]=[];
 for(let found=refLine.exec(lines[at]??'');found;found=refLine.exec(lines[at+refs.length]??'')) { const session=found[1]?null:linkedSession(found[0]);
  if(!found[1]&&!session) break;
  refs.push(session?{kind:'session',value:session.session,line:found[0]}:{kind:found[1] as 'file'|'url',value:unquoted(found[2]),line:found[0]}); }
 return lines[at+refs.length]?[]:refs;
}
// The files of a head that a block of copies names, first and in their order. A long paste has a copy of its own only in a
// steer, which the Engine reads no reference of (#5168).
const filesCopied=(refs:MessageRef[],paths:string[])=>refs.filter(ref=>ref.kind==='file'&&(!pastedContent.test(ref.value)||paths.some(path=>pastedContent.test(path))));
// A file's name as the Engine and the work folder both keep it: each numbers a taken name for itself (`-2`, `-3`…; a
// year at its end is the name's own), each has its own rule for the characters it refuses, and a long name is cut short.
const plainName=(path:string)=>{ const [,stem,suffix]=/^(.*?)(\.[^.]*)?$/.exec(path.slice(path.lastIndexOf('/')+1))!; return `${stem.replace(/(?:-\d{1,3})+$/,'').slice(0,100)}${suffix??''}`.replace(/[^\p{L}\p{N}]/gu,''); };
const namesMatch=(files:MessageRef[],paths:string[])=>files.every((ref,n)=>!!paths[n]&&plainName(ref.value)===plainName(paths[n]));
// The messages of a row, each with its references, its words and the copies its block names. The Engine writes messages
// that waited together as one row, a blank line between them (#5168, conversation-socket.md 24.9), and marks no seam. A
// block of copies closes a message. Elsewhere a paragraph of reference lines alone, between blank lines, heads the next
// one (#5190), but a file's only when the block that follows names it (or it is a long paste, which has no copy): a person
// may name a staged file in the middle of their words. Once a head's files are the block's, the rest is that message's words.
// shortcut: a link or a linked Conversation typed alone between blank lines reads as a joined message's, one that ends the
// row reads as words, and so does a joined file whose copy could not be made; upgrade if the Engine ever marks where it joined two messages.
type Sent={refs:MessageRef[],words:string,paths:string[]};
function messagesOf(text:string):Sent[] {
 return partedByCopies(text).flatMap(({words,paths})=>{
  const lines=words.split('\n'); const sent:Sent[]=[];
  let refs=headAt(lines,0); let from=refs.length?refs.length+1:0;
  for(let at=from;at<lines.length;at++) {
   const own=filesCopied(refs,paths);
   if(own.length&&namesMatch(own,paths)) break;
   if(lines[at-1]!=='') continue;
   const next=headAt(lines,at);
   const files=next.filter(ref=>ref.kind==='file');
   // Links alone at the row's end have no blank line after them to tell them from words.
   if(!next.length||!files.length&&at+next.length>=lines.length) continue;
   if(!files.every(ref=>stagedName(ref.value))||!namesMatch(filesCopied(next,paths),paths)) continue;
   sent.push({refs,words:lines.slice(from,at-1).join('\n'),paths:[]});
   refs=next; from=at+next.length+1; at=from-1;
  }
  return [...sent,{refs,words:lines.slice(from).join('\n'),paths}];
 });
}
// `waits` (#5168): the row of a message in the Engine's queue names no image yet, so the images are known by the names of the
// copies the send made (`copies`), after those of its files.
// `carries` (#5173): the boards, Tasks and nodes it carries, lines of their own after its words (lib/carried-boards.mjs).
function socketParts(text:string,images:ReadonlySet<string>|undefined,waits:boolean):{body:string,images:string[],refs:MessageRef[],copies?:string[],via?:string,pressed?:string,carries?:BoardCarried[]}|null {
 // A Turn an Outside assistant sent starts with its marker line (#2135): the mark is drawn under the message, never read
 // as its words, and what it carried goes after it.
 const marked=outsideAssistantOf(text);
 if(marked) text=marked.text;
 // A press on a button of an Agent's page (#4565) starts with its own marker line, said under the message the same way.
 const press=marked?null:pressOf(text);
 if(press) text=press.text;
 const from:{via?:string,pressed?:string,carries?:BoardCarried[]}={...(marked?{via:marked.assistant}:{}),...(press?{pressed:press.page}:{})};
 // In a Conversation imported from another app (#2009) only an image a Turn of its own staged is one: every other line is the log's words.
 const staged=(path:string)=>!images||images.has(path);
 const found=imagesAfter(text,{turns:path=>engineImagePath(path)&&staged(path),runs:staged}); const shown=found?.images??[];
 // Once the Turn begins, the Engine writes what it read of each reference after the words, in the row itself (#4633,
 // agent/context_references.py): a file's text or its place on the Engine's disk, never the person's words.
 const whole=found?.words??text; const written=whole.search(/\n\n--- (?:Attached Context|Context Warnings) ---\n/);
 const sent=written<0?whole:withoutAttachedContext(whole,referencesIn(whole.slice(0,written)).map(reference=>reference.raw));
 // What it carries is read once what the Engine wrote after it is off: no file's text says what a message carries.
 const {words:own,carries}=carriedOf(sent);
 if(carries.length) from.carries=carries;
 const messages=messagesOf(own); const refs=messages.flatMap(message=>message.refs);
 if(!shown.length&&!refs.length&&!waits) return marked||press||own!==whole?{body:own,images:[],refs:[],...from}:null;
 // The block naming where the Agent's tools open the copies of the images (#3558) and the files (#4633,
 // lib/conversation-references.mjs) is the Agent's to read, never the person's words: cut in its exact shape, one path line for each.
 // The files' come first: each keeps its path, so the message sent again tells it again. One that names fewer names the images alone.
 const copied=messages.filter(message=>message.paths.length).map(({refs,paths})=>({files:filesCopied(refs,paths),paths}));
 const spare=copied.flatMap(({files,paths})=>paths.slice(files.length));
 if(waits||spare.length===shown.length) for(const {files,paths} of copied) files.forEach((ref,n)=>{ if(paths[n]) ref.copy=paths[n]; });
 const copies=waits?spare.map(path=>path.slice(path.lastIndexOf('/')+1)):[];
 const body=messages.map(message=>message.words).filter(Boolean).join('\n\n');
 return {body:body===engineQuestion&&(shown.length||copies.length)?'':body,images:shown,refs,...(copies.length?{copies}:{}),...from};
}
/** @param {SessionMessage} [message] */
// A person's row is read as a Turn on the Engine's socket keeps it (#1494), every private Conversation's since #1511, and a
// row a Run wrote before the same way. What the person sent is read, never the Engine's line of the Agent's
// Screen after it (#5400, lib/sent-ask.mjs).
export function messageParts(message:SessionMessage|undefined,profile:string,images?:ReadonlySet<string>,held?:ReadonlySet<string>):{body:string,paths:string[],beside:string[],images:string[],refs:MessageRef[],copies?:string[],via?:string,pressed?:string,carries?:BoardCarried[]} {
 const text=sentText(message,textOf(message?.content));
 if(message?.role==='assistant') return {...replyFileTags(spokenReply(text.replace(oldToolBlock,'')),[profile],held),images:[],refs:[]};
 const sent=socketParts(text,images,queuedRow(message));
 if(sent) return {body:sent.body,paths:[],beside:[],images:sent.images,refs:sent.refs,...(sent.copies?{copies:sent.copies}:{}),...(sent.via?{via:sent.via}:{}),...(sent.pressed?{pressed:sent.pressed}:{}),...(sent.carries?{carries:sent.carries}:{})};
 return {body:text,paths:[],beside:[],images:[],refs:[]};
}

/** The files a person's words carried, as they are named under them: an image by the key it is read by. A Turn's file and link (#1494)
 * are named, never read back: the file is the Engine's, in the session's own attachments, and the link is the person's own address. A
 * large paste is named as "Pasted content". Each keeps its reference as the Engine holds it (`ref`), so Try again sends it again as it was.
 * A linked Conversation (#1505) is named by its session, which the page's read turns into the reader's own Conversation. */
export function sentFiles({images,refs,copies=[]}:{images:string[],refs:MessageRef[],copies?:string[]},keyOf:(n:number)=>string):MessageFile[] {
 const files:MessageFile[]=images.map((_,n)=>({id:n,name:'',image:true,key:keyOf(n)}));
 refs.forEach((ref,n)=>files.push(ref.kind==='session'?{id:images.length+n,name:'',linked:ref.value,ref:ref.line}:ref.kind==='url'?{id:images.length+n,name:ref.value,link:ref.value,ref:ref.line}
  :{id:images.length+n,name:ref.value.slice(ref.value.lastIndexOf('/')+1),ref:ref.line,...(ref.copy?{copy:ref.copy}:{}),...(pastedContent.test(ref.value)?{pasted:true as const}:{})}));
 copies.forEach((name,n)=>files.push({id:refs.length+n,name}));
 return files;
}
