'use client';
import type { LiveSettled } from '@/lib/conversation-live.mjs';
import { ReplyCard } from '@/app/reply-card';
import { QuestionPartsCard } from '@/app/question-parts-card';
import type { ReplyCard as Card } from '@/lib/conversations';
import type { Asking } from '@/app/conversation/engine-run';
import { AppBox } from '@/app/conversation/app-box';
import { PluginBox } from '@/app/conversation/plugin-box';
import { SignInBox } from '@/app/conversation/sign-in-box';
import { SkillBox } from '@/app/conversation/skill-box';
import { withOwnImages } from '@/app/conversation/answer-send';
import type { DrawWith } from '@/app/conversation/answer-with';

// The card the open Run waits on (#878), drawn as every card of a reply is (app/reply-card.tsx): a question, or a
// request to act with the choices this person may send. Its id on the page is the Engine's own id's number, for the card's
// place; a press goes to the Run's own route through gtmworks, naming the Run and the Engine's id. Settled, it shows the
// answer or the choice, or a question as closed, a request past the Engine's limit as not allowed, and one closed by a
// stop as closed. `post` (#2083): where a press goes when it is not a private Conversation's Turn: a Team chat's card sends the
// same bodies to its own route, which answers in the same shapes.
const cardNumber=(id:string)=>{ let hash=0; for(const char of id) hash=(hash*31+char.charCodeAt(0))|0; return Math.abs(hash)%2147483646+1; };
function askingCard({card,settled,at}:Asking&{card:{kind:'question'|'permission'}}):Card {
 const id=cardNumber(card.id);
 if(card.kind==='question') {
  const asked={id,kind:'question' as const,title:card.text,question:card.text,choices:card.choices,multiple:card.multiple};
  const went=settled&&'with' in settled&&settled.with?.[0]?{with:withOwnImages(card.id,settled.with[0])}:{};
  return !settled?{...asked,state:'open'}:'answer' in settled?{...asked,state:'answered',answer:settled.answer,...went}:'answers' in settled&&settled.answers[0]?{...asked,state:'answered',answer:settled.answers[0]}:{...asked,state:'closed'};
 }
 const asked={id,kind:'permission' as const,title:card.description,description:card.description,command:card.command,choices:card.choices,...(card.tool?{tool:card.tool}:{}),...(card.cut?{cut:card.cut}:{}),...(card.build?{build:card.build}:{})};
 return settled&&'choice' in settled&&at?{...asked,state:'decided',choice:settled.choice,at}:settled&&'closed' in settled?{...asked,state:'closed'}:{...asked,state:'open'};
}
export type AskingPost=(body:Record<string,unknown>)=>Promise<{ok:boolean,body:Record<string,unknown>}>;
export function AskingCard({company,conversation,agent,asking,writer,chips,settle,post:sendTo,drawWith}:{company:string,conversation:string,agent:{id:string,name:string},asking:Asking,writer:boolean,chips:boolean,settle:(settled:LiveSettled)=>void,post?:AskingPost,drawWith?:DrawWith}) {
 const {run,id}=asking.card;
 const post=sendTo??(async(body:Record<string,unknown>)=>{
  try {
   const response=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,run,...body})});
   return {ok:response.ok,body:await response.json() as Record<string,unknown>};
  } catch { return {ok:false,body:{}}; }
 });
 // The boxes for an Administrator's press, one for each App (#4561), Skill (#4563) or plugin (#4564) the Agent asked for. "Not now" closes the whole request.
 // One the Engine says is there already reads so at once, while the others go on waiting (#4832).
 if(asking.card.kind==='box') {
  const {settled}=asking; const already=asking.card.connected??[]; const connected=settled&&'connected' in settled?settled.connected:already;
  const leave=async()=>{
   const {ok,body}=await post({intent:'answer',question:id,skip:true,parts:[{skip:true}]});
   if(!ok) return typeof body.error==='string'?body.error:'conversationFailed';
   settle({kind:'box',id,connected:already}); return null;
  };
  return <>{asking.card.apps.map(app=><AppBox key={`${id}:${app}`} company={company} agent={agent} card={id} app={app} live waits={!settled} connected={connected.includes(app)} writer={writer} leave={settled?undefined:leave}/>)}
   {asking.card.skills.map(skill=><SkillBox key={`${id}:${skill.id}`} company={company} agent={agent} card={id} skill={skill} live waits={!settled} installed={connected.includes(skill.id)} writer={writer} leave={settled?undefined:leave}/>)}
   {asking.card.plugins.map(plugin=><PluginBox key={`${id}:${plugin.id}`} company={company} agent={agent} card={id} plugin={plugin} live waits={!settled} installed={connected.includes(plugin.id)} writer={writer} leave={settled?undefined:leave}/>)}</>;
 }
 // The box for a sign-in or a one-time code (#5402) posts to its own route, in both chats: what is typed there is no answer of the chat's.
 if(asking.card.kind==='signIn') {
  const {settled}=asking; const end=!settled||settled.kind!=='signIn'?null:'given' in settled?'given':'declined' in settled?'declined':'late' in settled?'late':'closed';
  return <SignInBox key={id} company={company} at={sendTo?{agent:agent.id}:{conversation,run}} request={id} agent={agent.name} want={asking.card.want} site={asking.card.site} writer={writer} end={end}
   settle={how=>settle(how==='given'?{kind:'signIn',id,given:true}:{kind:'signIn',id,declined:true})}/>;
 }
 const card=askingCard({...asking,card:asking.card});
 // A question of several parts on a Turn on the Engine's socket (#1484) is answered part by part and confirmed once.
 if(asking.card.kind==='question'&&asking.card.parts) {
  const {settled}=asking;
  const state=!settled?{kind:'open' as const}:'answers' in settled?{kind:'answered' as const,answers:settled.answers,...(settled.with?{with:settled.with.map(each=>each&&withOwnImages(id,each))}:{})}:'answer' in settled?{kind:'answered' as const,answers:[settled.answer]}:{kind:'closed' as const};
  return <QuestionPartsCard key={id} id={id} parts={asking.card.parts} state={state} fresh drawWith={drawWith} answer={writer?async parts=>{
   const {ok,body}=await post({intent:'answer',question:id,parts});
   if(!ok) return typeof body.error==='string'?body.error:'conversationFailed';
   if(Array.isArray(body.answer)) settle({kind:'question',id,answers:body.answer as (string|string[]|null)[]});
   return null;
  }:undefined}/>;
 }
 return <ReplyCard card={card} fresh chips={chips} drawWith={drawWith} may={asking.card.kind==='permission'?asking.card.choices:[]}
  answer={writer?async(_card,choice)=>{
   const {ok,body}=await post({intent:'answer',question:id,choice});
   if(!ok) return typeof body.error==='string'?body.error:'conversationFailed';
   if(body.answer!==undefined) settle({kind:'question',id,answer:body.answer as string|string[]});
   return null;
  }:undefined}
  decide={writer?async(_card,choice)=>{
   const {ok,body}=await post({intent:'permit',permission:id,choice});
   if(!ok||body.state!=='decided'||typeof body.choice!=='string'||typeof body.at!=='string') return {error:typeof body.error==='string'?body.error:'conversationFailed'};
   const decided=body.choice as typeof choice;
   settle({kind:'permission',id,choice:decided});
   return {state:'decided',choice:decided,at:body.at,first:body.first===true};
  }:undefined}/>;
}
