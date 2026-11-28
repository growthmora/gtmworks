// The tools gtmworks offers an Agent through the engine contract (ADR 0009), one entry per tool name: what the engine
// is told, how a call's arguments are read, and what gtmworks does with a call. The database decides which tools a run
// is offered and pins their text at its first start (pin_run); the model decides when to call one; gtmworks
// decides whether it is allowed, when the call is carried out, in the database. A call to an unknown tool, or with
// arguments that do not read, is ignored and never holds up closing its run.

//
// No tool here makes an Agent, asks for one, asks to open one or proposes a change to one (#887): the main Agent makes
// an Agent with the Engine plugin's own tool, gtmworks_make_agent, which the Engine calls natively (spec #865,
// lib/engine/gtmworks-plugin), and no reply's text is read for it.

import { apps, appByKey } from './app-catalogue.mjs';
// Every app an Agent may ask its person for: the catalogue and the ready-made servers, not the form that adds one.
// Open Design's preset (decision 0079) is asked for like any app: its card opens the command card filled in.
const connectableApps=apps.filter(entry=>entry.key!=='own');

/** @param {unknown} value @param {number} most */
const text=(value,most)=>typeof value==='string'&&!value.includes('\u0000')&&value.trim().length>=1&&value.trim().length<=most?value.trim():null;

// A channel Run's calls are carried out for its message (#148), not a Conversation: the card tools name the message
// whose Run showed the card. An asked Agent's Run (#477) serves a handover, and its calls are carried out for that one.
/** @typedef {{db:any,engine:import('./engine.mjs').Engine,profile:string,conversation?:string,channel?:{message:number},handover?:{id:number},run:string,call:string}} ToolContext */
/** @typedef {{state:'saved'|'suggested',rule:string}|{state:'shown',card:number}|{state:'invalid',reason:string}|{state:'refused'|'invalid'|'engineNotReady'|'engineUnreachable'|'ignored'}} ToolOutcome */

/** @param {any} db @param {string} name @param {object} args */
async function answered(db,name,args) {
 const {data,error}=await db.rpc(name,args);
 if(error) throw error;
 return data;
}

// A lasting rule is the person's whole message (#18). save_rule and suggest_rule read and keep it the same way; the
// database decides its reach from the person's role when the call is carried out (agent_save_rule).
const ruleParameters={type:'object',additionalProperties:false,required:['rule'],properties:{
 rule:{type:'string',maxLength:500,description:'The person\'s whole message, copied word for word in their language. Anything else, a part of it included, is not saved.'}}};
/** @param {unknown} args */
const ruleOf=args=>{ const rule=text(/** @type {{rule?:unknown}|null} */(args)?.rule,500); return rule?{rule}:null; };
/** @param {ToolContext} context @param {{rule:string}} args @returns {Promise<ToolOutcome>} */
async function keepRule({db,conversation,run,call},{rule}) {
 const {data,error}=await db.rpc('agent_save_rule',{conversation,run,call,rule});
 if(error) throw error;
 return data;
}

// A card under the Agent's reply (#136): every kind is one row the database keeps once per run and call
// (agent_show_card, or channel_show_card for a channel's Run, #148), and the database alone judges whether the card
// holds (reply_card_valid). A card tool reads the model's words only, trimmed, and never one holding NUL or a lone
// surrogate (half of an emoji), which the database cannot store, so its run still closes.
/** @param {unknown} value */
const plain=value=>typeof value==='string'&&!value.includes('\u0000')&&value.isWellFormed()?value.trim():null;
/** @typedef {{title:string|null,content:Record<string,unknown>}} CardArgs */
/** @param {string} kind @param {import('./engine.mjs').ToolSpec} spec @param {(args:unknown)=>CardArgs|null} parse */
const cardTool=(kind,spec,parse)=>({spec,parse,
 /** @param {ToolContext} context @param {CardArgs} args @returns {Promise<ToolOutcome>} */
 // A channel has no one person to open a Screen for (#714), so its handed step never keeps "on my screen" or its step.
 run:({db,conversation,channel,run,call},{title,content})=>channel
  ? answered(db,'channel_show_card',{message:channel.message,run,call,kind,title,content:offScreen(content)})
  : answered(db,'agent_show_card',{conversation,run,call,kind,title,content})});
/** @param {Record<string,unknown>} content */
const offScreen=content=>{ const {screen,step,...rest}=content; return screen===undefined&&step===undefined?content:rest; };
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

// #317, #475: an Agent in a channel, or one asked by another, hands work to another Agent of its Company (decision 0057).
// The call is kept when the asking Agent's Run closes, and lib/handovers.mjs then runs the job on that Agent's own
// profile and brings the asking Agent back with what came of it. A Conversation's Agent is not offered it (spec #831,
// #844): it gives a job to another Agent as a Card on the Engine's board, and a call from its Run puts no Card on the old
// board (#846): it is ignored. The model gives an Agent's exact name, the job and the context; nothing
// is resolved here.
const handOverParameters={type:'object',additionalProperties:false,required:['agent','goal'],properties:{
 agent:{type:'string',maxLength:100,description:'The exact name of the agent the work belongs to, as the team knows it.'},
 goal:{type:'string',maxLength:500,description:'The job, in one or two sentences, as the person asked for it.'},
 context:{type:'string',maxLength:2000,description:'What that agent needs from this chat to do the job: the decisions, figures and links already here.'}}};
// The same parameters with `agent` limited to the names given: the enum a Conversation's or a channel's tool is sent.
/** @param {string[]} names */
const handOverParametersFor=names=>({...handOverParameters,properties:{...handOverParameters.properties,agent:{...handOverParameters.properties.agent,enum:names}}});
/** @param {unknown} args @returns {{agent:string,goal:string,context:string|null}|null} */
function handOverOf(args) {
 const value=/** @type {{agent?:unknown,goal?:unknown,context?:unknown}|null} */(args);
 const agent=text(value?.agent,100); const goal=text(value?.goal,500);
 // #354: an optional context the model left blank is none, and one past its length is cut, as a note is (closing), so a
 // job Lead said it handed over always reaches its Agent.
 const kept=plain(value?.context);
 return agent&&goal?{agent,goal,context:kept?cut(kept,2000):null}:null;
}
/** @param {ToolContext} context @param {{agent:string,goal:string,context:string|null}} args @returns {Promise<ToolOutcome>} */
async function handToAgent({db,channel,handover,run,call},{agent,goal,context}) {
 // #150: the handover inside a channel, kept by the channel message whose Run made the call. #477: a call made in an
 // asked Agent's Run is kept under the handover that Run serves, in the same chat or channel. The database names the
 // target, whatever the model names.
 if(!handover&&!channel) return {state:'ignored'};
 const {data,error}=handover
  ? await db.rpc('handover_hand_to_agent',{h:handover.id,run,call,agent_name:agent,goal,context})
  : await db.rpc('channel_hand_to_agent',{message:channel?.message,run,call,agent_name:agent,goal,context});
 if(error) throw error;
 return data;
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
 // Offered by every Agent to any writer talking to it (#317, #475): a job for another Agent of the same Company, which
 // runs on its own profile and comes back here as the asking Agent's next turn. The database checks who may hand over
 // and that the target is another Agent of the Company, and keeps one handover per run and call. A Conversation's Run
 // is sent conversationHandOverSpec below, which names the Company's Agents; this text is what it extends.
 hand_to_agent:{
  spec:/** @type {import('./engine.mjs').ToolSpec} */({name:'hand_to_agent',
   description:'Hands a job in this chat to another agent of the team, which does it on its own and reports back here. Use it when the person asks for work that belongs to another agent, such as the Meta ads or the numbers. Give that agent\'s exact name, the job in a sentence or two as the person asked for it, and the context it needs from this chat. It works after your reply: say in your reply that you handed the job to it, and its result comes back here and you answer with it.',
   parameters:handOverParameters}),
  parse:handOverOf,
  run:handToAgent,
 },
 // Any Agent's: offered while the Conversation's person is an active Owner or Manager of the Company (#18). The rule
 // is then in this Agent's profile SOUL.md for every later run, whoever writes to it (lib/agent-rules.mjs).
 save_rule:{
  spec:/** @type {import('./engine.mjs').ToolSpec} */({name:'save_rule',
   description:'Saves a lasting rule the person told you to follow in your work from now on, such as "from now on, send nothing to a customer before I see it", in whatever language they said it. gtmworks gives you every saved rule with each of your later messages, from anyone in the company, until a person removes it. Use it only when they told you such a rule, and confirm the rule to them in your reply.',
   parameters:ruleParameters}),
  parse:ruleOf,
  run:keepRule,
 },
 // Any Agent's, in place of save_rule while the Conversation's person is an active Contributor (#25): the rule reaches
 // the Agent's SOUL.md once an Owner or a Manager approves it (#345), and not before. run_tools offers this version.
 suggest_team_rule:{
  spec:/** @type {import('./engine.mjs').ToolSpec} */({name:'suggest_team_rule',
   description:'Sends a lasting rule the person told you to follow in your work from now on, such as "from now on, send nothing to a customer before I see it", in whatever language they said it, to the company\'s Administrators and Managers as a suggestion for the whole team. It does not reach you yet: once one of them approves it, gtmworks gives it to you for all your later work, with anyone in the company. Use it only when they told you such a rule, and say in your reply that you suggested it for the team and will follow it once it is approved.',
   parameters:ruleParameters}),
  parse:ruleOf,
  run:keepRule,
 },
 // The version a run pinned before 20270214000000 may have, kept byte for byte as it resends it; no new run is offered it,
 // as it says the rule reaches the teller at once, which is no longer so (#345).
 suggest_rule:{
  spec:/** @type {import('./engine.mjs').ToolSpec} */({name:'suggest_rule',
   description:'Saves a lasting rule the person told you to follow in your work with them from now on, such as "from now on, send nothing to a customer before I see it", in whatever language they said it. gtmworks gives it to you with each of their later messages at once, and sends it to the company\'s Owner and Managers as a suggestion for the whole team: once one of them approves it, it goes with everyone\'s messages. Use it only when they told you such a rule, and say both in your reply: you work this way with them from now on, and you suggested it for the team.',
   parameters:ruleParameters}),
  parse:ruleOf,
  run:keepRule,
 },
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

// The tool named for one place (#475, #476): the Company's other Agents with their job line, each name once. Their names
// are the enum of the one thing it may name, the list is written into its text, and the whole text is pinned with the
// Run (pin_run, pin_channel_run), so a retry sends the same request whoever the team became meanwhile. The answer comes
// back to the Agent that asked, which then replies: to the person in a Conversation, to the channel in a channel, where
// the asked Agent's answer also shows under its own name.
// Each place fills one sentence: "Hands a job {where} which does it…", "…the context it needs from {from}", and "Its answer
// comes back to you, the agent that asked, {back}". `where` ends in its comma, and `back` finishes the sentence.
const handOverPlaces={
 channel:{where:'in this channel to another agent of your company, in this channel or not,',from:'this channel',back:'and shows in this channel under its own name; you then reply to the channel with what came of it.'},
 // #477: an asked Agent hands a part of the job it was given on, and answers the Agent that asked it once its own answer
 // came back.
 handover:{where:'you were given, or a part of it, to another agent of your company,',from:'the job you were given',back:'never to the person, and you then answer the agent that gave you the job with what came of it.'},
};
/** @param {{name:string,job?:string|null}[]} agents @param {keyof typeof handOverPlaces} place @returns {import('./engine.mjs').ToolSpec} */
const namedHandOverSpec=(agents,place)=>{
 const {where,from,back}=handOverPlaces[place];
 const names=[...new Set(agents.map(agent=>agent.name.trim()))];
 const lines=names.map(name=>{ const job=agents.find(agent=>agent.name.trim()===name)?.job?.trim(); return job?`- ${name}: ${job}`:`- ${name}`; });
 return {...agentTools.hand_to_agent.spec,
  description:`Hands a job ${where} which does it on its own and answers you. Use it when the work, or a part of it you need, belongs to another agent, such as the Meta ads or last campaign's numbers. Name one of these agents exactly; each is listed with its job:\n${lines.join('\n')}\nGive the job in a sentence or two, and the context it needs from ${from}. It works after your reply: say in your reply which agent you asked. Its answer comes back to you, the agent that asked, ${back}`,
  parameters:handOverParametersFor(names)};
};
/** The Agents the database listed that have a name. @param {unknown[]} agents @returns {{name:string,job?:string|null}[]} */
const namedAgents=agents=>agents.flatMap(agent=>{ const listed=/** @type {{name?:unknown,job?:unknown}|null} */(agent); return typeof listed?.name==='string'&&listed.name.trim()?[{name:listed.name,job:typeof listed.job==='string'?listed.job:null}]:[]; });
/** @param {{name:string,job?:string|null}[]} agents */
export const channelHandOverSpec=agents=>namedHandOverSpec(agents,'channel');
/** The one gtmworks tool an asked Agent's Run is offered (#477), as the exact text pinned with its handover
 * (pin_handover_tools): hand_to_agent naming the Agents the database listed for it (begin_handover's targets), and nothing when
 * there is none. No tool that shows the person a card: nobody reads that Run. @param {unknown[]} agents @returns {string|null} */
export const handoverToolSpecText=agents=>{ const targets=namedAgents(agents); return targets.length?JSON.stringify(namedHandOverSpec(targets,'handover')):null; };
// A channel's hand_over (#714): the same tool without "on my screen" and its step, since a channel has no one person to open a Screen for.
const channelHandOver=()=>{ const {spec}=agentTools.hand_over; const properties={.../** @type {Record<string,object>} */(spec.parameters.properties)}; delete properties.screen; delete properties.step; return {...spec,parameters:{...spec.parameters,properties}}; };
/** The tools a channel Run may be offered, as the exact text pinned with it (pin_channel_run): the card tools, and
 * hand_to_agent naming the Agents the database listed for it (channel_handover_targets), left out when there is none.
 * @param {{name:string,job?:string|null}[]} agents @returns {Record<string,string>} */
export const channelToolSpecTexts=agents=>{
 const texts=toolSpecTexts();
 const specs={show_draft:texts.show_draft,show_review:texts.show_review,hand_over:JSON.stringify(channelHandOver())};
 const targets=namedAgents(agents);
 return targets.length?{...specs,hand_to_agent:JSON.stringify(channelHandOverSpec(targets))}:specs;
};

/** @param {Omit<ToolContext,'call'>} context @param {import('./engine.mjs').ToolCall} call @returns {Promise<ToolOutcome>} */
export async function runToolCall(context,call) {
 const tool=Object.hasOwn(agentTools,call.name)?agentTools[/** @type {keyof typeof agentTools} */(call.name)]:undefined;
 const args=tool?.parse(call.arguments);
 return tool&&args?tool.run({...context,call:call.id},args):{state:'ignored'};
}
