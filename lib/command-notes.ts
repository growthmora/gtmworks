'use client';
import { useSyncExternalStore } from 'react';
import { beginsTurn, type ConversationMessage } from '@/lib/conversations';

// A command run from a private Conversation's box (#1490; design-reference-conversation: 2-commands-skills-search, a
// command that ran is "one quiet centred line in the thread", never the person's message): its name and the words the
// Engine answered, drawn after the message that was last when it ran. Kept in this page only, as Hermes Desktop keeps a
// command's output: the Engine stores none of it, and neither does gtmworks.
// Hermes's own commands of #1502 answer in a shape the line words (`said`): the person's Role
// for /whoami, the Conversation a /bg runs in, a /btw's question and its answer (null: none came before the
// wait ended, and none will show), what runs beside the Conversation for /agents, and the words a /bg or /btw needs after it.
// The typed session commands of #1509 say what they did as their buttons' notices: a steer sent into the running Turn
// (`steerQueued`) or, with none running, waiting as the next message (`steerNext`); a message queued, or the queue's count;
// the turns /undo took back; and a command the Engine runs only once the reply ends (`busy`), or with nothing to act on.
export type CommandSaid={kind:'whoami',role:string}|{kind:'background',conversation:string}|{kind:'side',asked:string,answer:string|null}
 |{kind:'agents',agents:{goal:string,status:string,tools:number,depth:number}[],processes:{command:string}[]}|{kind:'needsWords'}
 |{kind:'steerQueued'|'steerNext'|'queued',preview:string}|{kind:'queueCount',count:number}|{kind:'undid',turns:number}|{kind:'busy'|'nothing'};
// `during`: it came while a Turn ran, and stands under that Turn's reply, the live one included (`notePlace`).
export type CommandNote={key:string,name:string,output:string,after:string|number|null,during?:number,said?:CommandSaid};
const notes=new Map<string,readonly CommandNote[]>();
const listeners=new Set<()=>void>();
const none:readonly CommandNote[]=[];
let count=0;

export function addCommandNote(conversation:string,note:Omit<CommandNote,'key'>) {
 notes.set(conversation,[...(notes.get(conversation)??none),{...note,key:`note-${++count}`}]);
 listeners.forEach(listener=>listener());
}

type Drawn=Pick<ConversationMessage,'id'|'author'|'kind'|'steer'|'behind'|'ended'>;
const onItsWay=({kind,ended}:Drawn)=>(kind==='sending'||kind==='queued')&&!ended;
const opens=(message:Drawn)=>beginsTurn(message)&&!message.steer&&message.kind!=='answer';
/** Where a line that comes now stands: after the last message drawn, or while a Turn runs under that Turn's reply, where the person
 * who asked looks: above a long reply being written nobody would see it. `during` counts the messages past `after`, the last one the
 * session holds, that the Turn still has to pass: its own, on its way, whose id is another once it is stored. */
export function notePlace(messages:readonly Drawn[],running:boolean):Pick<CommandNote,'after'|'during'> {
 if(!running) return {after:messages.at(-1)?.id??null};
 const held=messages.findLastIndex(message=>!onItsWay(message));
 return {after:messages[held]?.id??null,during:messages.slice(held+1).filter(message=>!message.behind).length};
}
/** The message a line stands before, by its index: past the last when it is the newest, or when the one it came after is gone. */
export function noteIndex({after,during}:Pick<CommandNote,'after'|'during'>,messages:readonly Drawn[]):number {
 const found=after===null?-1:messages.findIndex(message=>message.id===after);
 if(found<0&&after!==null) return messages.length;
 let at=found+1; if(during===undefined) return at;
 for(let past=during;at<messages.length;at++) if(opens(messages[at])&&past--<=0) break;
 return at;
}

export function useCommandNotes(conversation:string):readonly CommandNote[] {
 return useSyncExternalStore(listener=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; },()=>notes.get(conversation)??none,()=>none);
}

// The person's own use of each command in this browser, for "Most used" at the top of "/" (design-reference:
// Most used) for the built-in commands, which the Engine does not count; a Skill's use is the Engine's own count
// (commands.catalog). A preference of theirs, kept where their draft is; one that cannot be read or written is no count.
const usesKey=(person:string)=>`gtmworks:commands-used:${person}`;
export function commandUses(person:string):Record<string,number> {
 try { const kept=JSON.parse(localStorage.getItem(usesKey(person))??'{}'); return kept&&typeof kept==='object'?kept as Record<string,number>:{}; } catch { return {}; }
}
export function countCommandUse(person:string,name:string) {
 try { const kept=commandUses(person); kept[name]=(Number(kept[name])||0)+1; localStorage.setItem(usesKey(person),JSON.stringify(kept)); } catch { /* not counted */ }
}
