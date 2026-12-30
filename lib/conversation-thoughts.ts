import 'server-only';
import type { SessionMessage } from './engine.mjs';
import { stepsOfRow } from './engine/handle.mjs';
import { questionTool } from './conversation-questions';
import type { Thought } from './conversations';

// The Agent's thinking in a stored Turn (#1487), in its places among the Turn's Steps (#5523): the Engine keeps each stretch of
// reasoning on the row of the calls it led to, and a private Conversation's reply and a Team chat's are read here alike.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The model's reasoning the Engine kept with an Agent's message (#1487), as Hermes Desktop's chat reads it from the same
// rows (chat-messages/hydration.ts): the Engine's display copy when it made one, else the reasoning, else its provider's
// form, else the readable parts of its structured details (their summaries, texts and thinking, never a signature or
// opaque data). Empty when the Engine kept none.
const readableKinds:Record<string,string>={'reasoning.summary':'summary','reasoning.text':'text'};
function detailsText(details:unknown):string {
 let blocks=details;
 if(typeof blocks==='string') {
  const trimmed=blocks.trim();
  if(!trimmed.startsWith('[')&&!trimmed.startsWith('{')) return trimmed;
  try { blocks=JSON.parse(trimmed); } catch { return ''; }
 }
 const said:string[]=[];
 const walk=(node:unknown)=>{
  if(Array.isArray(node)) { node.forEach(walk); return; }
  if(!node||typeof node!=='object') return;
  const record=node as Record<string,unknown>;
  const field=typeof record.type==='string'?readableKinds[record.type]:undefined;
  const text=field?record[field]:record.thinking;
  if(typeof text==='string'&&text.trim()&&!said.includes(text.trim())) said.push(text.trim());
  for(const [key,value] of Object.entries(record)) if(!['signature','projection','data','type'].includes(key)&&value&&typeof value==='object') walk(value);
 };
 walk(blocks);
 return said.join('\n\n');
}
const reasoningOf=(message:SessionMessage)=>{
 if(message.role!=='assistant'||message.display_kind==='hidden') return '';
 const shown=message.display_reasoning;
 if(typeof shown==='string') return shown.trim();
 const text=[message.reasoning,message.reasoning_content].find(each=>typeof each==='string'&&each.trim());
 return typeof text==='string'?text.trim():detailsText(message.reasoning_details);
};

// How many pieces of thinking the holder of a Turn told apart in these rows: one for each place among its calls.
const piecesIn=(rows:SessionMessage[])=>{ let calls=0; const places=new Set<number>(); for(const row of rows) { if(row&&reasoningOf(row)) places.add(calls); calls+=stepsOfRow(row).length; } return places.size; };
/** The times of the pieces in `rows`, out of the whole Turn's (`times`): a steer cuts a Turn in parts, each drawn on its own, with
 * the rows `before` and `after` this one (#1499). None when the holder heard others than the session kept. */
export function timesOfPart(times:number[]|null,before:SessionMessage[],rows:SessionMessage[],after:SessionMessage[]):number[]|null {
 if(!times) return null;
 const from=piecesIn(before); const own=piecesIn(rows);
 return times.length===from+own+piecesIn(after)?times.slice(from,from+own):null;
}

/** The thinking of a Turn's rows, a piece for each place among its Steps: `after` counts the Steps before it as the reply lists
 * them, a question's call left out. `took`: how long each group of Steps between two pieces took, from the row that made its
 * first call to its last answer, when there are several. `times`: how long each piece took, by the holder of the Turn, whose
 * pieces are told apart by every call, a question's too; not used when it heard others than the session kept. */
export function turnThoughts(rows:SessionMessage[],times:number[]|null=null):{thoughts?:Thought[],took?:number[]} {
 const pieces:{text:string,after:number,calls:number}[]=[]; const groups:{from:number,to:number}[]=[];
 let after=0; let calls=0; let apart=true; let open=new Set<unknown>();
 for(const row of rows) {
  const at=Number(row?.timestamp);
  const text=row?reasoningOf(row):'';
  if(text) {
   const last=pieces.at(-1);
   if(last?.calls===calls) last.text+=`\n\n${text}`; else pieces.push({text,after,calls});
   apart=true;
  }
  const made:{tool:string,call:unknown}[]=stepsOfRow(row); const steps=made.filter(step=>step.tool!==questionTool);
  if(steps.length) {
   if(apart) { groups.push({from:at,to:at}); open=new Set(); apart=false; }
   for(const step of steps) open.add(step.call);
  }
  if(row?.role==='tool'&&open.has(row.tool_call_id)&&groups.length) groups[groups.length-1].to=at;
  calls+=made.length; after+=steps.length;
 }
 const known=times?.length===pieces.length?times:null;
 const thoughts:Thought[]=[];
 pieces.forEach((piece,at)=>{
  const last=thoughts.at(-1); const ms=known?.[at];
  // Only a question stood between them: its card is drawn on its own, and the thinking goes on.
  if(last?.after===piece.after) { last.text+=`\n\n${piece.text}`; if(ms!==undefined) last.ms=(last.ms??0)+ms; }
  else thoughts.push({text:piece.text,after:piece.after,...(ms!==undefined?{ms}:{})});
 });
 const took=groups.map(({from,to})=>Math.max(0,Math.round(to-from)));
 return {...(thoughts.length?{thoughts}:{}),...(took.length>1&&took.every(Number.isFinite)?{took}:{})};
}
