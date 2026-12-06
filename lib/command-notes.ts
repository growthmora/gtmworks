'use client';
import { useSyncExternalStore } from 'react';

// A command run from a private Conversation's box (#1490; design-reference-conversation: 2-commands-skills-search, a
// command that ran is "one quiet centred line in the thread", never the person's message): its name and the words the
// Engine answered, drawn after the message that was last when it ran. Kept in this page only, as Hermes Desktop keeps a
// command's output: the Engine stores none of it, and neither does gtmworks.
export type CommandNote={key:string,name:string,output:string,after:string|number|null};
const notes=new Map<string,readonly CommandNote[]>();
const listeners=new Set<()=>void>();
const none:readonly CommandNote[]=[];
let count=0;

export function addCommandNote(conversation:string,note:Omit<CommandNote,'key'>) {
 notes.set(conversation,[...(notes.get(conversation)??none),{...note,key:`note-${++count}`}]);
 listeners.forEach(listener=>listener());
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
