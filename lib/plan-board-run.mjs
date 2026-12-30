import { engineNote } from './engine-notes.mjs';
import { summaryAlone } from './compaction-carrier.mjs';

// The Run behind an Agent's comment on a Plan card (#1384), as its page shows it (app/c/[slug]/plan/runs/[mention]):
// from its session's messages, oldest first, what it was asked, what it wrote, and each tool it used, by name. Nothing
// else of a message is shown: a tool's answer, the Agent's hidden thoughts and the Engine's own notes stay in the session.

/** @typedef {{kind:'asked'|'said'|'tool',text:string}} RunStep */

/** @param {unknown} content @returns {string} */
const textOf=content=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part?.text==='string'?part.text:'').join(''):'';

// The messages of a Run's session, read from its newest page back to its turn's start: what the Plan board's Run page
// reads, and a Routine's Run page reads the same way (#1825). Null when the Engine did not answer or the read did not
// reach the turn's start (an older page failed, or the turn is longer than the read), so no step or prompt is drawn from
// a partial read; none when it holds no such session. Read as far back as one read goes (`enough` never is): a message sent into
// the Run starts a turn of its own, and is not where the Run began (#5142).
/** @param {any} engine @param {string} session @returns {Promise<any[]|null>} */
export async function runMessages(engine,session) {
 const read=engine?await engine.sessions.messages(session,{offset:0,enough:()=>false}).catch(()=>null):null;
 if(!read) return null;
 if(read.state==='missing') return [];
 if(read.state!=='found') return null;
 const messages=[...read.prefix,...read.messages];
 // A Run is one turn, and its first message starts it: anything else is a read that began in the middle.
 // A model or a personality switched before the message is a note of the Engine's, not where the read began (#4477).
 const first=messages.find(message=>!engineNote(message));
 const starts=!first||first.role==='user'&&(first.display_kind!=='hidden'||summaryAlone(first));
 return starts?messages:null;
}

/** The steps of a session's messages. @param {any[]} messages @returns {RunStep[]} */
export function runSteps(messages) {
 /** @type {RunStep[]} */
 const steps=[];
 for(const message of Array.isArray(messages)?messages:[]) {
  // The line the Engine closes a failed or cut turn with (`failed_turn`) is its own, never the Agent's words.
  if(!message||message.display_kind==='hidden'||message.display_kind==='failed_turn'||engineNote(message)) continue;
  const text=textOf(message.content).replaceAll('\u0000','').trim();
  if(message.role==='user'&&text) steps.push({kind:'asked',text});
  if(message.role!=='assistant') continue;
  if(text) steps.push({kind:'said',text});
  for(const call of Array.isArray(message.tool_calls)?message.tool_calls:[]) {
   const name=call?.function?.name??call?.name;
   if(typeof name==='string'&&name) steps.push({kind:'tool',text:name});
  }
 }
 return steps;
}
