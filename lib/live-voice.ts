import { agentEngine } from './engine/handle.mjs';
import { keyTarget } from './provider-keys.mjs';
import { conversationMessagesPage } from './conversation-messages';
import { voicePreferencesFromRow } from './voice-preferences.mjs';
import { openingLiveVoice } from './company-speech.mjs';
import { conversationForAct } from './conversation-access';

// A live voice conversation (#1496) in a person's own private Conversation, as Hermes Desktop holds one: the page holds
// the microphone, and the Engine is reached through gtmworks's gate (app/api/live-voice, app/api/dictation,
// app/api/conversation-speak), never by the page. Nothing of it is kept here: what is said goes as an ordinary message of
// the Conversation, which Hermes keeps.
type Database=Awaited<ReturnType<typeof import('./supabase').supabase>>;
export type LiveVoiceOptions={turnEnd:number,thinkingSound:'none'|'tick'|'hum',bargeIn:boolean,stopPhrases:string[]|null,live:boolean};
export type LiveVoiceRead={state:'found',options:LiveVoiceOptions}|{state:'missing'|'notNow'};
export type LiveVoiceOpened={state:'opened',sdp:string}|{state:'off'|'missing'|'notNow'|'failed'};

// The Conversation's Agent, read as its own person: another person's Conversation, or one whose Agent is gone, is missing.
type Row={id:string,agent_id:string|null,agent_name:string,hermes_session_id:string|null,lead_opening:boolean,person_id:string,created_at:string};
async function agentOf(db:Database,{company,person,conversation}:{company:string,person:string,conversation:string}) {
 const read=await conversationForAct<Row>(db,{company,person,conversation,columns:'id,agent_id,agent_name,hermes_session_id,lead_opening,person_id,created_at'});
 if(read.state==='failed') return {state:'notNow'} as const;
 if(read.state==='missing') return {state:'missing'} as const;
 const found=read.row;
 if(!found.agent_id) return {state:'missing'} as const;
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='found') return {state:'found',engine:target.engine,row:found} as const;
 return {state:target.state==='failed'?'notNow':'missing'} as const;
}

// Whether the Company is on GPT-Live: its shared space's mode, which the Administrator's switch writes first and Settings
// reads. It holds over each Agent's own profile, so an Agent's profile the switch missed, or one made while it changed,
// opens no session while the Company is off.
async function companyLive(db:Database,company:string) {
 const target=await keyTarget(db,company);
 const read=target?await target.engine.on(target.space)?.speech.conversing():null;
 return read?.state==='found'?read.mode==='gpt-live':null;
}

// The Conversation's last words, for GPT-Live to know what was said before it (Hermes Desktop seeds it from the chat):
// the person's messages and the Agent's replies as the thread draws them. None when they cannot be read.
async function historyOf(db:Database,company:string,row:Row) {
 const read=await conversationMessagesPage(db,company,row,{offset:0,limit:24}).catch(()=>null);
 if(read?.state!=='found') return [];
 return read.messages.filter(message=>(message.author==='person'||message.author==='agent')&&(!message.kind||message.kind==='plain')&&message.body.trim())
  .map(message=>({role:message.author==='person'?'user':'assistant',text:message.body}));
}

/** What the person's live voice conversation with this Conversation's Agent runs with: the person's own end of turn and
 * thinking sound where they chose one (#1481), else the Agent profile's (`voice.silence_duration`, `voice.thinking_sound`);
 * the profile's barge-in and stop phrases; and `live`, whether it runs on GPT-Live: the Company and the Agent's profile are
 * on GPT-Live (an Administrator's switch, Settings → Voice) and the Engine finds a key for it. */
export async function readLiveVoice(db:Database,where:{company:string,person:string,conversation:string}):Promise<LiveVoiceRead> {
 const agent=await agentOf(db,where);
 if(agent.state!=='found') return {state:agent.state};
 const [read,{data:person}]=await Promise.all([agent.engine.speech.conversing(),db.from('people').select('voice_longest_recording,voice_turn_end,voice_thinking_sound').eq('id',where.person).maybeSingle()]);
 if(read.state!=='found') return {state:read.state==='refused'?'missing':'notNow'};
 const own=voicePreferencesFromRow(person);
 const live=read.mode==='gpt-live'&&read.liveReady&&await companyLive(db,where.company)===true;
 return {state:'found',options:{turnEnd:own.turnEnd??read.turnEnd,thinkingSound:own.thinkingSound??(read.thinking?'tick':'none'),bargeIn:read.bargeIn,
  stopPhrases:read.stopPhrases,live}};
}

/** GPT-Live's session for this Conversation's Agent, opened by the Engine with the Company's own key and seeded with the
 * Conversation's last words. Only where the Company and the Agent's profile are both on GPT-Live: with the switch off,
 * nothing reaches the Engine's GPT-Live route, so nothing reaches OpenAI. */
export async function openLiveVoice(db:Database,where:{company:string,person:string,conversation:string},offer:{sdp:unknown}):Promise<LiveVoiceOpened> {
 const agent=await agentOf(db,where);
 if(agent.state!=='found') return {state:agent.state};
 const read=await agent.engine.speech.conversing();
 if(read.state!=='found') return {state:'notNow'};
 if(read.mode!=='gpt-live'||!read.liveReady) return {state:'off'};
 // The Company's switch is read and the Engine asked with no switch under way (openingLiveVoice), so Off pressed before
 // the session is asked for reaches no Engine. The Agent's options are the last read before it, and the Conversation's
 // words are read only once the Company allows the session.
 return await openingLiveVoice(where.company,async():Promise<LiveVoiceOpened>=>{
  const company=await companyLive(db,where.company);
  if(company===null) return {state:'notNow'};
  if(!company) return {state:'off'};
  const history=await historyOf(db,where.company,agent.row);
  const opened=await agent.engine.speech.openLive({sdp:offer.sdp,history});
  // Read again once the Engine answers, for a switch made by another web process: its Off keeps the session's answer
  // from the page, so the call never connects.
  if(opened.state==='opened') return await companyLive(db,where.company)===true?{state:'opened',sdp:opened.sdp}:{state:'off'};
  if(opened.state==='unavailable') return {state:'off'};
  return {state:opened.state==='unreachable'?'notNow':'failed'};
 });
}
