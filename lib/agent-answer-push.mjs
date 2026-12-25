import { fittedMessage } from '../addons/plan-board/push.mjs';
import { isolated } from '../addons/plan-board/public/page/note-words.js';
import { serviceDb } from './company-engine.mjs';
import { i18n } from './i18n.mjs';
import { isLooking } from './looking.mjs';
import { pushInstall, pushMessage } from './push-devices.mjs';

// An Agent's answer told on its person's phone and computer (#5081): once, to every browser they turned on, when the reply to
// their message ended, could not be finished, or waits for their answer. A private Conversation's is heard from its Turn
// (lib/engine/turns/told.mjs), a Team chat's from the Run their message started (lib/team-chat-told.mjs).
//
// It can be read on a locked phone, so it holds the Agent's name and which of the three it is, and nothing else: no word of the
// reply, of the message or of the chat's title. Those never reach this module.
//
// Whom it is sent to is asked of the database as it goes (agent_answer_browsers): nobody who was removed, no longer sees the
// Agent or cannot open the chat, and nobody whose switch is off. Nothing is written of it. One that a restart or a push service
// loses is not sent later: the chat itself says it, and a late one would tell what the person may have read by then.

/** @typedef {'answered'|'waits'|'failed'} What */
const words={answered:'agentToldAnswered',waits:'agentToldWaits',failed:'agentToldFailed'};

/**
 * Answers how many browsers' push services took it. `conversation`: the private Conversation it is in; without one, the Agent's
 * Team chat. @param {{company:string,person:string,agent:string,conversation?:string,what:What}} told
 * @param {{db?:any,install?:ReturnType<typeof pushInstall>,send?:import('./push-devices.mjs').Send,now?:()=>number,pause?:number}} [options]
 * `db`: the server's own client; `pause`: how long a busy push service is left before it is asked once more, in ms
 */
export async function pushAgentAnswer({company,person,agent,conversation,what},{db=serviceDb(),install=pushInstall(),send,now=Date.now,pause=2000}={}) {
 const chat=conversation??agent;
 if(!install||!db||isLooking(person,chat,now())) return 0;
 const {data,error}=await db.rpc('agent_answer_browsers',{c:company,p:person,agent,talk:conversation??null});
 if(error) throw new Error(`agent_answer_browsers: ${error.message||'unknown error'}`);
 const to=/** @type {{slug:string,agent:string,answers:boolean,browsers:import('./push-devices.mjs').Browser[]}|null} */(data);
 if(!to||what==='waits'&&!to.answers) return 0;
 const {t}=i18n();
 const sent=await Promise.all(to.browsers.map(async browser=>{
  const message=fittedMessage({title:isolated(to.agent),body:t(words[what]),open:`/c/${to.slug}/${conversation?'conversations':'team'}/${chat}`,tag:`chat-${chat}`,lang:'en',
   for:person,neutral:t('agentToldNeutral'),endpoint:browser.endpoint,made:browser.made,mark:install.mark(company,person,browser.endpoint,browser.made)});
  const push=()=>pushMessage(db,{company,browser,message,install,...(send?{send}:{})});
  try {
   let said=await push();
   if(said==='later') { await new Promise(resolve=>setTimeout(resolve,pause)); said=await push(); }
   return said==='taken';
  } catch(failure) { console.error('An answer was not told to a browser:',/** @type {any} */(failure)?.message||'unknown error'); return false; }
 }));
 return sent.filter(Boolean).length;
}
