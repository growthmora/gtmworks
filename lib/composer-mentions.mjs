import { citesOf } from './cites.mjs';

// The "@" and "/" tokens the composer's suggestion list follows (#154; design-reference: tokenAtCaret, pickPop). It
// starts at the message's start or after a space, so the "@" inside an email address opens nothing, and holds no space,
// "@" or "/", so a space typed after it closes the list. A query compares folded only: Arabic keeps its letters.

// The Commands the composer offers (#159; design-reference: CMDS): "/agent", which asks Lead for a new Agent. The job
// commands that named an Agent made from a ready-made role left with that role (#1097): no Agent is made from one now.
// Only an Administrator adds an Agent (decision 0074, point 8), so anyone else has no Commands (#1202).
const agentCommand = Object.freeze({ command: '/agent', label: 'plusCommandAgent' });

/** @param {{administrator?:boolean}} [whoWrites] whether the writer is an Administrator (`members.role = 'owner'`) @returns {{command:string,label:string,agent?:string}[]} */
export function commandList({ administrator = false } = {}) {
 return administrator ? [agentCommand] : [];
}

// The token under the caret, or null when there is none.
export function tokenAtCaret(value, caret) {
 const before = String(value ?? '').slice(0, caret);
 const match = before.match(/(^|\s)([@/])([^\s@/]*)$/);
 return match ? { type: match[2], q: match[3].toLowerCase(), start: caret - match[3].length - 1, end: caret } : null;
}

// The "@" under the caret in a private Conversation (#1501), where "@" also references a file, a folder or a link: its
// query may hold "/" (a folder's path, a link's address) and keeps its letter case, as a path and an address do.
export function referenceAtCaret(value, caret) {
 const before = String(value ?? '').slice(0, caret);
 const match = before.match(/(^|\s)@([^\s@]*)$/);
 return match ? { type: '@', q: match[2], start: caret - match[2].length - 1, end: caret } : null;
}

// Picking an entry puts its text in place of the token, one space after it, and leaves the caret after that space.
export function insertToken(value, token, insert) {
 const at = token.start + insert.length;
 return { value: value.slice(0, token.start) + insert + value.slice(token.end), caret: at };
}

// The Agent a message calls (#153): "@" and an Agent's name, in any case, after the start, a space or a punctuation mark
// and before the end, a space or a punctuation mark (the Arabic comma, semicolon and question mark count). `agents` are the ones the sender sees.
// A name inside the words it cites from a reply (#5034) calls nobody. Several: the earliest wins; at one place the longest name; the same name: the main Agent, then by id. None: null.
const edge=/[\s\p{P}\p{S}]/u;
/** @param {string} message @param {{id:string,name:string,is_default?:boolean}[]} agents @returns {string|null} */
export function mentionedAgent(message,agents) {
 const text=citesOf(message).words.toLowerCase(); let best=null, bestAt=0, bestLength=0;
 const ordered=[...agents].sort((a,b)=>Number(!!b.is_default)-Number(!!a.is_default)||(a.id<b.id?-1:a.id>b.id?1:0));
 for(const agent of ordered) {
  const handle=`@${agent.name.trim().toLowerCase()}`; if(handle==='@') continue;
  for(let from=0;;) {
   const at=text.indexOf(handle,from); if(at<0) break;
   const end=at+handle.length;
   if((at===0||edge.test(text[at-1]))&&(end>=text.length||edge.test(text[end]))) {
    if(best===null||at<bestAt||(at===bestAt&&handle.length>bestLength)) { best=agent.id; bestAt=at; bestLength=handle.length; }
    break;
   }
   from=at+1;
  }
 }
 return best;
}
