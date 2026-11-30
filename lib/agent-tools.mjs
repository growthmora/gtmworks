// The tools gtmworks offers an Agent through the engine contract (ADR 0009), one entry per tool name: what the engine
// is told, how a call's arguments are read, and what gtmworks does with a call. The database decides which tools a run
// is offered and pins their text at its first start (pin_run); the model decides when to call one; gtmworks
// decides whether it is allowed, when the call is carried out, in the database. A call to an unknown tool, or with
// arguments that do not read, is ignored and never holds up closing its run.

//
// No tool here makes an Agent, asks for one, asks to open one or proposes a change to one (#887): the main Agent makes
// an Agent with the Engine plugin's own tool, gtmworks_make_agent, which the Engine calls natively (spec #865,
// lib/engine/gtmworks-plugin), and no reply's text is read for it. No tool here saves or suggests a lasting rule (#929): a
// person tells an Agent what to remember and it keeps that in its own memory, and what the whole team shares is
// written in Company knowledge.

import { apps, appByKey } from './app-catalogue.mjs';
// Every app an Agent may ask its person for: the catalogue and the ready-made servers, not the form that adds one.
// Open Design's preset (decision 0079) is asked for like any app: its card opens the command card filled in.
const connectableApps=apps.filter(entry=>entry.key!=='own');

// No tool here hands a job to another Agent (#1031): Agents message each other from their team chats with the Engine's
// own message_agent, and from a private Conversation an Agent makes a Card. A Channel's Runs left with Channels (#922).
/** @typedef {{db:any,engine:import('./engine.mjs').Engine,profile:string,conversation?:string,run:string,call:string}} ToolContext */
/** @typedef {{state:'shown',card:number}|{state:'invalid',reason:string}|{state:'refused'|'invalid'|'engineNotReady'|'engineUnreachable'|'ignored'}} ToolOutcome */

/** @param {any} db @param {string} name @param {object} args */
async function answered(db,name,args) {
 const {data,error}=await db.rpc(name,args);
 if(error) throw error;
 return data;
}

// A card under the Agent's reply (#136): every kind is one row the database keeps once per run and call
// (agent_show_card), and the database alone judges whether the card
// holds (reply_card_valid). A card tool reads the model's words only, trimmed, and never one holding NUL or a lone
// surrogate (half of an emoji), which the database cannot store, so its run still closes.
/** @param {unknown} value */
const plain=value=>typeof value==='string'&&!value.includes('\u0000')&&value.isWellFormed()?value.trim():null;
/** @typedef {{title:string|null,content:Record<string,unknown>}} CardArgs */
/** @param {string} kind @param {import('./engine.mjs').ToolSpec} spec @param {(args:unknown)=>CardArgs|null} parse */
const cardTool=(kind,spec,parse)=>({spec,parse,
 /** @param {ToolContext} context @param {CardArgs} args @returns {Promise<ToolOutcome>} */
 run:({db,conversation,run,call},{title,content})=>answered(db,'agent_show_card',{conversation,run,call,kind,title,content})});
/** @param {unknown} args @returns {CardArgs|null} */
function draftOf(args) {
 const value=/** @type {{title?:unknown,line?:unknown,rows?:unknown}|null} */(args);
 const rows=value?.rows??[];
 if(!value||typeof value!=='object'||!Array.isArray(rows)) return null;
 return {title:plain(value.title),content:{line:plain(value.line),rows:rows.map(row=>({label:plain(row?.label),value:plain(row?.value)}))}};
}
// #137: a verdict passes only as the model's true or false; anything else reaches the database as null, which refuses it.
/** @param {unknown} args @returns {CardArgs|null} */
function reviewOf(args) {
 const value=/** @type {{title?:unknown,line?:unknown,items?:unknown,decision?:unknown}|null} */(args);
 if(!value||typeof value!=='object') return null;
 const items=Array.isArray(value.items)?value.items.map(item=>({text:plain(item?.text),fine:typeof item?.fine==='boolean'?item.fine:null,note:plain(item?.note)})):null;
 return {title:plain(value.title),content:{line:plain(value.line),items,decision:plain(value.decision)}};
}

// #139: a draft's title, line and rows, with the app. An address left out, null or blank (models often send "" for an
// optional field) is kept out of the card; one given is sent as read, so an address that is not https, or not a string,
// reaches the database and is refused there. A note is only the Agent's closing words, so one that cannot be kept (not
// a string, or holding NUL) is dropped and one over its limit is cut, and the step still reaches its person.
/** @param {string} key @param {unknown} value */
const optional=(key,value)=>{ const read=plain(value); return value==null||read===''?{}:{[key]:read}; };
// A text cut to at most `most` characters, never inside one, ending in "…" when it was cut.
/** @param {string} text @param {number} most */
export const cut=(text,most)=>{ const points=Array.from(text); return points.length<=most?text:`${points.slice(0,most-1).join('').trimEnd()}…`; };
/** @param {unknown} value */
const button=value=>{ const read=plain(value); return read?{step:cut(read,40)}:{}; };
const closing=value=>{ const read=plain(value); return read?{note:cut(read,240)}:{}; };
/** @param {unknown} args @returns {CardArgs|null} */
function handOf(args) {
 const draft=draftOf(args);
 if(!draft) return null;
 const value=/** @type {{app?:unknown,url?:unknown,note?:unknown,screen?:unknown,step?:unknown}} */(args);
 // #714: a step the Agent stopped at on its own Screen; only the model's true says so, and only then is the button it
 // stopped at kept.
 return {title:draft.title,content:{app:plain(value.app),...draft.content,...optional('url',value.url),...closing(value.note),...(value.screen===true?{screen:true,...button(value.step)}:{})}};
}

// #203: an app on gtmworks's list the Agent needs, with its reason. Only a listed app that the Run's profile (the Agent's
// own, ADR 0016) does not have connected reaches the database, so a card always asks for something real; the Engine's
// answer is read when the call is carried out, and an Engine that does not answer leaves the run open for a retry. The
// card keeps the app's key and the reason: whether it is connected is read from the Engine whenever the card is drawn.
/** @param {unknown} args @returns {{app:string,reason:string}|null} */
function connectOf(args) {
 const value=/** @type {{app?:unknown,reason?:unknown}|null} */(args);
 const app=appByKey(value?.app); const reason=plain(value?.reason);
 return app&&app.source!=='own'&&reason&&Array.from(reason).length<=200?{app:app.key,reason}:null;
}
/** @param {ToolContext} context @param {{app:string,reason:string}} args @returns {Promise<ToolOutcome>} */
async function askForApp({db,engine,conversation,run,call},{app,reason}) {
 const read=engine.apps?await engine.apps():{state:/** @type {const} */('failed'),apps:null};
 if(read.state==='unreachable') return {state:'engineUnreachable'};
 const state=read.apps?.find(entry=>entry.key===app)?.state;
 if(!state||state==='connected') return {state:'ignored'};
 return answered(db,'agent_show_card',{conversation,run,call,kind:'connect',title:appByKey(app)?.name,content:{app,reason}});
}

// An Agent is made only while the Engine has the Company's own profile ready (ADR 0014): Lead runs there, and it is the
// profile an Agent falls back to when its own cannot be made (ADR 0016), unless the Company holds a provider key (#299).
/** @param {import('./engine.mjs').Engine} engine @param {string} profile @returns {Promise<'ready'|'engineNotReady'|'engineUnreachable'>} */
export async function engineReady(engine,profile) {
 const found=await engine.readAgent(profile);
 if(found.state==='unreachable') return 'engineUnreachable';
 return found.state==='found'&&found.agent.ready?'ready':'engineNotReady';
}

const agentTools={
 // Any Agent's, offered while the Conversation's person is an active Owner, Manager or Contributor who sees it.
 show_draft:cardTool('draft',/** @type {import('./engine.mjs').ToolSpec} */({name:'show_draft',
  description:'Shows the person a draft you prepared for them, such as a campaign plan or an article outline, as a card under your reply: a title, one line under it, and up to eight label and value rows. The card only shows the draft: it approves, publishes and spends nothing. Use it when you prepared such a draft, and say in your reply what it is.',
  parameters:{type:'object',additionalProperties:false,required:['title','line'],properties:{
   title:{type:'string',maxLength:100,description:'The draft\'s name, such as "Campaign plan".'},
   line:{type:'string',maxLength:160,description:'One line under the title: what the draft is and where it goes, such as "Draft · Meta Ads".'},
   rows:{type:'array',maxItems:8,description:'The draft\'s main points, in order.',items:{type:'object',additionalProperties:false,required:['label','value'],properties:{
    label:{type:'string',maxLength:40,description:'A short name, such as "Budget".'},
    value:{type:'string',maxLength:240,description:'What it is, such as "EGP 500 a day".'}}}}}}}),draftOf),
 // Any Agent's, offered as show_draft is (#137).
 show_review:cardTool('review',/** @type {import('./engine.mjs').ToolSpec} */({name:'show_review',
  description:'Shows the person your review of texts you were asked to review, such as ad copy or an article\'s claims, as a card under your reply: a title, one line under it, one verdict per reviewed text (fine, or needs an edit, with your note), then your decision. The card only shows your review: it approves, publishes and spends nothing. Use it when you reviewed such texts, and say in your reply what you reviewed.',
  parameters:{type:'object',additionalProperties:false,required:['title','line','items','decision'],properties:{
   title:{type:'string',maxLength:100,description:'What you reviewed, such as "December ad copy review".'},
   line:{type:'string',maxLength:160,description:'One line under the title: how many texts, where they go and when, such as "3 texts · Meta Ads · before they go out".'},
   items:{type:'array',minItems:1,maxItems:8,description:'One verdict per reviewed text, in the order you reviewed them.',items:{type:'object',additionalProperties:false,required:['text','fine','note'],properties:{
    text:{type:'string',maxLength:240,description:'The reviewed text, as written.'},
    fine:{type:'boolean',description:'true when the text is fine as it is, false when it needs an edit.'},
    note:{type:'string',maxLength:240,description:'Why, and for an edit what to write instead.'}}}},
   decision:{type:'string',maxLength:160,description:'Your decision on the whole, such as "2 ready, 1 back to Ads with the alternative".'}}}}),reviewOf),
 // Any Agent's, offered as show_draft is (#139): a step no Agent may do, handed to the person.
 hand_over:cardTool('hand',/** @type {import('./engine.mjs').ToolSpec} */({name:'hand_over',
  description:'Hands the person a step you want them to do themselves, such as signing in, publishing, paying or sending to a customer, as a card under your reply: a title, one line under it, the app the step is done in, up to eight label and value rows, the address of your draft when it has one, and a closing note. The person does the step in that app and presses Done it on the card. The card does not do the step: it approves, publishes and spends nothing. Use it when your work reaches such a step, and say in your reply what is left for them to do.',
  parameters:{type:'object',additionalProperties:false,required:['title','line','app'],properties:{
   title:{type:'string',maxLength:100,description:'The step, such as "Publish the article".'},
   line:{type:'string',maxLength:160,description:'One line under the title: what is ready and where, such as "The draft is ready in WordPress".'},
   app:{type:'string',maxLength:40,description:'The app the step is done in, such as WordPress.'},
   rows:{type:'array',maxItems:8,description:'What the person needs to know to do the step, in order.',items:{type:'object',additionalProperties:false,required:['label','value'],properties:{
    label:{type:'string',maxLength:40,description:'A short name, such as "Title".'},
    value:{type:'string',maxLength:240,description:'What it is.'}}}},
   url:{type:'string',maxLength:2000,description:'The https address of your draft in that app, when it has one. The person opens it in a new tab.'},
   note:{type:'string',maxLength:240,description:'A closing note shown on the card after the person marks the step done, such as what you will do next. A longer note is cut.'},
   screen:{type:'boolean',description:'true when you stopped at this step on your own screen (computer_use) and the person does it there: the card then opens your screen for them. Leave the screen as it is and wait until they press Done it.'},
   step:{type:'string',maxLength:40,description:'With screen true: the label of the button you stopped at on your screen, such as "Publish".'}}}}),handOf),
 // Any Agent's, offered as show_draft is (#203): an app it needs and does not have.
 ask_for_app:{
  spec:/** @type {import('./engine.mjs').ToolSpec} */({name:'ask_for_app',
   description:'Asks the person to connect an app you need for this work and do not have, as a card under your reply with the app and your reason. Only an Administrator of the company connects it, for you only, by signing in to the app themselves; until then you work without it. The card only asks: it approves, publishes and spends nothing. Use it when the work needs an app on this list that you cannot use yet, and say in your reply what you could do once it is connected.',
   parameters:{type:'object',additionalProperties:false,required:['app','reason'],properties:{
    app:{type:'string',enum:connectableApps.map(entry=>entry.key),description:'The app you need.'},
    reason:{type:'string',maxLength:200,description:'One line, in the person\'s language: why you need it, such as "To read which leads bought, so I can work out the return."'}}}}),
  parse:connectOf,
  run:askForApp,
 },
};

// Every tool's spec as the exact text the engine is sent, by name: the database pins the text of the ones a run is
// offered (pin_run), and every retry sends that text.
const agentToolSpecs=Object.values(agentTools).map(tool=>tool.spec);
/** @returns {Record<string,string>} */
export const toolSpecTexts=()=>Object.fromEntries(agentToolSpecs.map(spec=>[spec.name,JSON.stringify(spec)]));

/** @param {Omit<ToolContext,'call'>} context @param {import('./engine.mjs').ToolCall} call @returns {Promise<ToolOutcome>} */
export async function runToolCall(context,call) {
 const tool=Object.hasOwn(agentTools,call.name)?agentTools[/** @type {keyof typeof agentTools} */(call.name)]:undefined;
 const args=tool?.parse(call.arguments);
 return tool&&args?tool.run({...context,call:call.id},args):{state:'ignored'};
}
