import type { FileChange } from './file-changes.mjs';
import type { ChangedFile, ConversationMessage, LeadCard, MadeAgent, RunStep } from './conversations';

// The Steps of a Conversation's messages named for their reader (#844, #1135), kept apart from the session read so it is
// tested on its own: the profile a Card was given to, or an App waiting for a sign-in was given to, is named by the Agent
// the reader sees, and never leaves the server.
type PageStep=import('./engine.mjs').RunStep;
// A message whose Steps still hold the profile a Card or a waiting sign-in was given to, kept on the server until the
// reader's Agents are known (namedMessages); the profile never leaves here.
// `changes`: what each edit of a changed file did, on the read of one alone (#5485).
export type PageMessage=Omit<ConversationMessage,'steps'|'changed'>&{changed?:(ChangedFile&{changes?:FileChange[]})[],steps?:{list:PageStep[],seconds:number|null}};
export type SeenRow={agent?:unknown,name?:unknown,connection?:unknown,profile?:unknown};
// A Card a Step made (#844) is named by the Agent its profile runs, as the board names it, and one given to an Agent
// hidden from the reader is no row of theirs, as it is on no board of theirs (lib/conversation-steps.ts namedCards). A
// profile that is no Agent of the Company's names no Agent; the profile itself never leaves the server.
// An Agent the main Agent made in a Step (#1548) is the reply's "Agent made" card, drawn from the Agent's row as the
// reader sees it (`made`, by its profile) with the Apps the tool gave it; one the reader does not see has no card.
/** @param {PageMessage[]} messages @param {SeenRow[]} seen @param {string[]} profiles */
export function namedMessages(messages:PageMessage[],seen:SeenRow[],profiles:string[],made:Map<string,Omit<MadeAgent,'apps'>>=new Map()):ConversationMessage[] {
 const byProfile=new Map<string,{id:string,name:string,face:string}>();
 for(const row of seen) if(typeof row.profile==='string'&&typeof row.agent==='string'&&!byProfile.has(row.profile)) byProfile.set(row.profile,{id:row.agent,name:String(row.name??''),face:String(row.connection??row.agent)});
 return messages.map(message=>{
  if(!message.steps) return message as ConversationMessage;
  const cards:LeadCard[]=[];
  const list=message.steps.list.flatMap(given=>{
   // An App waiting for a sign-in (#1135) is offered only for an Agent the reader sees; the profile never leaves here.
   const {signIns:waiting,card,made:making,routine,webhook,...step}=given;
   const born=making?made.get(making.profile):undefined;
   if(born&&making&&!cards.some(one=>one.kind==='made'&&one.agent.id===born.id)) cards.push({kind:'made',agent:{...born,apps:making.apps}});
   const signIns=(waiting??[]).flatMap(one=>{ const agent=byProfile.get(one.profile); return agent?[{app:one.app,agent:{id:agent.id,name:agent.name}}]:[]; });
   // A Routine the main Agent put on another Agent (#1885) is named by that Agent for a reader who sees it, and draws no
   // line otherwise; one made on the speaker itself carries no profile and stays as it is.
   const owner=routine?.profile===undefined?null:byProfile.get(routine.profile);
   const named=!routine?null:routine.profile===undefined?routine:owner?{name:routine.name,schedule:routine.schedule,agent:{id:owner.id,name:owner.name}}:null;
   // A webhook it made (#5330) is named by its Agent the same way.
   const its=webhook?byProfile.get(webhook.profile):undefined;
   const asked:RunStep={...step,...(named?{routine:named}:{}),...(webhook&&its?{webhook:{name:webhook.name,copy:webhook.copy,agent:{id:its.id,name:its.name}}}:{}),...(signIns.length?{signIns}:{})};
   if(!card) return [asked];
   const agent=byProfile.get(card.profile)??null;
   if(!agent&&profiles.includes(card.profile)) return [asked];
   return [{...asked,card:{id:card.id,title:card.title,agent}}];
  });
  return {...message,steps:{...message.steps,list},...(cards.length?{cards:[...cards,...message.cards??[]]}:{})};
 });
}

