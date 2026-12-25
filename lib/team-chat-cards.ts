import { createHash } from 'node:crypto';
import type { ConversationMessage, ReplyCard } from './conversations';
import { askedOutcome } from './approval-asked.mjs';
import { apps } from './app-catalogue.mjs';
import { bridgeCall, callsInside } from './engine/sessions.mjs';
import { questionsAt } from './conversation-questions';
import type { SessionMessage } from './engine.mjs';

// A Team chat's past questions and Permission requests (#2834, ADR 0041 items 6 and 7), read back from the Bot Chat's session
// once the Turn that asked them has moved on, as a private Conversation's are (lib/conversation-questions.ts): each its card,
// settled as the session says it ended. The live read draws a card while it waits (lib/engine/turns/watch.mjs); this draws it
// after, for a reload and for a Member who opens the chat later. A question still waiting is the live read's alone.
// A Permission request the Engine wrote only after asking a person (lib/approval-asked.mjs): an `approval` line once allowed,
// its `BLOCKED:` error once denied or withdrawn, and another `BLOCKED:` error when nobody answered in time. The Engine keeps
// no choice on the row, so an allowed request is drawn allowed, never "once" or "for this conversation". gtmworks keeps
// nothing of it: who answered is joined to the card by the moment (lib/team-chat-answers.mjs).
// shortcut: a plugin's gate allowed leaves no mark on its result (conversation-socket.md line 4.2), so no card is drawn for it;
// upgrade if the Engine records the approval on the row.

const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const parsed=(raw:unknown):unknown=>{ if(typeof raw!=='string') return raw; try { return JSON.parse(raw); } catch { return null; } };
const atOf=(message:SessionMessage|undefined)=>{ const seconds=Number(message?.timestamp); return Number.isFinite(seconds)?new Date(seconds*1000).toISOString():new Date(0).toISOString(); };
const cardId=(key:string)=>Number.parseInt(createHash('sha1').update(key).digest('hex').slice(0,10),16);
// The Engine's reason in its approval or refusal line: `Command required approval (<description>) and …`.
const reasonOf=(text:string)=>/required approval \(([^)\n]{1,200})\)/.exec(text)?.[1]??'';
// A plugin's request refused leaves no words of what it asked, so what was refused is read from the call itself (#5057): the App of
// its tool, and the GitHub issue its arguments name (lib/engine/gtmworks-plugin/builds.py), a new sub-issue's by its parent.
const repositoryPart=/^[A-Za-z0-9._-]{1,100}$/; const issueNumber=/^[1-9]\d{0,17}$/;
function askedOf(name:unknown,raw:unknown):string {
 // The Engine's bridge carries calls inside its own and refuses several as one, so what was refused is named when all ask the same.
 if(name===bridgeCall) { const all=new Set(callsInside(raw).map(({tool,args})=>askedOf(tool,args))); return all.size===1?[...all][0]:''; }
 const server=/^mcp__(.+?)__/.exec(String(name))?.[1];
 if(!server) return '';
 const app=apps.find(one=>one.key.replaceAll('-','_')===server)?.name??server;
 const args=record(parsed(raw))??{};
 const [owner,repo,number]=(args.parent_owner||args.parent_repo?['parent_owner','parent_repo','parent_issue_number']:['owner','repo','issue_number']).map(key=>String(args[key]??''));
 return repositoryPart.test(owner)&&repositoryPart.test(repo)&&issueNumber.test(number)?`${app}: ${owner}/${repo}#${number}`:app;
}

/** The moments a card's wait ran from and to, which who answered is joined to. `settled`: a Member answered it, so it may be
 * named. */
export type CardWait={from:string,to:string,settled:boolean};
/** A past card as the thread draws it: an Agent's turn of its own (`asked`), where the call asked it, and its wait. */
export type PastCard=CardWait&{message:Omit<ConversationMessage,'steps'>};

/** The settled questions and Permission requests the session message at `index` of `all` asked, in order. `newest`: no message
 * is newer than `all`. @param {SessionMessage[]} all @param {number} index @param {boolean} newest @param {string} agentName */
export function pastCards(all:SessionMessage[],index:number,newest:boolean,agentName:string):PastCard[] {
 const message=all[index];
 if(message?.role!=='assistant') return [];
 const from=atOf(message);
 const resultOf=(id:string)=>all.slice(index+1).find(one=>one?.role==='tool'&&one.tool_call_id===id);
 const drawn=(card:ReplyCard,to:string,settled:boolean):PastCard=>({from,to,settled,
  message:{id:card.id,author:'agent',author_name:agentName,body:'',created_at:from,kind:'asked',cards:[{kind:'reply',card}]}});
 const questions=questionsAt(all,index,newest).flatMap(({key,question,choices,multiple,...state}):PastCard[]=>{
  if(state.state==='open') return [];
  const callId=key.slice(0,key.lastIndexOf(':'));
  const id=cardId(`question:${key}`);
  return [drawn({id,kind:'question',title:question,question,choices,multiple,...state},atOf(resultOf(callId)??message),state.state==='answered'||state.state==='skipped')];
 });
 const calls=parsed(message.tool_calls);
 const permissions=(Array.isArray(calls)?calls:[]).flatMap((each):PastCard[]=>{
  const call=record(each); const fn=record(call?.function);
  if(typeof call?.id!=='string'||!fn) return [];
  const result=resultOf(call.id);
  const outcome=record(parsed(result?.content));
  const asked=askedOutcome(outcome);
  if(!asked) return [];
  const allowed=asked==='allowed';
  const error=typeof outcome?.error==='string'?outcome.error:'';
  const args=record(parsed(fn.arguments));
  const command=typeof args?.command==='string'?args.command:'';
  const description=reasonOf(allowed?String(outcome?.approval):error)||(command?'':askedOf(fn.name,fn.arguments));
  const at=atOf(result);
  const denied=asked==='denied';
  const id=cardId(`permission:${call.id}`);
  const base={id,kind:'permission' as const,title:description,description,command,choices:[]};
  return [drawn(allowed?{...base,state:'allowed',at}:denied?{...base,state:'decided',choice:'deny',at}:{...base,state:'closed'},at,allowed||denied)];
 });
 return [...questions,...permissions];
}
