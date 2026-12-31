import type { RunUsage } from './engine/runs.mjs';
export type EngineConnection={address:string,profile:string,key:string,managementAddress?:string};
export type HistoryEntry={role:'user'|'assistant',content:string};
export type RunQuestion={id:string,text:string,choices:string[],multiple:boolean};
// `session` (for the rest of the Conversation) is offered on a Turn on the Engine's socket only (#1484); a Run's request
// never offers it.
export type PermissionChoice='once'|'session'|'always'|'deny';
// `allows` is what an "always" answer keeps among the profile's standing permissions (#166), none when it is not offered.
export type RunPermission={id:string,description:string,command:string,choices:PermissionChoice[],allows?:string[]};
// `said`: what the Agent wrote in the message that paused the Run on its question or permission (#647), as its words.
export type RunState={state:'running'|'completed'|'failed'|'stopped'|'lost'|'paused'|'unreachable',reply:string|null,session:string|null,usage:RunUsage|null,question?:RunQuestion|null,permission?:RunPermission|null,said?:string,noModel?:true,modelRefused?:'credit'|'key'|'model'|'access',resetsAt?:string,served?:ModelChoice,chosen?:ModelChoice,delivery?:string};
// An Agent's team chat is its Engine Bot Chat (#1027): the profile marked a Bot with the Agent's name, and the one chat
// found or made on its Run API.
export type BotChatMark='marked'|'missing'|'refused'|'unreachable'|'failed';
export type BotChatFound={state:'found',session:string,created:boolean,page?:unknown}|{state:'missing'|'refused'|'unreachable',session:null};
export type BotChatOpened={state:'found',session:string,created:boolean,page?:unknown}|{state:'missing'|'refused'|'unreachable'|'failed',session:null,created:false};
// `routine`: the Routine a create through the Engine's scheduling tool made (#205), its name and schedule as the Engine shows them.
// A Routine gtmworks's routine tool put on another Agent (#1885) also names the profile it was put on, which stays on the server.
// `card`: the Card a create through the Engine's Kanban tool made (#844), its task id, its title and the profile it was
// given to, which only the server reads.
export type RunStep={tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,error?:string,detail?:import('./step-detail.mjs').StepDetail,sandbox?:true,routine?:{name:string,schedule:string,profile?:string},webhook?:{name:string,copy:string,profile:string},card?:{id:string,title:string,profile:string},whiteboard?:string,signIns?:{app:string,profile:string}[],apps?:{app:string,card:string,connected:boolean}[],skills?:import('./engine/skill-offers.mjs').SkillOffered[],plugins?:import('./engine/agent-plugin-offers.mjs').PluginOffered[],made?:{profile:string,apps:{app:string,state:'working'|'sign_in'|'had'}[]}};
export type SessionTurn={at:number,seconds:number,steps:RunStep[]};
export type SessionUsage={input:number,output:number,cached?:number};
export type SessionRead={state:'found',turns:SessionTurn[],usage:SessionUsage|null}|{state:'missing'|'refused'|'unreachable',turns:null,usage:null};
// One session of a profile as the Engine's list gives it (#881): its title (null until the Engine titles it), its
// preview, its last activity (ISO) and its archived mark.
// `messages`: how many messages the session holds, as the Engine's list counts them; null when it does not say.
export type SessionListed={id:string,title:string|null,preview:string,at:string|null,archived:boolean,messages:number|null,tokens:number|null,parent?:string|null,branchedFrom?:string|null,started?:string|null};
/** The last sentence of the reply that asks, the number the chat draws that message under, and when it was written (ms). */
export type ChatQuestion={words:string,message:number,at:number};
// What a session ended with (#4434): whether the Agent's last message asks its person something nobody has answered, and
// its opening words as one plain line; and `unanswered`, that its last Turn failed with no answer to the person (#5385).
export type SessionWords={asks:boolean,words:string,unanswered?:boolean,question?:ChatQuestion|null};
export type SessionListRead={state:'found',sessions:SessionListed[],total:number}|{state:'missing'|'refused'|'unreachable',sessions:null,total:0};
// One stored message of a session, as the Engine's messages route returns it: a person's message, the Agent's tool call,
// the tool's answer or its reply, and the Engine's own compaction summary (a user message that starts with
// `[CONTEXT COMPACTION`). The fields gtmworks reads are named; the Engine may send more.
export type SessionMessage={role:string,content?:unknown,timestamp?:number,tool_calls?:unknown,tool_call_id?:string,tool_name?:string,message_uid?:string,id?:number,display_kind?:string,compacted?:number,[field:string]:unknown};
// The last messages of a session, a page at a time (#875). `prefix` is the page before the one asked for, when that one
// starts in the middle of a turn: only its tool calls are read, so the first reply on the page still carries its steps.
// `usage` is the session's token use, read beside the newest page only.
export type SessionMessagesRead={state:'found',messages:SessionMessage[],prefix:SessionMessage[],suffix:SessionMessage[],rows:number,more:boolean}|{state:'missing'|'refused'|'unreachable'|'older',messages:null,prefix:[],suffix:[],more:false,strayed?:true};
export type Agent={name:string,instructions:string,model:string|null,ready:boolean,displayName?:string|null,description?:string,descriptionAuto?:boolean,botTitle?:string|null};
export type AgentRequest={name:string,instructions:string,model?:string|null};
export type CreatedAgent={state:'created',agent:Agent}|{state:'exists'|'refused'|'unreachable'|'failed',agent:null};
export type FoundAgent={state:'found',agent:Agent}|{state:'missing'|'refused'|'unreachable',agent:null};
// A model a Run may be started on (#158): the Engine's provider and model names.
export type ModelChoice={provider:string,model:string};
export type AgentModels={state:'found'|'refused'|'unreachable',current:ModelChoice|null,models:(ModelChoice&{providerName:string,served?:true})[],unread?:string[]};
// Where an Agent's own profile takes the Company's Providers from (#660): its shared space, whose API keys it is given, and
// the profile of the Company's keeper (Lead), whose model it starts on.
export type CompanyProviders={space:string,keeper:string};
export type ProvidedAgent={state:'provided'|'noModel'|'failed'|'refused'|'unreachable'};
export type RemovedAgent={state:'removed'|'missing'|'refused'|'unreachable'};
// The apps of the profile an Engine is bound to (#203): each listed app the Engine offers it, with its state there.
export type ProfileApps={state:'found',apps:{key:string,state:import('./app-catalogue.mjs').AppState}[]}|{state:'refused'|'unreachable'|'failed',apps:null};
// One recording as text (#160): the transcript, or why there is none. `unavailable` is the engine saying it has no
// speech-to-text provider to use; an empty transcript is silence, not an error.
export type Transcription={state:'transcribed',text:string}|{state:'unavailable'|'refused'|'failed'}|{state:'unreachable',cause?:string};
// The language an Agent's profile listens in (`stt.language`; null when the profile detects it itself), and the longest recording
// it takes in seconds (`voice.max_recording_seconds`, the Engine's 120 when unset or unread; #1481).
export type DictationSettings={state:'found',language:string|null,limit:number}|{state:'refused'|'unreachable'|'failed',language:null,limit:number};
export type ProviderKeys={state:'found',keys:import('./engine/providers.mjs').ProviderKey[]}|{state:'refused'|'unreachable'|'failed',keys:null};
// An Agent's memory (#350), read from its own profile: its notes, each with the Engine's id and its text, never a skill.
export type MemoryNote={id:string,text:string};
export type MemoryNotes={state:'found',notes:MemoryNote[]}|{state:'refused'|'unreachable'|'failed',notes:null};
export type MemoryReset={state:'reset'|'refused'|'unreachable'|'failed',unsent?:true};
// One note rewritten or removed by the Engine's own id (#191); a note that changed since it was read is `stale`.
export type MemoryEdit={state:'edited'|'stale'|'refused'|'unreachable'|'failed',unsent?:true};
export type MemoryForget={state:'forgotten'|'stale'|'refused'|'unreachable'|'failed',unsent?:true};
// How an Agent's memory reaches past its notes (#3707): the long-term memory provider in use ('' the built-in notes alone)
// and each one the Engine finds, with its readiness; a provider's fields, a secret's only as set or not.
export type MemoryProviderState='ready'|'needs_config'|'unavailable'|'missing';
export type MemoryStatus={state:'found',active:string,providers:{name:string,description:string,status:MemoryProviderState}[]}|{state:'refused'|'unreachable'|'failed'};
export type MemoryProviderField={key:string,label:string,kind:'text'|'secret'|'select'|'integer'|'number'|'boolean',description:string,required:boolean,value:unknown,set:boolean,options:string[]};
export type MemoryProviderFields={state:'found',fields:MemoryProviderField[]}|{state:'missing'|'refused'|'unreachable'|'failed'};
export type MemoryProviderChange={state:'chosen',active:string}|{state:'refused'|'unreachable'|'failed',unsent?:true};
// The Engine's upkeep of an Agent's Skills (#3707, agent/curator.py): whether it runs, whether it is paused, how often,
// when it last ran, and its idle, stale and archive thresholds; a pause or a run asked of it.
export type LearningStep={id:string,kind:'skill'|'note'|'person',label:string,at:number|null,by:'agent'|'learn'|'user'|null,pinned:boolean,used:number};
export type LearningJourney={state:'found',steps:LearningStep[]}|{state:'refused'|'unreachable'|'failed',steps:null};
export type CuratorState={state:'found',enabled:boolean,paused:boolean,intervalHours:number|null,lastRunAt:string|null,minIdleHours:number|null,staleAfterDays:number|null,archiveAfterDays:number|null}|{state:'refused'|'unreachable'|'failed'};
export type CuratorChange={state:'paused'|'resumed'|'started'|'refused'|'unreachable'|'failed',unsent?:true};
// An Agent's standing permissions (#166): its own profile's entries, each as the Engine keeps it; revoking one is
// revoked (read back without it), gone (it was not there), or why it could not be done.
export type StandingPermissions={state:'found',entries:string[]}|{state:'refused'|'unreachable'|'failed',entries:null};
// `removed`, once the write was sent: whether a read-back still showed the entry ('no'), no longer did ('yes'), or could
// not tell ('maybe'); absent when nothing was written. `unconfirmed`: the Engine never confirmed the write, so it may
// still land later, whatever the read-back showed.
export type StandingRevoke={state:'revoked'|'gone'|'refused'|'unreachable'|'failed',removed?:'no'|'maybe'|'yes',unconfirmed?:true};
// An Agent's Routine (#31): one cron job of its own Engine profile, as the contract reads it.
export type RoutineSchedule={kind:string,expr:string|null,minutes:number|null,display:string|null};
export type Routine={id:string,name:string,prompt:string,schedule:RoutineSchedule,timezone:string|null,on:boolean,state:'scheduled'|'paused'|'running'|'completed'|'error',nextRunAt:string|null,lastRunAt:string|null,lastStatus:'ok'|'unsent'|'failed'|'cancelled'|null,stopped?:'empty'|'engine',lastCause:import('./run-cause.mjs').ModelCause|'unknown'|null,toTeamChat:boolean,
 // Its own model (null: the Agent's) and the Skills its run loads (none: the Agent's own), as the Engine's job holds them (#1258).
 // A provider the job holds with no model name reads as model ''.
 model:{provider:string|null,model:string}|null,skills:string[],
 // How it runs beyond its schedule (#3707, lib/engine/routines.mjs optionsOf).
 options:RoutineOptions,
 // It runs only when something is new in an App (#4204, lib/engine/routine-looks.mjs), null when it runs every time.
 look?:RoutineLook|null,
 // It starts when other Agents' Routines finish (#5424, lib/engine/routine-after.mjs), null when it runs by its schedule alone.
 startsAfter?:RoutineStarts|null};
// What a Routine looks at before its Agent is woken: an App's kind of record with a filter, `where` in the App's own words;
// when it last looked and how that ended (`nothing` new, something `new`, `failed`, or `asked` for by hand with nothing new),
// the wake-ups it saved, and when its Agent last ran and how that run ended (`ranAs`, the Engine's own word). `unread` when the plugin did not say.
export type LookFilter={field:string,compare:'is'|'not'|'contains'|'more'|'less',value:string};
export type RoutineLook={state:'unread',older?:true}|{state:'found',source:string,kind:string,name:string,filter:LookFilter|null,where:{field:string,compare:string,value:string}|null,
 lookedAt:string|null,outcome:'nothing'|'new'|'failed'|'asked'|null,saved:number,ranAt:string|null,ranAs:string|null};
// What a Routine starts after: each source's Agent, name, how it stands today (`at`, when the run that state is of began) and its last good
// run; whether the Routine's last fire woke nobody, and when its Agent last ran and how that ended. A source of an Agent the reader
// does not see is only that (`agent` and `name` null; `state` too, but for an Agent that is no more). `profile` and the Engine's `id` of the Routine never
// leave the server with the row (lib/agent-routines.mjs asShown).
export type RoutineSource={profile?:string,id?:string,removed?:boolean,agent:string|null,name:string|null,state:'done'|'running'|'failed'|'not_run'|'paused'|'ended'|'gone'|'not_today'|'webhook'|null,at:string|null,goodAt:string|null};
export type RoutineStarts={state:'unread',older?:true}|{state:'found',sources:RoutineSource[],slept:boolean,ranAt:string|null,ranAs:string|null};
export type LookKinds={state:'found',kinds:{id:string,name:string}[]}|{state:'noApp'|'unread'|'older'|'unreachable'};
export type LookFields={state:'found',fields:{id:string,name:string,type:string,compares:LookFilter['compare'][],options:{id:string,name:string}[]}[]}|{state:'noApp'|'unread'|'older'|'unreachable'};
export type RoutineOptions={repeat:{times:number|null,completed:number},graceMinutes:number|null,catchUp:boolean|null,effort:string|null,toolsets:string[]|null,
 alsoTo:string[],failuresTo:string|null,watchUrl:string|null,after:string[],onEngineDisk:boolean};
// One of the Engine's blueprints (#3707): a ready-made Routine, its slots the form that fills it.
export type RoutineBlueprintField={name:string,type:'time'|'enum'|'text'|'weekdays',label:string,help:string,optional:boolean,default:string,options:string[]};
export type RoutineBlueprint={key:string,title:string,description:string,category:string,fields:RoutineBlueprintField[]};
// A Routine's last result (#1029), read from the Engine when a person asks for it: null when it has not run yet.
export type RoutineLastResult={state:'found',result:{at:string|null,session:string|null,outcome:'text'|'silent'|'empty'|'gone'|'failed'|'running',text:string|null}|null}|{state:'missing'|'refused'|'unreachable'|'failed'|'older'};
// One earlier run of a Routine (#3996): when it started, how long it took, how it ended and the text it answered.
export type RoutineRunSummary={at:string|null,duration:number|null,outcome:'running'|'failed'|'cancelled'|'missed'|'finished',result:string|null,session:string|null,gone?:true};
// `next` reads the runs before these (`before`, in Unix seconds), null when there are none.
export type RoutineRunsRead={state:'found',runs:RoutineRunSummary[],next:number|null}|{state:'missing'|'refused'|'unreachable'|'failed'|'older',runs:null,next:null};
export type RoutineList={state:'found',routines:Routine[]}|{state:'refused'|'unreachable'|'failed',routines:null};
export type RoutineChange={state:'done',routine:Routine}|{state:'missing'|'refused'|'busy'|'unreachable'|'older'|'failed'};
// How marking a conversation's session archived, or not, ended (#674).
export type SessionMark='marked'|'missing'|'refused'|'unreachable';
export type Engine={
 transcribe(audio:{dataUrl:string,mimeType:string}):Promise<Transcription>,
 dictation?():Promise<DictationSettings>,
 read(run:string):Promise<RunState>,
 session(session:string):Promise<SessionRead>,
 markSession?(session:string,archived:boolean):Promise<SessionMark>,
 createAgent(agent:AgentRequest):Promise<CreatedAgent>,
 readAgent(name:string):Promise<FoundAgent>,
 provideAgent(agent:{name:string,instructions:string,mainAgent?:string|null,shared?:{folder:string,skill:string}|null,displayName?:string|null}):Promise<ProvidedAgent>,
 giveProviders?(target:{name:string}&CompanyProviders):Promise<ProvidedAgent>,
 removeAgent(name:string):Promise<RemovedAgent>,
 readKeys?(space:string):Promise<ProviderKeys>,
 models?():Promise<AgentModels>,
 apps?():Promise<ProfileApps>,
 screen?():Promise<ScreenRead>,
 wakeScreen?():Promise<ScreenWake>,
 screenPicture?():Promise<ScreenPicture>,
 // The wake word's listener (#1506): one connection of its own, held while a person's page listens.
 wakeListener?(hears:{heard:(phrase:string)=>void,ended:()=>void}):Promise<WakeListenerOpen>,
};
// An Agent's Screen (#712): its state, who controls it and why a start would be refused; a start; one picture.
export type ScreenState={state:'none'|'asleep'|'awake',control:'agent'|'person',refusal:null|'missing'};
export type ScreenRead={state:'found',screen:ScreenState}|{state:'missing'|'unreachable'};
export type ScreenWake={state:'awake',screen:ScreenState}|{state:'notStarted',reason:'missing'|'failed'}|{state:'missing'|'unreachable'};
// A viewer of an Agent's Screen (#713): who controls it as this viewer sees it, a take refused while another viewer
// holds, a give-back (by force for control nobody holds any more), a live RFB stream on a fresh ticket, and close, which
// gives back what it holds.
export type ScreenControl='agent'|'mine'|'other'|'gone';
export type ScreenViewer={
 control():Promise<ScreenControl>,
 take():Promise<{state:'taken'|'held'|'failed'}>,
 giveBack(options?:{force?:boolean}):Promise<{state:'given'|'failed'}>,
 stream():Promise<WebSocket|null>,
 close():Promise<void>,
};
export type ScreenViewerOpen={state:'open',viewer:ScreenViewer}|{state:'asleep'|'missing'|'unreachable'};
// The wake word's listener (#1506): armed for this connection with the phrase it listens for (empty when the Engine's
// label names the Engine), or refused (unavailable on
// this Engine, owned by another connection, failed); fed the page's 16 kHz mono PCM (false when the Engine refused it,
// null when it did not answer); resumed after a voice conversation; stopped; closed.
export type WakeStart={state:'listening',phrase:string}|{state:'unavailable'|'owned'|'failed'};
export type WakeListener={start():Promise<WakeStart>,feed(pcm:Uint8Array):Promise<boolean|null>,resume():Promise<boolean>,stop():Promise<void>,close():void};
export type WakeListenerOpen={state:'open',listener:WakeListener}|{state:'unreachable'};
export type ScreenPicture={state:'found',type:string,body:Uint8Array}|{state:'asleep'|'withheld'|'failed'|'missing'|'unreachable'};
export type RunEnd='completed'|'failed'|'no_model'|'no_credit'|'key_refused'|'model_missing'|'stopped'|'lost';
export function endOf(run:Pick<RunState,'state'|'reply'|'noModel'|'modelRefused'>):RunEnd|null;
