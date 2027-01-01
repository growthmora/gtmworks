import { createServer } from 'node:http';
import { answerAppSignIns, beginAppSignIn } from './fake-hermes-app-sign-ins.mjs';
import { answerPlugins } from './fake-hermes-plugins.mjs';
import { answerPauses } from './fake-hermes-pauses.mjs';
import { answerWebhooks, makeWebhook, webhookListener } from './fake-hermes-webhooks.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { isSilence, spokenReply } from '../lib/silent-reply.mjs';
import { servedEnvs } from '../lib/served-models.mjs';
import { WebSocketServer } from 'ws';
import { disorderFromEnvironment } from './fake-hermes-disorder.mjs';
import { readFileSync } from 'node:fs';
import { constants, inflateSync } from 'node:zlib';
import { load, dump } from 'js-yaml';
import { archiveRoot, buildTarGz, parseTarGz } from '../lib/tar-gz.mjs';
import { noteRoute } from './engine-routes.mjs';
import { disabledToolsets, managedPlatforms, managedToolsets } from '../lib/agent-toolsets.mjs';
import { sharedSkillNames } from '../lib/shared-skills.mjs';
import { agentVoice } from '../lib/engine/speech.mjs';
import { ownProfile } from '../lib/engine/skills.mjs';
import { everyAgentTools, mainAgentTools } from '../lib/engine/plan-board-tools.mjs';
import { chatSocket, labelsOf } from './fake-hermes-socket.mjs';
import { askedBy, isWhiteboardTool, whiteboardTool } from './fake-whiteboards.mjs';
import { questionTool } from './fake-questions.mjs';
import { outsideAssistantOf } from '../lib/outside-assistant-mark.mjs';
import { walkTip } from './fake-hermes-socket/sessions.mjs';
import { vaultCall } from './fake-hermes-socket/vault.mjs';
import { originOf, readLaneClock } from './lane.mjs';
// The pinned Engine's Kanban wake text (locales/en.yaml gateway.kanban.wake, gateway/kanban_watchers_notifier.py build_wake_text).
const kanbanWakeStatus={completed:'completed',crashed:'crashed (worker exited); dispatcher will retry',blocked:'blocked; needs attention',
 // The last failure of a Task told with the one that gave it up, in the Engine's own order (_WAKE_KINDS).
 gaveUp:'gave up (retries exhausted), crashed (worker exited); dispatcher will retry'};
export const kanbanWake=(task,kind,summary)=>`[kanban] Task ${task.id} ${kanbanWakeStatus[kind]??kind}.\nTitle: ${task.title}\nAssignee: @${task.assignee}\nBoard: default\n\nCheck the result or decide the next step.${summary?`\nResult: ${summary}`:''}\n\nThis is an automatic task-status notification, not a request to decompose the task again. Inspect the current board before creating follow-up tasks; do not recreate tasks or graphs that already exist.`;
// The same news as a private Conversation's session gets it, from the chat socket's own poller (tui_gateway/session_notifications.py
// _format_kanban_event_text; docs/engine-probes/ask-a-colleague.md): other words, and no mark on the row.
const kanbanToldEnd={completed:(task,summary)=>`done — ${task.title}${summary?`\n${summary}`:''}`,crashed:()=>'worker crashed (pid gone); dispatcher will retry',blocked:(_task,summary)=>`blocked${summary?`: ${summary}`:''}`};
export const kanbanTold=(task,kind,summary)=>`${{completed:'✔',crashed:'✖',blocked:'⏸'}[kind]} [default] @${task.assignee} Kanban ${task.id} ${kanbanToldEnd[kind](task,summary)}`;
// #422: the pinned release's line for a Run on an Engine with no model provider (api_server_runs.py, the provider-auth
// failure's user_text around AuthError no_provider_configured in hermes_cli/auth.py).
export const noProviderError='⚠️ Provider authentication failed: Hermes is not connected to any AI provider yet. Run `hermes model` to pick one, type `/login` in chat, or add a key with `hermes auth add <provider>`. (Advanced: put an API key such as OPENROUTER_API_KEY in /opt/data/.env.)';
// A Run that failed before its turn began names that failure in its record with this plain line only
// (gateway/run_turn_runner.py _resolution_failure_reply, locales/en.yaml gateway.errors.no_credentials): the cause's own
// words ride on the run.failed event's error alone, which is where gtmworks reads no_provider_configured (#1101).
export const noProviderCopy='⚠️ I couldn\'t connect to the AI model service, so this message wasn\'t processed. Use /login to sign in again, or /model to pick a different model. If it keeps failing, run `hermes doctor` on the host.';
// #4397: the same end when every account the Agent could use lost its sign-in (hermes_cli/runtime_provider.py
// _NO_ANTHROPIC_CREDENTIALS_MSG): the record holds the plain line above, and only the event names the cause.
export const noCredentialsError='⚠️ Provider authentication failed: No Anthropic credentials found. Run \'hermes auth add anthropic\' to sign in, or set ANTHROPIC_TOKEN / ANTHROPIC_API_KEY.';
// #457: the pinned release's lines for a Run whose model call cannot succeed on a retry, in the Run record's output
// (agent/turn_failure_copy.py, agent/turn_recovery.py). A failed Run carries no error code, only that English text.
export const creditExhaustedError='Billing or credits exhausted: HTTP 400: Your credit balance is too low to access the Anthropic API. Add credits in the Anthropic Console, then retry.';
export const apiKeyRefusedError='Anthropic rejected your API key, so the model can\'t be reached. Add a new key with `hermes auth add anthropic`, or sign in again.';
export const signInRefusedError='Anthropic rejected your sign-in, so the model can\'t be reached. Sign in again with `hermes login`.';
export const modelMissingError='Model \'claude-fable\' isn\'t available on Anthropic. Pick another model with `hermes model`.';
// #2103, the issue's own Engine log: a ChatGPT account refusing a model its subscription cannot use, with the code the
// Engine's error surface names (agent/error_classifier.py model_entitlement).
export const modelEntitlementError='The \'anthropic/claude-opus-4.6\' model is not supported when using Codex with a ChatGPT account.';
// #642, measured on the pinned release with a ChatGPT account answering HTTP 429 usage_limit_reached (resets_in_seconds
// 435483): the first Run's exhausted copy (agent/turn_failure_copy.py exhausted_copy, with turn_recovery.py
// _stamp_limit_reset's last line), and every later Run's, which the Engine answers without a model call once the account
// is marked exhausted (gateway/run.py _rate_limit_reply, locales/en.yaml gateway.errors.usage_limit_resets).
export const usageLimitFirstError='ChatGPT or Codex Subscription rate-limited every one of 3 attempts — its usage limit resets in ~121h. Send /retry after that, or switch models with /model. To avoid this in future, add a backup provider with `hermes fallback add`.\n\nProvider said: HTTP 429: The usage limit has been reached\n\nLimit resets at 19:24 (in 120h 58m).';
export const usageLimitError='⏱️ The AI model service\'s usage limit is reached; it resets in ~121h. Use /retry after that, or /model to switch models.';
export const failedRunText='Something else went wrong while the model was answering.';
// #1056: the main Agent's profile, `co-<company id>` (lib/agent-toolsets.mjs), the one profile the bundled plugin offers its
// tool on, as the product's plugin registers it.
const MAIN_PROFILE=/^co-[0-9a-f]{32}$/;
/** @param {any} settings @param {string} name */
// The read routes the plugin's batch route answers (gtmworks-plugin/profile_reads.py ALLOWED), as a path with its query.
// How long the plugin gives each route of a batch, as the plugin has it (gtmworks-plugin/profile_reads.py SECONDS).
const pluginRouteSeconds=Number(/^SECONDS\s*=\s*([0-9.]+)/m.exec(readFileSync('lib/engine/gtmworks-plugin/profile_reads.py','utf8'))?.[1]);
if(!(pluginRouteSeconds>0)) throw new Error('profile_reads.py: SECONDS is no longer a number the fake Engine can read');
// How many routes the plugin asks of the Engine's own application at once, across every batch (profile_reads.py LIMIT).
const pluginRouteLimit=Number(/^LIMIT\s*=\s*([0-9]+)/m.exec(readFileSync('lib/engine/gtmworks-plugin/profile_reads.py','utf8'))?.[1]);
if(!(pluginRouteLimit>0)) throw new Error('profile_reads.py: LIMIT is no longer a number the fake Engine can read');
// The plugin's one gate of each fake Engine (#3216): while `batchedCost` is set, each route of every batch holds one of
// pluginRouteLimit places for its answer and that many milliseconds more, as the Engine's own route work holds the plugin's
// places in its one Python process (a profile's model options took about 70 ms there, #2478). The batches asked together
// then wait on each other as they do on an Engine: the routes run in the order they were asked, at most LIMIT at once, the
// toolset pickers' own reads (profile_reads.py LAST, #4443) only while no other waits.
/** @type {WeakMap<object,{open:number,waiting:(()=>void)[],last:(()=>void)[]}>} */
const pluginGates=new WeakMap();
// The id the fake Engine gives a stored row that has none of its own (#3301), the same on every read of it.
const rowUids=new WeakMap(); let rowUidCount=0;
/** All a profile's session list is made of, as one text. @param {any} settings @param {string} profile */
const storeOf=(settings,profile)=>JSON.stringify([[...settings.sessions].filter(([,session])=>session.profile===profile),settings.runs.filter((/** @type {any} */ run)=>(run.profile||'default')===profile).map((/** @type {any} */ run)=>[run.session,run.created]),
 [...settings.sessionTitles],[...settings.archivedSessions],[...settings.listSkips]]);
// The pinned Engine's display read of a row that holds its compaction summary (#4624, hermes_cli/web_routers/sessions.py
// _project_for_display, agent/context_compressor.py _strip_context_summary_handoff_message): a summary alone is hidden; one
// folded into a message it carried keeps its stored words in `content`, and answers the message's own in `display_content`
// with no `display_kind`. A row a person wrote is a summary only by the Engine's whole opening. gtmworks's plugin gives a
// carried row its own kind back (gtmworks-plugin/session_reads.py shown).
const summaryStart=/^\s*\[CONTEXT COMPACTION — REFERENCE ONLY\] Earlier turns were compacted/;
const summaryEnd='--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---';
const restated='[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet. Continue it; do not start over.]';
const summaryBelow='[END OF PRIOR CONTEXT — COMPACTION SUMMARY BELOW]';
const shownRow=(/** @type {any} */ message)=>{
 const text=typeof message?.content==='string'?message.content:'';
 const [before,after]=text.split(summaryBelow);
 if(!summaryStart.test(after??text)) return message;
 const live=after!==undefined?before.trim().replace('[PRIOR CONTEXT — for reference only; not a new message]','').trimStart():(text.split(summaryEnd)[1]??'').trimStart();
 const {display_kind:kind,...rest}=message;
 return live?{...rest,display_content:live,...(kind&&kind!=='hidden'?{display_kind:kind}:{})}:{...rest,display_kind:kind||'hidden'};
};
const uidOf=(/** @type {object} */ message)=>{ if(!rowUids.has(message)) rowUids.set(message,`fake-row-${++rowUidCount}`); return rowUids.get(message); };
/** @template T @param {object} settings @param {string} path @param {()=>Promise<T>} work @returns {Promise<T>} */
const pluginTurn=async(settings,path,work)=>{
 let gate=pluginGates.get(settings); if(!gate) { gate={open:0,waiting:[],last:[]}; pluginGates.set(settings,gate); }
 const held=gate;
 if(held.open>=pluginRouteLimit) await new Promise(resolve=>held[/^\/api\/tools\/toolsets\/[a-z_]+\/config/.test(path)?'last':'waiting'].push(()=>resolve(undefined)));
 else held.open++;
 try { return await work(); }
 finally { const next=held.waiting.shift()??held.last.shift(); if(next) next(); else held.open--; }
};
const batchableProfile='profile=[a-z0-9][a-z0-9_-]{0,63}';
const batchableRead=new RegExp(`^/api/(?:config(?:/schema)?(?:\\?${batchableProfile}(?:&include_defaults=false)?)?|config/defaults|(?:env|model/(?:options|moa)|tools/toolsets/(?:image_gen|video_gen|web)/config|providers/oauth|credentials/pool|mcp/catalog|skills|learning/graph|cron/jobs)(?:\\?${batchableProfile})?|profiles|analytics/usage\\?${batchableProfile}&days=(?:7|30|90)|plugins/gtmworks/routine-week\\?${batchableProfile}&since=\\d{1,11}|plugins/gtmworks/usage-(?:sessions\\?${batchableProfile}&days=(?:7|30|90)|outcomes\\?${batchableProfile})|skills/content\\?${batchableProfile}&name=[a-z0-9][a-z0-9_.-]{0,63}|plugins/gtmworks/(?:subscription-accounts|account-states|side-job-refusals)(?:\\?${batchableProfile})?|env/reveal\\?${batchableProfile}&key=(?:${servedEnvs().join('|')}))$`);
// The credential pool a profile reads: the root's, its own entries in place of the root's, and its ANTHROPIC_API_KEY last.
const poolOf=(/** @type {any} */ settings,/** @type {string} */ named)=>{
 const pool={...settings.defaultPool,...(named!=='default'?settings.profilePools.get(named):null)};
 const env=(named==='default'?settings.defaultEnv:settings.profiles.get(named)?.env)||{};
 if(env.ANTHROPIC_API_KEY) pool.anthropic=[...pool.anthropic||[],{id:'envkey',label:'ANTHROPIC_API_KEY',auth_type:'api_key',source:'env:ANTHROPIC_API_KEY',priority:(pool.anthropic||[]).length,access_token:env.ANTHROPIC_API_KEY}];
 return pool;
};
// Whether an Agent's words may name a file, as gtmworks-plugin/session_reads.py names_file says it.
const namesFile=(/** @type {unknown} */ words)=>/media:|\/work\/|\/cache\/generated\/|<(?:img|video|audio)|\]\((?![ \t<]*https?:)/i.test(typeof words==='string'?words:JSON.stringify(words??''));
const pluginLoaded=(settings,name)=>settings.bundledPlugin===true||settings.pluginsLoaded.has(name);
// The ChatGPT token's profile claim, built from parts so the provider-host guard (#266) reads no real host in tests.
const codexProfileClaim='https://'+['api','openai','com'].join('.')+'/profile';
// #1384: the three Plan card tools the plugin registers on every profile it loads on, the main Agent's among them.
// #1385: the cover image an AI act's Run hands: a 1×1 PNG.
const planCover='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
/** @param {any} settings @param {string} name */
// Whether the plugin the Engine runs is an earlier one without this route (#4491), as the pinned Engine answers for one:
// 404 `{"detail":"Not Found"}` on the dashboard, for a path and for a method alike, and `404: Not Found` on the gateway.
const lacksRoute=(settings,method,path,which='lacks')=>!!settings.earlierPlugin?.[which]?.some((/** @type {string} */ one)=>{
 const [only,at]=one.startsWith('/')?[null,one]:one.split(' ');
 return (only===null||only===method)&&new RegExp(`^${at.replace(/\{[a-z]+\}/g,'[^/]+')}$`).test(path);
});
const pluginRoot='/api/plugins/gtmworks';
// The plugin's own routes, read from its source as the Engine reads them, for the Engine's /openapi.json.
const pluginRoutes=()=>[...readFileSync('lib/engine/gtmworks-plugin/dashboard/plugin_api.py','utf8').matchAll(/^@router\.(get|post|put|delete)\("([^"]+)"\)/gm)].map(([,method,path])=>({method,path}));
const pluginToolOffered=(settings,name)=>pluginLoaded(settings,name)&&MAIN_PROFILE.test(name);
/** @param {any} settings @param {string} name */
const pluginDescription=(settings,name)=>settings.earlierPlugin?`gtmworks: the plugin of an earlier release. Revision ${settings.earlierPlugin.revision}.`:settings.bundledPlugin===true?settings.bundledPluginDescription:settings.pluginsLoaded.get(name);
// #712: one grab of a Screen, as the pinned Engine's display.thumbnail sends it (tools/bot_desktop/thumbnail.py: a JPEG
// data URL): a 16 by 10 JPEG whose comment names the grab, so every grab is a picture of its own.
const screenJpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAKABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDGooor6Q8w/9k=','base64');
/** @param {string} viewer */
// The kind of one request to the fake Engine (#762): a Run's start, read, events or other control, a session read,
// memory, a soul, skills, apps (MCP), or other.
/** @param {string} method @param {string} url */
export function requestKind(method,url) {
 const path=url.split('?')[0].replace(/^\/p\/[^/]+/,'');
 if(path==='/v1/runs'&&method==='POST') return 'runStart';
 if(/^\/v1\/runs\/[^/]+\/events$/.test(path)) return 'runEvents';
 if(/^\/v1\/runs\/[^/]+$/.test(path)&&method==='GET') return 'runRead';
 if(path.startsWith('/v1/runs')) return 'runControl';
 if(path.startsWith('/api/sessions')) return 'session';
 if(path.startsWith('/api/memory')||path.startsWith('/api/learning')) return 'memory';
 if(/^\/api\/profiles\/[^/]+\/soul$/.test(path)) return 'soul';
 if(path.startsWith('/api/skills')) return 'skills';
 if(path.startsWith('/api/mcp')) return 'apps';
 return 'other';
}
// Whether one request to the management listener (a `managed` or `managementRequests` record, or a `managedDelay`'s method
// and path) reads the Engine and changes nothing (#3688): a GET, or the one POST gtmworks's plugin answers many read routes
// in (#2478, gtmworks-plugin/profile_reads.py), matched on its exact path with or without a query. The board's background
// batch is such a POST, and lands in a test's window or not (#3684): a spec that counts what was changed on the Engine
// counts what this says is no read. `isEngineReadBatch` is that POST alone, for a test that counts the Engine's other calls.
/** @param {{method?:string,path?:string}} request */
export const isEngineReadBatch=({method,path})=>method==='POST'&&/^\/api\/plugins\/gtmworks\/reads(\?|$)/.test(String(path));
/** @param {{method?:string,path?:string}} request */
export const isEngineRead=request=>request.method==='GET'||isEngineReadBatch(request);
export const viewerHash=viewer=>createHash('sha256').update(viewer).digest('hex').slice(0,12);
/** @param {number} grab */
export function screenFrame(grab) {
 const note=Buffer.from(`grab ${grab}`);
 return Buffer.concat([screenJpeg.subarray(0,2),Buffer.from([0xff,0xfe,0,note.length+2]),note,screenJpeg.subarray(2)]);
}
// The pinned release's Kanban board (spec #831; hermes_cli/kanban_workflow.py DEFAULT_WORKFLOW, hermes_cli/kanban_db.py
// Task): its statuses in column order, and its tasks as the Task dataclass holds them. A test puts a task on it with
// `task(fields)` (an id `t_` and eight hex digits, as _new_task_id makes), links a child to the parent it waits for with
// `link`, and comments with `comment`; `board()` is GET /board's answer. Each change is a row of its append-only
// `events` (kanban_db.py task_events: an id, the task, its Run, its kind and payload), which the board's event socket
// tails and GET /tasks/{id} lists; a test moves a task to another status with `move`, as a worker or another person
// would, records any other change with `event`, and gives a task its Runs with `run` (the Run dataclass). A Card whole
// is `detail(id)`, GET /tasks/{id}'s answer.
// A Card an Agent made in a Run with kanban_create (#844) subscribes the Run's session (`subscribe`, the Engine's
// _maybe_auto_subscribe): once the Card is done, `told` is given the task, that session and its summary, as the Engine's
// notifier wakes the session that made it (docs/engine-probes/kanban-board.md, section 5).
// The Engine's own workflow (hermes_cli/kanban_workflow.py DEFAULT_WORKFLOW, #2154): the board columns in their order with
// their labels, icons and drag targets, and the manual move allow-list. GET /workflow answers it; a test may change it.
const defaultKanbanWorkflow=()=>({
 columns:[
  {key:'triage',label:'Triage',icon:'◇',drag_target:true},
  {key:'todo',label:'Todo',icon:'◻',drag_target:true},
  {key:'scheduled',label:'Scheduled',icon:'⏱',drag_target:false},
  {key:'ready',label:'Ready',icon:'▶',drag_target:true},
  {key:'running',label:'Running',icon:'●',drag_target:false},
  {key:'blocked',label:'Blocked',icon:'⊘',drag_target:true},
  {key:'review',label:'Review',icon:'◎',drag_target:false},
  {key:'done',label:'Done',icon:'✓',drag_target:true},
 ],
 manual:{
  triage:['todo','ready'],
  todo:['triage','scheduled','ready'],
  scheduled:['triage','todo','ready'],
  ready:['triage','todo','scheduled','blocked','review','done'],
  running:['triage','todo','scheduled','ready','blocked','review','done'],
  blocked:['triage','todo','scheduled','ready','done'],
  review:['triage','todo','ready','done'],
  done:['triage','todo','ready'],
  archived:['triage','todo','ready'],
 },
 archived:'archived',
});
function kanbanState(slug='default') {
 const workflow=defaultKanbanWorkflow();
 const tasks=/** @type {any[]} */([]);
 const links=/** @type {{parent_id:string,child_id:string}[]} */([]);
 const comments=/** @type {{id:number,task_id:string,author:string,body:string,created_at:number}[]} */([]);
 const events=/** @type {{id:number,task_id:string,run_id:number|null,kind:string,payload:any,created_at:number}[]} */([]);
 const runs=/** @type {any[]} */([]);
 // A person's file on a Card (#843; kanban_db.py task_attachments): its row, and its bytes as the Engine keeps them under
 // `/opt/data/kanban/attachments/<task>/<name>` (attachments_root), which `stored_path` names.
 const attachments=/** @type {{id:number,task_id:string,filename:string,stored_path:string,content_type:string|null,size:number,uploaded_by:string|null,created_at:number,body:Uint8Array}[]} */([]);
 let clock=Math.floor(Date.now()/1000);
 // The Engine's rows are numbered by a sequence, not by how many rows are left: a delete takes rows out and the next one never reuses a number (#2161).
 const next={event:0,comment:0,run:0,attachment:0};
 /** @param {string} task @param {string} kind @param {any} [payload] @param {number|null} [run] */
 const event=(task,kind,payload=null,run=null)=>{ events.push({id:++next.event,task_id:task,run_id:run,kind,payload,created_at:++clock}); };
 const summaryOf=id=>runs.filter(run=>run.task_id===id&&run.summary).at(-1)?.summary??tasks.find(task=>task.id===id)?.latest_summary??null;
 /** Whether the Task's open Run is a reviewer's: its claim came from `review` (_retry_status_for_run). @param {string} id @param {any} open */
 const ofReviewer=(id,open)=>Boolean(open)&&events.some(row=>row.task_id===id&&row.kind==='claimed'&&row.run_id===open.id&&row.payload?.source_status==='review');
 const subscriptions=/** @type {Map<string,string>} */(new Map());
 return {slug,tasks,links,comments,events,event,runs,attachments,workflow,next,
  // The Engine's Kanban orchestration (#2163; plugin_api.py get_orchestration_settings and set_orchestration_settings):
  // the explicit profile names, the two switches, the active profile an unset one resolves to, and every write asked,
  // whose fields alone are written. `defaultProfile` is the root profile's own description, as PATCH /profiles/default
  // and describe-auto would write it.
  orchestration:{orchestrator_profile:'',default_assignee:'',auto_decompose:true,auto_promote_children:true,active_profile:'default'},
  orchestrationWrites:/** @type {Record<string,unknown>[]} */([]),
  defaultProfile:{description:'',description_auto:true},
  // The Engine's one cap for a Card's file, the dashboard's, the tools' and the CLI's (KANBAN_ATTACHMENT_MAX_BYTES).
  attachmentLimit:25*1024*1024,
  /** A file on a Card, as the dashboard's upload stores it (upload_task_attachment). @param {string} task @param {{filename:string,body:string|Uint8Array,content_type?:string|null,uploaded_by?:string|null}} file */
  attach(task,{filename,body,content_type=null,uploaded_by='hermes'}) {
   const bytes=typeof body==='string'?new TextEncoder().encode(body):body;
   const row={id:++next.attachment,task_id:task,filename,stored_path:`/opt/data/kanban/attachments/${task}/${filename}`,content_type,size:bytes.byteLength,uploaded_by,created_at:++clock,body:bytes};
   attachments.push(row);
   event(task,'attached',{filename,size:row.size,by:uploaded_by});
   return row;
  },
  told:/** @type {((task:any,session:string,summary:string|null)=>void)|null} */(null),
  /** @param {string} id @param {string} session */
  subscribe(id,session) { subscriptions.set(id,session); },
  /** @param {string} id @param {string} status */
  move(id,status) {
   const task=tasks.find(found=>found.id===id); if(!task) return;
   task.status=status; if(status==='done') Object.assign(task,{completed_at:++clock,block_kind:null,block_recurrences:0});
   event(id,'status',{status});
   if(status==='done'&&subscriptions.has(id)) this.told?.(task,/** @type {string} */(subscriptions.get(id)),summaryOf(id));
  },
  // An Agent's kanban_block from its open Run (#1883; kanban_db.py block_task and _route_block): the Run ends `blocked`
  // with the reason as its summary, and a block of the same kind as the last one (an unblock between) counts again; at
  // BLOCK_RECURRENCE_LIMIT (2) the Card goes to `triage` for a human with `block_loop_detected`, else to `blocked`.
  // `block_kind` and `block_recurrences` survive an unblock; only completing the Card clears them.
  /** @param {string} id @param {{reason:string,kind?:string|null}} block */
  block(id,{reason,kind=null}) {
   const task=tasks.find(found=>found.id===id); if(!task) return;
   const recurrences=task.block_kind===kind&&task.block_recurrences>0?task.block_recurrences+1:1;
   const loop=recurrences>=2;
   const open=runs.find(run=>run.task_id===id&&run.ended_at==null)??this.run(id,{profile:task.assignee});
   Object.assign(open,{status:'blocked',outcome:'blocked',summary:reason,ended_at:++clock});
   Object.assign(task,{status:loop?'triage':'blocked',block_kind:kind,block_recurrences:recurrences,claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null});
   event(id,loop?'block_loop_detected':'blocked',{reason,kind,recurrences,source_status:'running',...loop?{limit:2}:{}},open.id);
  },
  /** @param {Record<string,any>} fields */
  task(fields) {
   const at=++clock;
   const task={id:`t_${randomUUID().replaceAll('-','').slice(0,8)}`,title:'',body:null,assignee:null,status:fields.assignee?'ready':'todo',priority:0,created_by:'hermes',
    created_at:at,started_at:null,completed_at:null,workspace_kind:'scratch',workspace_path:null,claim_lock:null,claim_expires:null,tenant:null,branch_name:null,
    project_id:null,result:null,idempotency_key:null,consecutive_failures:0,worker_pid:null,last_failure_error:null,max_runtime_seconds:null,
    last_heartbeat_at:null,current_run_id:null,workflow_template_id:null,current_step_key:null,skills:null,model_override:null,provider_override:null,
    reasoning_effort:null,max_retries:null,goal_mode:false,goal_max_turns:null,session_id:null,block_kind:null,block_recurrences:0,completion_contract:null,...fields};
   if(task.status==='done'&&task.completed_at==null) task.completed_at=at;
   tasks.push(task);
   event(task.id,'created',{assignee:task.assignee,status:task.status});
   return task;
  },
  /** @param {string} task @param {Record<string,any>} fields */
  run(task,fields={}) {
   const run={id:++next.run,task_id:task,profile:null,step_key:null,status:'running',claim_lock:null,claim_expires:null,worker_pid:null,max_runtime_seconds:null,
    last_heartbeat_at:null,started_at:++clock,ended_at:null,outcome:null,summary:null,metadata:null,error:null,...fields};
   runs.push(run);
   return run;
  },
  // GET /tasks/{id} (get_task): the task with its full latest summary, its comments, events, attachments, links (each
  // linked task's id, title and status), its children's results and its Runs; null for a task that is not there.
  /** @param {string} id */
  detail(id) {
   const task=tasks.find(found=>found.id===id);
   if(!task) return null;
   const parents=links.filter(link=>link.child_id===id).map(link=>link.parent_id).sort();
   const children=links.filter(link=>link.parent_id===id).map(link=>link.child_id).sort();
   const linked=[...new Set([...parents,...children])].map(other=>tasks.find(found=>found.id===other)).filter(Boolean);
   return {task:{...task,latest_summary:summaryOf(id),current_run_started_at:runs.find(run=>run.id===task.current_run_id)?.started_at??null},
    comments:comments.filter(comment=>comment.task_id===id),events:events.filter(event=>event.task_id===id),attachments:attachments.filter(row=>row.task_id===id).map(({body:_,...row})=>row),
    links:{parents,children},link_tasks:linked.map(other=>({id:other.id,title:other.title,status:other.status})),
    child_results:children.map(child=>tasks.find(found=>found.id===child)).filter(Boolean).map(child=>({id:child.id,title:child.title,status:child.status,latest_summary:summaryOf(child.id),result:child.result})),
    runs:runs.filter(run=>run.task_id===id)};
  },
  /** @param {string} parent @param {string} child */
  link(parent,child) { links.push({parent_id:parent,child_id:child}); },
  // PATCH /tasks/{id} with a status (#842; plugin_api.py _patch_status, kanban_db.py archive_task, complete_task and
  // _set_status_direct): `archived` closes an open Run as `reclaimed` (the Engine stops its worker) and frees every Card
  // that waited for it; a move back from the archive is to triage, todo or ready (kanban_workflow.py ARCHIVED), and
  // re-gates the Cards that wait for it; `done` completes a ready, running, blocked or review Card with its summary.
  // A person's move (#838): `ready` from `blocked` or `scheduled` lets the Card go on (unblock_task, the failure counter
  // starting again), `scheduled` parks it from todo, ready, running or blocked where the dispatcher does not start it
  // (schedule_task, an open Run ending `scheduled`), and `running` is the dispatcher's alone.
  // A person's drop (#837): leaving `review` for `ready` or `todo` reopens it to its implementer (reopen_review_task), a
  // Card goes back to `todo` rather than `ready` while a Card it waits for is open, and `blocked` or `review` are taken
  // only from `ready` or `running`; a refusal for an open parent names it, as the Engine's does.
  // Answers null when done, or the Engine's refusal. `delete` is DELETE /tasks/{id}, which only a Task's delete for good asks (#2161).
  /** @param {string} id @param {string} status @param {{summary?:string|null,result?:string|null}} [fields] @returns {{code:number,detail:string}|null} */
  status(id,status,{summary=null,result=null}={}) {
   const task=tasks.find(found=>found.id===id);
   const satisfied=other=>links.filter(link=>link.child_id===other).every(link=>['done','archived'].includes(tasks.find(found=>found.id===link.parent_id)?.status));
   const refused=detail=>({code:409,detail});
   const open=runs.find(run=>run.task_id===id&&run.ended_at==null);
   const children=links.filter(link=>link.parent_id===id).map(link=>tasks.find(found=>found.id===link.child_id)).filter(Boolean);
   if(!task) return {code:404,detail:`task ${id} not found`};
   if(status==='running') return {code:400,detail:'running is set by the dispatcher'};
   const landing=satisfied(id)?'ready':'todo';
   if(status==='ready'&&['blocked','scheduled'].includes(task.status)) {
    // One whose reviewing Agent failed goes back to `review`, where it left off (_resume_status_from_events).
    const last=events.filter(row=>row.task_id===id&&['blocked','gave_up','unblocked','changes_requested','review_reopened','status','reclaimed','crashed'].includes(row.kind)).at(-1)?.payload;
    const resume=task.status==='blocked'&&[last?.resume_status,last?.retry_status,last?.source_status].includes('review')?'review':'ready';
    const lands=landing==='ready'?resume:landing;
    Object.assign(task,{status:lands,current_run_id:null,consecutive_failures:0,last_failure_error:null});
    event(id,'unblocked',lands==='ready'&&resume==='ready'?null:{status:lands,resume_status:resume});
    return null;
   }
   // A review sent back (#839) or dropped out of review (#837; reopen_review_task): `ready` or `todo` from `review` goes
   // back to the implementer the latest review_requested names, as review_reopened, landing in `todo` while a Card it
   // waits for is open.
   if((status==='ready'||status==='todo')&&task.status==='review') {
    const implementer=events.filter(row=>row.task_id===id&&row.kind==='review_requested').at(-1)?.payload?.implementer??null;
    Object.assign(task,{status:landing,current_run_id:null,claim_lock:null,claim_expires:null,worker_pid:null,...implementer?{assignee:implementer}:{}});
    event(id,'review_reopened',implementer?{status:landing,implementer}:landing==='ready'?null:{status:landing});
    return null;
   }
   if(status==='blocked'||status==='review') {
    if(!['ready','running'].includes(task.status)||status==='review'&&!satisfied(id)) return refused(`status transition to '${status}' not valid from current state`);
    if(open) Object.assign(open,{status:'done',outcome:status==='blocked'?'blocked':'review_requested',ended_at:++clock});
    Object.assign(task,{status,claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null});
    event(id,status==='blocked'?'blocked':'review_requested',null,open?.id??null);
    return null;
   }
   if(status==='scheduled') {
    if(!['todo','ready','running','blocked'].includes(task.status)) return refused(`status transition to 'scheduled' not valid from current state`);
    if(open) Object.assign(open,{status:'scheduled',outcome:'scheduled',ended_at:++clock});
    Object.assign(task,{status:'scheduled',claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null});
    event(id,'scheduled',{reason:null},open?.id??null);
    return null;
   }
   if(status==='archived') {
    if(task.status==='archived') return refused(`status transition to 'archived' not valid from current state`);
    if(open) Object.assign(open,{status:'reclaimed',outcome:'reclaimed',summary:'task archived with run still active',ended_at:++clock});
    Object.assign(task,{status:'archived',claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null});
    event(id,'archived',null,open?.id??null);
   } else if(['triage','todo','ready'].includes(status)) {
    // `ready` of a reviewer's open Run ends it and lands in `review`, or `todo` while a Card it waits for is open, still a
    // 200 (_retry_status_for_run, #4852).
    const turnedBack=status==='ready'&&task.status==='running'&&ofReviewer(id,open);
    const lands=turnedBack?(satisfied(id)?'review':'todo'):status;
    if(lands==='ready'&&!satisfied(id)) return refused(`Cannot move to 'ready': blocked by parent(s) not done`);
    if(open) Object.assign(open,{status:'reclaimed',outcome:'reclaimed',summary:`status changed to ${lands} (dashboard/direct)`,ended_at:++clock});
    const reopened=['done','archived'].includes(task.status);
    Object.assign(task,{status:lands,claim_lock:null,claim_expires:null,worker_pid:null,...open?{current_run_id:null}:{}});
    event(id,'status',{status:lands,requested_status:status},open?.id??null);
    if(reopened) for(const child of children) if(['ready','review','running','done'].includes(child.status)) { child.status='todo'; event(child.id,'status',{status:'todo'}); }
   } else if(status==='done') {
    if(!satisfied(id)) return refused(`cannot move ${id} to 'done': unsatisfied parent dependencies; complete the parents first (done or archived)`);
    if(!['ready','running','blocked','review'].includes(task.status)) return refused(`status transition to 'done' not valid from current state`);
    if(task.status!=='review'&&!summary?.trim()&&!result?.trim()&&!task.result?.trim()) return {code:400,detail:'completion needs a summary or a result'};
    const closing=open??this.run(id,{status:'done',profile:task.assignee});
    Object.assign(closing,{status:'done',outcome:'completed',summary:summary??result,ended_at:++clock});
    Object.assign(task,{status:'done',result,completed_at:clock,claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null,block_kind:null,block_recurrences:0});
    event(id,'completed',null,closing.id);
   } else return {code:400,detail:`unknown status: ${status}`};
   // Cards that waited for this one go on once it is done or archived (recompute_ready).
   for(const child of children) if(child.status==='todo'&&satisfied(child.id)) { child.status='ready'; event(child.id,'promoted',null); }
   return null;
  },
  // POST /tasks/bulk (#2160; plugin_api.py bulk_update, _bulk_apply_one): one patch applied to every id, each on its own, so a
  // refusal on one never stops the rest. The archive, then the status, the Agent (`reclaim_first` stops a running Task's Run
  // before it changes hands; otherwise a Task under a claim is refused) and the priority, each refusal recorded as that id's
  // `error` and its `ok` false; an empty `ids` is a 400 and an id the Engine does not hold is `not found`. `bulks` keeps
  // every body asked, in order.
  /** @type {Record<string,any>[]} */
  bulks:[],
  /** @param {Record<string,any>} body @returns {{id:string,ok:boolean,error?:string}[]} */
  bulk(body) {
   this.bulks.push(body);
   return (/** @type {string[]} */(body.ids)).map(id=>{
    const entry=/** @type {{id:string,ok:boolean,error?:string}} */({id,ok:true});
    const task=tasks.find(found=>found.id===id);
    if(!task) return Object.assign(entry,{ok:false,error:'not found'});
    const fail=(/** @type {string} */ error)=>Object.assign(entry,{ok:false,error});
    if(body.archive===true) { const refused=this.status(id,'archived'); if(refused) fail('archive refused'); }
    if(typeof body.status==='string'&&body.archive!==true) {
     if(body.status==='running') return fail("Cannot set status to 'running' directly; use the dispatcher/claim path");
     const refused=this.status(id,body.status,{summary:body.summary??null,result:body.result??null});
     if(refused) fail(refused.code===400?`unknown status '${body.status}'`:refused.detail);
    }
    if(typeof body.assignee==='string') {
     if(body.reclaim_first===true) this.reclaim(id,'reassign');
     if(task.claim_lock&&task.status==='running') fail(`cannot reassign ${id}: currently running (claimed). Wait for completion or reclaim the stale lock first.`);
     else { if(task.assignee!==(body.assignee||null)) Object.assign(task,{consecutive_failures:0,last_failure_error:null}); task.assignee=body.assignee||null; event(id,'assigned',{assignee:task.assignee}); }
    }
    if(Number.isSafeInteger(body.priority)) { task.priority=body.priority; event(id,'reprioritized',{priority:task.priority}); }
    return entry;
   });
  },
  // DELETE /tasks/{id} (#2161; kanban_db.py delete_task and _delete_task_relations): the task and every row that names it, its
  // links, comments, events, Runs and files, go in one step, then the Cards that waited for it are promoted (recompute_ready).
  // Every id asked is kept in `deleted`, in order, so a test sees what the Engine was asked to delete.
  deleted:/** @type {string[]} */([]),
  /** @param {string} id */
  delete(id) {
   const at=tasks.findIndex(found=>found.id===id); if(at<0) return false;
   tasks.splice(at,1); this.deleted.push(id);
   for(const rows of /** @type {{task_id?:string,parent_id?:string,child_id?:string}[][]} */([comments,events,runs,attachments])) for(let index=rows.length-1;index>=0;index--) if(rows[index].task_id===id) rows.splice(index,1);
   for(let index=links.length-1;index>=0;index--) if(links[index].parent_id===id||links[index].child_id===id) links.splice(index,1);
   this.recompute();
   return true;
  },
  // recompute_ready: a `todo` Card whose parents are all done or archived is `ready`.
  recompute() {
   for(const task of tasks.filter(found=>found.status==='todo')) {
    const parents=links.filter(link=>link.child_id===task.id).map(link=>tasks.find(found=>found.id===link.parent_id));
    if(parents.every(parent=>parent&&['done','archived'].includes(parent.status))) { task.status='ready'; event(task.id,'promoted',null); }
   }
  },
  /** POST /links: a Card waits for another; a running Card, itself or a cycle is a 400. @param {string} parent @param {string} child @returns {[number,any]} */
  addLink(parent,child) {
   if(parent===child) return [400,{detail:'a task cannot depend on itself'}];
   const [up,down]=[tasks.find(found=>found.id===parent),tasks.find(found=>found.id===child)];
   if(!up||!down) return [400,{detail:`unknown task(s): ${[up?null:parent,down?null:child].filter(Boolean).join(', ')}`}];
   if(down.status==='running') return [400,{detail:`cannot link ${parent} -> ${child}: child is already running`}];
   const above=(/** @type {string} */ id,/** @type {Set<string>} */ seen=new Set())=>{ for(const link of links.filter(found=>found.child_id===id)) { if(seen.has(link.parent_id)) continue; seen.add(link.parent_id); above(link.parent_id,seen); } return seen; };
   if(above(parent).has(child)) return [400,{detail:`linking ${parent} -> ${child} would create a cycle`}];
   if(!links.some(link=>link.parent_id===parent&&link.child_id===child)) { links.push({parent_id:parent,child_id:child}); event(child,'linked',{parent,child}); }
   const gated=!['done','archived'].includes(up.status)&&down.status==='ready';
   if(gated) down.status='todo';
   return [200,{ok:true,gated}];
  },
  /** DELETE /links @param {string} parent @param {string} child */
  removeLink(parent,child) {
   const at=links.findIndex(link=>link.parent_id===parent&&link.child_id===child);
   if(at<0) return {ok:false};
   links.splice(at,1); event(child,'unlinked',{parent,child}); this.recompute();
   return {ok:true};
  },
  /** @param {string} task @param {string} author @param {string} body */
  comment(task,author,body) { comments.push({id:++next.comment,task_id:task,author,body,created_at:++clock}); event(task,'commented',{author,len:body.length}); },
  // The Engine's own stop for an open Run (reclaim_task, #838): the worker and its Run end `reclaimed`, the claim is
  // released, the failure counter starts again and the Card goes back to `ready`; false for a Card with no open Run.
  /** @param {string} id @param {string|null} [reason] */
  reclaim(id,reason=null) {
   const task=tasks.find(found=>found.id===id);
   if(!task||task.status!=='running'&&!task.claim_lock) return false;
   const open=runs.find(run=>run.task_id===id&&run.ended_at==null);
   if(open) Object.assign(open,{status:'reclaimed',outcome:'reclaimed',ended_at:++clock,error:reason?`manual_reclaim: ${reason}`:null});
   // A reviewer's Run goes back to review (_retry_status_for_run: the Run's claim came from `review`), #839.
   Object.assign(task,{status:ofReviewer(id,open)?'review':'ready',claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null,consecutive_failures:0,last_failure_error:null});
   event(id,'reclaimed',{manual:true,reason},open?.id??null);
   return true;
  },
  // An Agent parks its own Card for later (#906; kanban_tools.py kanban_schedule, kanban_db.py schedule_task): its open
  // Run ends `scheduled` with the reason as its summary, and the `scheduled` event names that Run.
  /** @param {string} id @param {string|null} [reason] */
  schedule(id,reason=null) {
   const task=tasks.find(found=>found.id===id); const open=runs.find(run=>run.task_id===id&&run.ended_at==null); if(!task||!open) return;
   Object.assign(open,{status:'scheduled',outcome:'scheduled',ended_at:++clock,summary:reason});
   Object.assign(task,{status:'scheduled',claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null});
   event(id,'scheduled',{reason},open.id);
  },
  // A review on the Engine, as its Agents do it (#839; kanban_db.py request_review, request_changes, complete_task): the
  // worker hands its work in (`requestReview`: its open Run, or one of no length, ends review_requested with its summary,
  // the Card in review); the Engine's tick starts a reviewing Agent on it (`claimReview`: a Run claimed from review, on
  // the Card's own Agent unless another is named); and that Agent passes it (`reviewerPasses`, kanban_complete: done) or
  // returns it with a reason (`reviewerReturns`, kanban_request_changes: ready again, on the implementer).
  // A reviewing Agent whose worker dies (`reviewerFails`, kanban_db_dispatch.py _record_task_failure) leaves the Card in
  // review for another try; at the second failure the Engine gives up and blocks it (docs/engine-probes/kanban-board.md).
  /** @param {string} id @param {string} summary @param {string[]} [artifacts] */
  requestReview(id,summary,artifacts=[]) {
   const task=tasks.find(found=>found.id===id); if(!task) return;
   const open=runs.find(run=>run.task_id===id&&run.ended_at==null);
   const ended=open?Object.assign(open,{status:'review',outcome:'review_requested',ended_at:++clock,summary}):this.run(id,{profile:task.assignee,status:'review',outcome:'review_requested',summary});
   if(!open) ended.ended_at=ended.started_at;
   Object.assign(task,{status:'review',claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null});
   event(id,'review_requested',{summary,implementer:ended.profile,reviewer:null,...artifacts.length?{artifacts}:{}},ended.id);
  },
  /** @param {string} id @param {string} [error] */
  reviewerFails(id,error='pid 26214 exited with code 1 [managed worker lost: managed_worker_failed]') {
   const task=tasks.find(found=>found.id===id); const open=runs.find(run=>run.task_id===id&&run.ended_at==null); if(!task||!open) return;
   const failures=task.consecutive_failures+1; const over=failures>=2;
   Object.assign(open,{status:'crashed',outcome:'crashed',ended_at:++clock,error});
   Object.assign(task,{status:over?'blocked':'review',claim_lock:null,claim_expires:null,worker_pid:null,current_run_id:null,consecutive_failures:failures,last_failure_error:error});
   event(id,'crashed',{error,retry_status:'review'},open.id);
   if(over) event(id,'gave_up',{failures,effective_limit:2,limit_source:'default',error,trigger_outcome:'crashed',retry_status:'review'},open.id);
  },
  /** @param {string} id @param {string|null} [profile] */
  claimReview(id,profile=null) {
   const task=tasks.find(found=>found.id===id); if(!task||task.status!=='review') return null;
   const opened=this.run(id,{profile:profile??task.assignee,claim_lock:`fake:${id}`});
   Object.assign(task,{status:'running',claim_lock:`fake:${id}`,current_run_id:opened.id});
   event(id,'claimed',{assignee:opened.profile,run_id:opened.id,source_status:'review'},opened.id);
   return opened;
  },
  /** @param {string} id @param {string} summary */
  reviewerPasses(id,summary) {
   const task=tasks.find(found=>found.id===id); const open=runs.find(run=>run.task_id===id&&run.ended_at==null); if(!task||!open) return;
   Object.assign(open,{status:'done',outcome:'completed',ended_at:++clock,summary});
   Object.assign(task,{status:'done',completed_at:++clock,claim_lock:null,current_run_id:null,consecutive_failures:0,block_kind:null,block_recurrences:0});
   event(id,'completed',{summary},open.id);
   if(subscriptions.has(id)) this.told?.(task,/** @type {string} */(subscriptions.get(id)),summary);
  },
  /** @param {string} id @param {string} reason */
  reviewerReturns(id,reason) {
   const task=tasks.find(found=>found.id===id); const open=runs.find(run=>run.task_id===id&&run.ended_at==null); if(!task||!open) return;
   const implementer=events.filter(row=>row.task_id===id&&row.kind==='review_requested').at(-1)?.payload?.implementer??task.assignee;
   Object.assign(open,{status:'ready',outcome:'changes_requested',ended_at:++clock,summary:reason});
   Object.assign(task,{status:'ready',assignee:implementer,claim_lock:null,current_run_id:null});
   event(id,'changes_requested',{reason,implementer,reviewer:open.profile,status:'ready'},open.id);
  },
  // POST /tasks (create_task, #836, #2157): a Task made by a person on the dashboard, with every field Hermes's create
  // form sends (kanban/dashboard/dist/index.js InlineCreate). With an idempotency key it already holds on a Task that is
  // not archived, the Engine answers that Task again. `ready` unless asked for triage or a parent is not done, an
  // assignee or none (hermes_cli/kanban_db_graph.py initial_task_state). Skills are stripped and deduped as
  // _normalize_task_skills does; a workspace kind the release does not know is refused as create_task refuses it.
  /** @param {Record<string,any>} body */
  create(body) {
   const key=typeof body.idempotency_key==='string'&&body.idempotency_key?body.idempotency_key:null;
   const again=key&&tasks.find(task=>task.idempotency_key===key&&task.status!=='archived');
   if(again) return again;
   if(body.workspace_kind!==undefined&&!['scratch','worktree','dir'].includes(body.workspace_kind)) throw new Error('workspace_kind must be one of');
   const parents=Array.isArray(body.parents)?body.parents:[];
   const open=parents.some(parent=>tasks.find(task=>task.id===parent)?.status!=='done');
   const skills=Array.isArray(body.skills)?[...new Set(body.skills.map(skill=>String(skill).trim()).filter(skill=>skill&&!skill.includes(',')))]:null;
   const made=this.task({title:String(body.title).trim(),body:body.body??null,assignee:body.assignee||null,tenant:body.tenant??null,idempotency_key:key,
    priority:Number.isSafeInteger(body.priority)?body.priority:0,skills:skills?.length?skills:null,
    workspace_kind:['scratch','worktree','dir'].includes(body.workspace_kind)?body.workspace_kind:this.project?.()?'worktree':'scratch',
    model_override:typeof body.model_override==='string'&&body.model_override?body.model_override:null,provider_override:typeof body.provider_override==='string'&&body.provider_override?body.provider_override:null,
    reasoning_effort:typeof body.reasoning_effort==='string'&&body.reasoning_effort?body.reasoning_effort:null,
    workspace_path:typeof body.workspace_path==='string'&&body.workspace_path?body.workspace_path:null,
    goal_mode:body.goal_mode===true,goal_max_turns:Number.isSafeInteger(body.goal_max_turns)?body.goal_max_turns:null,
    status:body.triage?'triage':open?'todo':'ready'});
   for(const parent of parents) links.push({parent_id:parent,child_id:made.id});
   return made;
  },
  // Every PATCH /tasks/{id} body asked, in order (#842: a restore never leaves a Card ready with an Agent between moves).
  /** @type {{id:string,body:any}[]} */
  patches:[],
  // A PATCH /tasks/{id} this names is made, then its answer is lost (the connection closed), as a network drop would.
  /** @type {((id:string,body:any)=>boolean)|null} */
  loseAnswer:null,
  // Runs right after a reclaim the Engine made, before its answer, as a dispatcher tick landing between a person's Stop
  // and the caller's next call would (#1178).
  /** @type {((id:string)=>void)|null} */
  afterReclaim:null,
  // One dispatcher tick (dispatch_once): every `ready` Card with an Agent is claimed and its worker spawned, so it is
  // `running`; a Card with no Agent is never claimed. `ticks` counts the ticks asked for. The Engine's own tick runs
  // every 60 s; the fake runs one only when it is asked, through POST /dispatch or a test calling this. Each claim is a
  // `claimed` event, so a live board sees the Card start.
  // Each claim opens a Run on the Card's Agent (#838), and the worker's first prompt is kept in `prompts`, as the
  // Engine builds it (hermes_cli/kanban_db_context.py): its header line, its body and every comment under its author.
  ticks:0,
  prompts:/** @type {{task:string,run:number,profile:string,prompt:string}[]} */([]),
  dispatch() {
   this.ticks++;
   // A tick first promotes every Card whose parents are done (dispatch_once's recompute_ready).
   this.recompute();
   const ready=this.dispatchOff?[]:tasks.filter(task=>task.status==='ready'&&task.assignee);
   // One the model provider just refused is left five minutes, whoever asks for the tick (docs/engine-probes/stopped-work.md, #5395).
   const cooling=ready.filter(task=>{ const last=runs.findLast(run=>run.task_id===task.id); return !!task.last_failure_error&&last?.outcome==='rate_limited'&&Date.now()/1000-last.ended_at<300; });
   for(const task of cooling) event(task.id,'respawn_guarded',{reason:'rate_limit_cooldown'});
   const spawned=ready.filter(task=>!cooling.includes(task));
   for(const task of spawned) {
    const opened=this.run(task.id,{profile:task.assignee,claim_lock:`fake:${task.id}`});
    Object.assign(task,{status:'running',started_at:task.started_at??clock,claim_lock:`fake:${task.id}`,current_run_id:opened.id});
    event(task.id,'claimed',{assignee:task.assignee,run_id:opened.id},opened.id);
    const thread=comments.filter(comment=>comment.task_id===task.id).flatMap(comment=>[`comment from worker \`${comment.author}\`:`,comment.body,'']);
    this.prompts.push({task:task.id,run:opened.id,profile:task.assignee,prompt:[`# Kanban task ${task.id}: ${task.title}`,'','## Body',task.body??'','',...thread.length?['## Comment thread',...thread]:[]].join('\n')});
   }
   return {reclaimed:0,crashed:[],timed_out:[],auto_blocked:[],promoted:0,spawned:spawned.map(task=>[task.id,task.assignee,`/opt/data/kanban/workspaces/${task.id}`]),skipped_unassigned:[],skipped_nonspawnable:[]};
  },
  // GET /board (get_board): every task not archived, in its status's column, each with its link, comment and child counts,
  // its warnings (a test gives a task `warnings`: {count, kinds, latest_at, highest_severity}, as _warnings_summary_from_diagnostics
  // answers) and its age (a test gives a task an older `created_at` or `started_at`) and its latest Run's summary; the queue columns by priority then age, Done newest finished first.
  board({archived=false}={}) {
   const counts=id=>({parents:links.filter(link=>link.child_id===id).length,children:links.filter(link=>link.parent_id===id).length});
   const progress=id=>{ const children=links.filter(link=>link.parent_id===id).map(link=>tasks.find(task=>task.id===link.child_id)).filter(Boolean);
    return children.length?{done:children.filter(child=>child.status==='done').length,total:children.length}:null; };
   const now=Math.floor(Date.now()/1000);
   const shape=this.workflow??workflow;
   const columns=[...shape.columns.map(column=>column.key),...archived?[shape.archived]:[]].map(name=>{
    const listed=tasks.filter(task=>task.status===name).map(task=>({...task,age:{created_age_seconds:now-task.created_at,started_age_seconds:task.started_at==null?null:now-task.started_at,
     time_to_complete_seconds:task.completed_at==null?null:task.completed_at-(task.started_at??task.created_at)},latest_summary:summaryOf(task.id)?.slice(0,200)??null,current_run_started_at:runs.find(run=>run.id===task.current_run_id)?.started_at??null,
     link_counts:counts(task.id),comment_count:comments.filter(comment=>comment.task_id===task.id).length,progress:progress(task.id),warnings:task.warnings??null}));
    if(name==='done') listed.sort((a,b)=>(b.completed_at??0)-(a.completed_at??0)||(b.id<a.id?-1:1));
    else listed.sort((a,b)=>b.priority-a.priority||a.created_at-b.created_at);
    return {name,tasks:listed};
   });
   return {columns,tenants:[...new Set(tasks.flatMap(task=>task.tenant?[task.tenant]:[]))].sort(),assignees:[...new Set(tasks.flatMap(task=>task.assignee?[task.assignee]:[]))].sort(),
    latest_event_id:next.event,now};
  },
 };
}

// The Engine's boards (#2162; hermes_cli.kanban_db_boards): the list of POST/PATCH/DELETE /boards and the two transfer
// routes. Each board is one `kanbanState` of its own, with its own Tasks, comments, events, Runs and files; `default`
// always exists. A test keeps using `settings.kanban.task(...)` and its neighbours on the default board, and makes or
// names another board with `settings.kanban.makeBoard({slug,name})` and `settings.kanban.on(slug)`.
/** @returns {ReturnType<typeof kanbanState>&{
 *  on:(slug:string)=>ReturnType<typeof kanbanState>|null,
 *  list:()=>{slug:string,name:string,total:number,counts:Record<string,number>,archived:boolean,is_current:boolean}[],
 *  makeBoard:(made:{slug:string,name?:string,description?:string,icon?:string,default_workdir?:string,project_id?:string})=>{code:number,detail?:string,board?:{slug:string,name:string}},
 *  editBoard:(slug:string,fields?:Record<string,any>)=>{code:number,detail?:string,board?:{slug:string,name:string}},
 *  folders:Set<string>,importWarnings:string[],
 *  projects:{id:string,slug:string,name:string,primary_path:string,icon:string,color:string}[],
 *  config:{default_tenant:string,lane_by_profile:boolean,include_archived_by_default:boolean,render_markdown:boolean},
 *  removeBoard:(slug:string,hard?:boolean)=>{code:number,detail?:string,result?:{slug:string,action:string,new_path:string}},
 *  exportBoard:(slug:string)=>{code:number,detail?:string,archive?:Uint8Array,counts?:Record<string,number>},
 *  importBoard:(text:string,requested?:string|null)=>{code:number,detail?:string,board?:string,name?:string,requested_board?:string,renamed?:boolean,warnings?:string[]}
 * }} */
function kanbanBoard() {
 const states=/** @type {Map<string,ReturnType<typeof kanbanState>>} */(new Map([['default',kanbanState('default')]]));
 const names=new Map([['default','Default']]);
 const archivedBoards=new Set();
 const valid=slug=>typeof slug==='string'&&/^[a-z0-9][a-z0-9_-]{0,63}$/.test(slug);
 const root=Object.assign({},states.get('default'));
 // A board's own fields beside its name (board.json), the folders that exist on the Engine's disk, the Projects its GET
 // /projects lists and its GET /config, as a test sets them (#4908).
 const metas=/** @type {Map<string,Record<string,string>>} */(new Map());
 const folders=/** @type {Set<string>} */(new Set());
 const projects=/** @type {{id:string,slug:string,name:string,primary_path:string,icon:string,color:string}[]} */([]);
 const config={default_tenant:'',lane_by_profile:true,include_archived_by_default:false,render_markdown:true};
 const folderOf=(/** @type {unknown} */ path)=>typeof path==='string'&&path.startsWith('/')&&(folders.has(path)||projects.some(found=>found.primary_path===path));
 const write=(/** @type {string} */ slug,/** @type {Record<string,string|undefined>} */ fields)=>{ metas.set(slug,{...metas.get(slug),...Object.fromEntries(Object.entries(fields).filter(([,value])=>typeof value==='string'))}); const state=states.get(slug); if(state) state.project=()=>!!metas.get(slug)?.project_id; };
 const metaOf=(/** @type {string} */ slug)=>{ const meta=metas.get(slug)??{};
  return {slug,name:names.get(slug)??slug,description:meta.description??'',icon:meta.icon??'',color:'',default_workdir:meta.default_workdir||null,default_workspace_kind:meta.default_workdir?'dir':'scratch',
   project_id:meta.project_id||null,project_name:projects.find(found=>found.id===meta.project_id)?.name??null,db_path:`/opt/data/kanban/boards/${slug}/kanban.db`}; };
 Object.assign(root,{
  slug:'default',states,names,archivedBoards,
  /** @param {string} slug the board's state, or null. The default is this wrapper itself, so a test's late setting on
   * `settings.kanban` (a lost answer, an after-reclaim tick) reaches the route that serves the default board. */
  on(slug) { return slug==='default'?root:archivedBoards.has(slug)?null:states.get(slug)??null; },
  /** The Engine's GET /boards answer: every board, the default first. */
  list(includeArchived=false) { return [...states.values()].filter(state=>includeArchived||!archivedBoards.has(state.slug)).map(state=>({...metaOf(state.slug),total:state.tasks.filter(task=>task.status!=='archived').length,counts:Object.fromEntries(state.tasks.map(task=>[task.status,state.tasks.filter(other=>other.status===task.status).length])),archived:archivedBoards.has(state.slug),is_current:state.slug==='default'})); },
  folders,projects,config,
  /** What a test says the next import warns about (kanban_transfer.py _relocate_imported_rows). @type {string[]} */
  importWarnings:[],
  /** POST /boards: idempotent under an existing slug, as create_board is. A slug an archived board left is a new empty board
   * that keeps every field of the old one the request does not name (kanban_db_boards.py remove_board leaves the archived
   * board's metadata at the slug and create_board clears only its `archived`).
   * @param {{slug:string,name?:string,description?:string,icon?:string,default_workdir?:string,project_id?:string}} made */
  makeBoard({slug,name,description,icon,default_workdir,project_id}) {
   if(!valid(slug)) return {code:400,detail:'invalid board slug'};
   if(default_workdir&&!folderOf(default_workdir)) return {code:400,detail:`Project directory must be an ${default_workdir.startsWith('/')?'existing directory':'absolute path'}.`};
   const project=project_id?projects.find(found=>found.id===project_id):null;
   if(project_id&&!project) return {code:400,detail:`project ${project_id} not found`};
   if(!states.has(slug)||archivedBoards.has(slug)) states.set(slug,kanbanState(slug));
   archivedBoards.delete(slug);
   if(typeof name==='string'&&name.trim()) names.set(slug,name.trim());
   write(slug,{description,icon,default_workdir:default_workdir||project?.primary_path||undefined,project_id:project?.id});
   return {code:200,board:metaOf(slug)};
  },
  /** PATCH /boards/{slug}: only the fields named, "" clearing one; the slug never changes. A Project's folder comes with it
   * unless a folder is named. @param {string} slug @param {Record<string,any>} [body] */
  editBoard(slug,{name,description,icon,default_workdir,project_id}={}) {
   if(!states.has(slug)||archivedBoards.has(slug)) return {code:404,detail:`board ${slug} does not exist`};
   if(default_workdir&&!folderOf(default_workdir)) return {code:400,detail:`Project directory must be an ${default_workdir.startsWith('/')?'existing directory':'absolute path'}.`};
   const project=project_id?projects.find(found=>found.id===project_id):null;
   if(project_id&&!project) return {code:400,detail:`project ${project_id} not found`};
   if(typeof name==='string'&&name.trim()) names.set(slug,name.trim());
   write(slug,{description,icon,default_workdir:default_workdir??project?.primary_path,project_id});
   return {code:200,board:metaOf(slug)};
  },
  /** DELETE /boards/{slug}: with `hard` the board and every Task on it go, as the Engine's ?delete=true does. */
  removeBoard(slug,hard=false) {
   if(slug==='default') return {code:400,detail:"the 'default' board cannot be removed"};
   // The pinned Engine's remove_board raises ValueError("board ... does not exist") and delete_board answers it 400.
   if(!states.has(slug)) return {code:400,detail:`board ${slug} does not exist`};
   if(archivedBoards.has(slug)&&!hard) return {code:400,detail:`board ${slug} does not exist`};
   if(hard) { states.delete(slug); names.delete(slug); metas.delete(slug); archivedBoards.delete(slug); } else archivedBoards.add(slug);
   return {code:200,result:{slug,action:hard?'deleted':'archived',new_path:''}};
  },
  /** POST /boards/{slug}/export: the archive's bytes, as the Engine writes them to `output`. @param {string} slug */
  exportBoard(slug) {
   const state=states.get(slug);
   if(!state) return {code:404,detail:`board ${slug} does not exist`};
   const archive=JSON.stringify({format:'hermes-kanban-board',format_version:1,board:slug,board_name:names.get(slug)??slug,
    tasks:state.tasks,links:state.links,comments:state.comments,events:state.events,runs:state.runs});
   return {code:200,archive:Buffer.from(archive),counts:{tasks:state.tasks.length}};
  },
  /** POST /boards/import: a new board from an archive, its slug suffixed on a collision, as kanban_transfer imports it. */
  importBoard(text,requested=null) {
   let parsed;
   try { parsed=JSON.parse(text); } catch { return {code:400,detail:'archive is not a Hermes kanban board export'}; }
   if(parsed?.format!=='hermes-kanban-board'||!Array.isArray(parsed.tasks)) return {code:400,detail:'archive is not a Hermes kanban board export'};
   const wanted=requested||parsed.board||'board';
   if(!valid(wanted)) return {code:400,detail:'invalid board slug'};
   let slug=wanted, n=2;
   while(states.has(slug)) slug=`${wanted.slice(0,58).replace(/[-_]+$/,'')||'board'}-${n++}`;
   const state=kanbanState(slug); states.set(slug,state);
   names.set(slug,typeof parsed.board_name==='string'&&parsed.board_name?parsed.board_name:slug);
   state.tasks.push(...(parsed.tasks??[])); state.links.push(...(parsed.links??[])); state.comments.push(...(parsed.comments??[]));
   state.events.push(...(parsed.events??[])); state.runs.push(...(parsed.runs??[]));
   // What was imported keeps its own numbers; the sequences go on after the highest of each.
   for(const [kind,rows] of /** @type {[keyof typeof state.next,{id?:unknown}[]][]} */([['event',state.events],['comment',state.comments],['run',state.runs]])) state.next[kind]=Math.max(0,...rows.map(row=>Number(row.id)||0));
   return {code:200,board:slug,name:names.get(slug),requested_board:wanted,renamed:slug!==wanted,warnings:this.importWarnings};
  },
 });
 return root;
}
/** What the fake says a Routine runs, as a print (#5427). @param {any} job */
export const routinePrint=job=>createHash('sha256').update(JSON.stringify([job.prompt,job.skills??null,job.script??null,job.deliver??null,job.context_from??null])).digest('hex');

// The Engine's own dashboard, small (#869; hermes_cli/web_server_dashboard.py mount_spa): its first page at `/` and at any
// page's path, with the absolute code addresses rewritten under the prefix a reverse proxy names (X-Forwarded-Prefix) and
// that prefix given to the page as __HERMES_BASE_PATH__; its code at /assets/, where the second page's code is asked
// for at the root, as the dashboard's lazily loaded pages ask (Probe B, docs/engine-probes/engine-dashboard.md); an API
// route, /api/status; and its live parts (#870), each a socket opened with a single-use ticket from
// POST /api/auth/ws-ticket: the chat, /api/ws, which says gateway.ready; its terminal, /api/pty, which writes a prompt;
// and the Kanban board's event stream, /api/plugins/kanban/events, which reports each Card made with
// POST /api/plugins/kanban/tasks by the Card's id, as Hermes does. The tickets and the board are the Engine's one store
// and one board (socketTickets, kanbanBoard above, spec #831), which gtmworks's own board reaches on the management
// listener's routes below: a ticket or a Card asked through the dashboard's gate (it names the prefix the gate serves
// the dashboard under) is kept with the dashboard's requests, not the management listener's. Every request needs the
// Engine's key, as the gated dashboard does. Answers whether the request was the dashboard's.
// #872: its themes, as Hermes keeps them (hermes_cli/web_routers/dashboard_ui.py): a built-in one and gtmworks's own file
// (scripts/engine-dashboard-theme.yaml, which every Engine reads), the active one in `settings.dashboardTheme` (gtmworks's,
// as scripts/engine-dashboard-theme.sh leaves a new Engine), GET /api/dashboard/themes and PUT /api/dashboard/theme. The
// page applies the active theme's palette to the root's custom properties and paints with them, as Hermes's
// ThemeProvider does, and reads its language only from localStorage['hermes-locale'], as Hermes's i18n does, Arabic right
// to left, with one word translated and the rest in English.
// From the repository root: Playwright compiles this file to CommonJS, where import.meta does not exist.
const gtmworksTheme=load(readFileSync('scripts/engine-dashboard-theme.yaml','utf8'));
const layer=value=>typeof value==='string'?{hex:value,alpha:1}:value;
const dashboardThemes=[
 {name:'default',label:'Hermes Teal',description:'Classic dark teal',definition:{palette:{background:layer('#041c1c'),midground:layer('#ffe6cb')}}},
 {name:gtmworksTheme.name,label:gtmworksTheme.label,description:gtmworksTheme.description,definition:{...gtmworksTheme,palette:{...gtmworksTheme.palette,background:layer(gtmworksTheme.palette.background),midground:layer(gtmworksTheme.palette.midground)}}},
];
const dashboardPage=prefix=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hermes Agent - Dashboard</title><style>html,body{background-color:var(--background-base,#041c1c);color:var(--midground-base,#ffe6cb)}</style><script>window.__HERMES_BASE_PATH__=${JSON.stringify(prefix)};</script><script type="module" src="${prefix}/assets/index.js"></script></head><body><div id="root"></div></body></html>`;
const dashboardCode=`const base=window.__HERMES_BASE_PATH__||'';
const root=document.getElementById('root');
let locale='en'; try { if(localStorage.getItem('hermes-locale')==='ar') locale='ar'; } catch {}
document.documentElement.lang=locale; document.documentElement.dir=locale==='ar'?'rtl':'ltr';
async function dress(){
 const {themes,active}=await (await fetch(base+'/api/dashboard/themes')).json();
 const palette=(themes.find(theme=>theme.name===active)||themes[0]).definition.palette;
 document.documentElement.style.setProperty('--background-base',palette.background.hex);
 document.documentElement.style.setProperty('--midground-base',palette.midground.hex);
 const line=root.querySelector('#engine-theme'); if(line) line.textContent=active;
 const pick=root.querySelector('#pick-theme');
 if(pick&&!pick.options.length) { for(const theme of themes) pick.add(new Option(theme.label,theme.name)); pick.value=active; pick.addEventListener('change',async()=>{ await fetch(base+'/api/dashboard/theme',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:pick.value})}); dress(); }); }
}
async function draw(){
 const path=location.pathname.slice(base.length)||'/';
 if(path.startsWith('/sessions')){ const {render}=await import('/assets/sessions.js'); render(root); return; }
 root.innerHTML='<h1>Hermes dashboard</h1><nav><a id="to-sessions" href="'+base+'/sessions">'+(locale==='ar'?'الجلسات':'Sessions')+'</a></nav><p id="engine-status">Reading…</p><p id="engine-socket">Connecting…</p><p id="engine-theme">…</p><select id="pick-theme"></select>';
 dress();
 root.querySelector('#to-sessions').addEventListener('click',event=>{ event.preventDefault(); history.pushState(null,'',base+'/sessions'); draw(); });
 fetch(base+'/api/status').then(answer=>answer.json()).then(status=>{ const line=root.querySelector('#engine-status'); if(line) line.textContent='Engine '+status.version; });
 const ticket=await (await fetch(base+'/api/auth/ws-ticket',{method:'POST'})).json();
 const socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+base+'/api/ws?ticket='+ticket.ticket);
 socket.addEventListener('message',event=>{ const line=root.querySelector('#engine-socket'); if(line) line.textContent=JSON.parse(event.data).type; });
 socket.addEventListener('close',()=>{ const line=root.querySelector('#engine-socket'); if(line) line.textContent='closed'; });
}
addEventListener('popstate',draw);
draw();
`;
const dashboardSessions='export function render(root){ root.innerHTML=\'<h1>Sessions</h1><p id="sessions-page">Every session of every Agent</p>\'; }\n';
function dashboardAnswer(settings,request,response) {
 const url=new URL(request.url||'/','http://management');
 const path=url.pathname;
 const page=path==='/'||path==='/sessions'||path.startsWith('/sessions/');
 const shared=(path==='/api/auth/ws-ticket'||path==='/api/plugins/kanban/tasks')&&request.headers['x-forwarded-prefix']!==undefined;
 if(!page&&!shared&&!path.startsWith('/assets/')&&path!=='/api/status'&&path!=='/api/dashboard/themes'&&path!=='/api/dashboard/theme') return false;
 const prefix=String(request.headers['x-forwarded-prefix']??'').replace(/\/$/,'');
 settings.dashboardRequests.push({method:request.method||'GET',path:request.url||'/',authorization:request.headers.authorization,cookie:request.headers.cookie,prefix});
 const answer=(status,type,body)=>{ response.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store'}); response.end(body); };
 if(request.headers.authorization!==`Bearer ${settings.key}`) { answer(401,'application/json','{"detail":"Unauthorized"}'); return true; }
 if(path==='/api/auth/ws-ticket'&&request.method==='POST') {
  const ticket=randomUUID().replaceAll('-',''); settings.socketTickets.set(ticket,Date.now()+30000);
  answer(200,'application/json',JSON.stringify({ticket,ttl_seconds:30}));
 }
 else if(path==='/api/plugins/kanban/tasks'&&request.method==='POST') {
  const chunks=[]; request.on('data',chunk=>chunks.push(chunk));
  request.on('end',()=>{
   let body=null; try { body=JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* no body */ }
   if(typeof body?.title!=='string'||!body.title.trim()) { answer(400,'application/json','{"detail":"title is required"}'); return; }
   try { answer(200,'application/json',JSON.stringify({task:settings.kanban.create(body)})); }
   catch(error) { answer(400,'application/json',JSON.stringify({detail:String(error?.message||error)})); }
  });
 }
 else if(page) answer(200,'text/html; charset=utf-8',dashboardPage(prefix));
 else if(path==='/assets/index.js') answer(200,'text/javascript',dashboardCode);
 else if(path==='/assets/sessions.js') answer(200,'text/javascript',dashboardSessions);
 else if(path==='/api/status') answer(200,'application/json',JSON.stringify({version:settings.version,gateway_running:true,gateway_busy:settings.gatewayBusy,active_agents:settings.gatewayBusy?1:0}));
 else if(path==='/api/dashboard/themes') answer(200,'application/json',JSON.stringify({themes:dashboardThemes,active:settings.dashboardTheme}));
 else if(path==='/api/dashboard/theme'&&request.method==='PUT') {
  const chunks=[]; request.on('data',chunk=>chunks.push(chunk)); request.on('end',()=>{
   const name=String(JSON.parse(Buffer.concat(chunks).toString()||'{}').name??'');
   if(!dashboardThemes.some(theme=>theme.name===name)) { answer(400,'application/json','{"detail":"Unknown theme"}'); return; }
   settings.dashboardTheme=name; answer(200,'application/json',JSON.stringify({ok:true,theme:name}));
  });
 }
 else answer(404,'application/json','{"error":"not found"}');
 return true;
}
// `host` is the loopback address both listeners take: a spec that needs the management listener on its fixed port 9119
// (the driver's default beside the Hermes address) takes an address of its own, so lanes never share that port. `port`
// fixes the gateway's (tests/lane.mjs laneHermes: the address the app under test is given).
export async function fakeHermes({port=0,managementPort=0,webhookPort=0,host='127.0.0.1'}={}) {
 // The lane server's clock, which an earlier spec may have moved on: the socket's resets and deadlines keep its time (#3153).
 await readLaneClock();
 // The disorderly mode (#2756, tests/fake-hermes-disorder.mjs): off unless FAKE_ENGINE_DISORDER holds a seed.
 const disorderly=disorderFromEnvironment();
 if(disorderly) console.log(`fake Engine in disorder, seed ${process.env.FAKE_ENGINE_DISORDER}`);
 // Run ids are unique across fakes, as Hermes's are: the database refuses a Member's run already used elsewhere (#287).
 const instance=randomUUID().slice(0,8);
 // Every route this fake is asked for, on either listener, once each, in the run's log (tests/engine-routes.mjs, #842).
 const routes=new Set();
 // Each run's event stream (#141; api_server_runs.py _RunStream): its numbered events in memory, the last `backlogLimit`
 // of them kept, and the readers following it. A null event is the stream's end, as in the pinned release.
 const streams=/** @type {Map<string,{backlog:{seq:number,event:any}[],next:number,ended:boolean,readers:Set<import('node:http').ServerResponse>}>} */(new Map());
 const frame=(/** @type {{seq:number,event:any}} */ {seq,event})=>`id: ${seq}\ndata: ${JSON.stringify({...event,seq})}\n\n`;
 const push=(/** @type {string} */ id,/** @type {any} */ event)=>{
  const stream=streams.get(id); if(!stream||stream.ended) return;
  const item={seq:stream.next++,event:event&&{...event,run_id:id,timestamp:event.timestamp??Date.now()/1000}};
  stream.backlog.push(item); while(stream.backlog.length>settings.backlogLimit) stream.backlog.shift();
  if(!event) stream.ended=true;
  for(const reader of stream.readers) if(event) reader.write(frame(item)); else reader.end(': stream closed\n\n');
 };
 // A run that ended sends its own end, stamped with the Engine's clock `runSeconds` after the run was made, then the
 // stream closes.
 const endEvents=(/** @type {string} */ id,/** @type {string} */ name,/** @type {Record<string,unknown>} */ fields={})=>{ if(streams.get(id)?.ended===false) { const run=settings.runs.find(each=>each.id===id); push(id,{event:name,...(run?{timestamp:run.created+settings.runSeconds}:{}),...fields}); push(id,null); } };
 // runs: one entry per run Hermes created; the same Idempotency-Key replays the same run.
 // What a Run's input says in words: the text part of its last message when it carries images (#155), or the message
 // itself, so a fake's reply, questions and approvals read a person's words as they always did.
 const inputText=input=>typeof input==='string'?input:Array.isArray(input)?(input.at(-1)?.content??[]).flatMap(part=>part.type==='text'?[part.text]:[]).join(''):String(input);
 /** @type {(()=>void)[]} */
 const heldStarts=[];
 const settings={version:'1.1.0',status:200,key:'test-only-key',features:{run_submission:true,run_events_sse:true},requests:/** @type {{method?:string,path?:string,authorization?:string,session?:string,idempotency?:string}[]} */([]),runs:/** @type {{id:string,profile?:string,key?:string,session?:string,sessionId?:string,author?:string,liveDone?:boolean,liveFailed?:boolean,turnStarted?:boolean,liveEnded?:boolean,released?:boolean,release?:(value?:unknown)=>void,writingReleased?:boolean,resumeWriting?:(value?:unknown)=>void,input:any,instructions?:string,told?:string[],card?:{title:string,body?:string,assignee:string},history?:{role:string,content:string}[],body?:string,reads:number,stopped?:boolean,cancelled?:boolean,output?:string,asked:{prompt_id:string,question:string,choices:string[],multi_select:boolean,answer?:string,settled:'answered'|'expired'|null,live?:boolean}[],approvals:{request_id:string,description:string,command:string,kept:string[],choices:string[],choice?:string,settled:'answered'|'expired'|null,live?:boolean}[]}[]} */([]),pendingReads:0,loseStarts:0,heldElsewhere:/** @type {((run:string)=>boolean)|null} */(null),openNow:0,openAtMost:0,answerDelay:0,managed:/** @type {{method?:string,path?:string}[]} */([]),batches:/** @type {string[][]} */([]),batchedReads:/** @type {string[]} */([]),batchedStall:/** @type {((path:string)=>boolean)|null} */(null),batchedDelay:/** @type {((path:string)=>number|null)|null} */(null),batchedCost:0,batchedLines:true,managedFail:/** @type {((method:string,path:string,headers:import('node:http').IncomingHttpHeaders)=>number|null)|null} */(null),managedDelay:/** @type {((method:string,path:string)=>number|PromiseLike<unknown>|null)|null} */(null),
  // The most rows a cron job's run history lists (#535: the pinned Engine lists 100 at most).
  cronRunsAtMost:100,startDelay:0,holdStarts:false,answerStarts:()=>{ for(const answer of heldStarts.splice(0)) answer(); },stallEvents:false,liveSteps:/** @type {(input:string)=>{tool:string,thought?:string,preview?:string|null,failed?:boolean,args?:object,result?:string|((run:any)=>Promise<string>)}[]} */(()=>[]),plays:/** @type {((text:string)=>string|null)|null} What the fake model plays (CALL, HOLD, REPLY lines) for a message that says none of it itself, one the page wrote (#5242). */(null),livePace:10,liveHold:false,writingHold:false,
  release(/** @type {string} */ id) { const run=/** @type {any[]} */([...settings.runs,...settings.engineTurns]).find(each=>each.id===id); if(run) { run.released=true; run.release?.(); } },
  // `writingHold` keeps a Run working after its reply's first word until `releaseWriting(run)`, so a page can come back
  // while the reply is surely still being written (#1284).
  releaseWriting(/** @type {string} */ id) { const run=settings.runs.find(each=>each.id===id); if(run) { run.writingReleased=true; run.resumeWriting?.(); } },reply:/** @type {(input:string,answers:(string|null)[],choices:(string|null)[],told:{success:boolean,error?:string,name?:string,profile?:string}[])=>string} */(input=>`Reply to: ${input}`),
  // How a finished run ends and the usage it reports; a run cleared from runs is one Hermes lost (404).
  // A run first asks the questions `questions` gives for its input (clarify, #138), one at a time, as the pinned release
  // does: it stays running with the question in pending_controls until it is answered on the run's clarify route,
  // expires (expire(run), Hermes's clarify_timeout) or the run is stopped. The reply is given the answers. `answers`
  // keeps every clarify request's status and body. A question with `said` is asked in an assistant message that also
  // carries those words (#647): the run's session holds that message, its clarify call unanswered, while the run waits,
  // as the pinned release persists a tool-call turn before it runs the call (agent/turn_tool_round.py).
  // The whole call an open Permission request asks about, by its id (#5144, gtmworks-plugin/asked_calls.py): a private Conversation's here,
  // a Team chat's from its Run's `approvals`. `askedCallDelay`: how long each read takes.
  askedCalls:/** @type {Map<string,any>} */(new Map()),askedCallDelay:0,
  questions:/** @type {(input:string)=>{question:string,choices?:string[],multi_select?:boolean,said?:string}[]} */(()=>[]),
  answers:/** @type {{run:string,status:number,body:any}[]} */([]),
  expire(run) { const waiting=settings.runs.find(found=>found.id===run)?.asked.find(asked=>!asked.settled); if(waiting) waiting.settled='expired'; return !!waiting; },
  // After its questions a run stops to ask before each action `approvals` gives for its input (#163), one at a time, as
  // the pinned release does (#1139, measured: gateway/session_pending_controls.py register, api_server_authority_runs.py
  // run_projection): its status is waiting_for_approval with the request in pending_controls (kind approval, its
  // prompt_id and execution_generation, command, description and choices, never its pattern keys, and no `approval` on
  // the record) until it is answered on the run's approval route, times out (expireApproval(run), the profile's
  // approvals.timeout) or the run is stopped. The reply is given each request's choice, null for one that timed out.
  // A request is a flagged command, kept under its `keys` (its description, or 'recursive delete' when that is blank),
  // which the request does not list, or with `app` an app's tool on an untrusted server, in the trust gate's own words
  // (tools/mcp_tool_handlers.py _ask_for_call). Always keeps the command's keys, or mcp:<server>/<tool>,
  // in the run's profile's command_allowlist (#166), and a later request whose kept key is there is not asked: it reads
  // as allowed (`standing`), as tools/approval.py _approval_scope does, at once after the list changes.
  // The Apps a Team chat's Turn asks to be connected, by its input, or the one Skill it offers, by its id in the hub (#4561,
  // #4563, tests/fake-hermes-socket/cards.mjs).
  boxes:/** @type {(input:string)=>string[]} */(()=>[]),
  approvals:/** @type {(input:string)=>{description?:string,command?:string,choices?:string[],keys?:string[],app?:{server:string,tool:string},call?:{tool:string,args:[string,string][]},said?:string}[]} */(()=>[]),
  // `permits` keeps every approval request's status and body; with `flatPermitErrors` the route answers a refusal's code
  // at the top of its body instead of under `error`. The route takes exactly the body the pinned release takes
  // (respond_run): {request_id, execution_generation, choice}, and refuses any other with 400 invalid_params.
  permits:/** @type {{run:string,status:number,body:any}[]} */([]),flatPermitErrors:false,
  // With `keptDelay` (ms), always keeps the request's keys after the route answered, one write per key that many ms apart,
  // as the pinned release does once the waiting Run wakes (tools/approval.py _persist_choice); 0 keeps them at once.
  keptDelay:0,
  // The Engine's chat on its JSON-RPC socket (#1462): fake-hermes-socket.mjs's state, set once the listeners are made.
  chat:/** @type {ReturnType<typeof chatSocket>['state']} */(/** @type {any} */(null)),
  keepAlways:/** @type {(run:any,asking:any)=>void} */(()=>{}),
  // An approval held open at the Engine (#1125): the next one waits for the promise this gives, called with its Run.
  holdPermit:/** @type {((run:string)=>Promise<void>)|null} */(null),
  expireApproval(run) { const waiting=settings.runs.find(found=>found.id===run)?.approvals.find(asking=>!asking.settled); if(waiting) waiting.settled='expired'; return !!waiting; },
  ending:'completed',failure:/** @type {string|undefined} */(undefined),failureSurface:/** @type {{code:string,resets_at?:number}|undefined} */(undefined),usage:/** @type {object|undefined} */({input_tokens:14000,output_tokens:12}),
  // The management listener (Hermes's dashboard, a second port): its profiles, and the status it answers with when
  // not 200. A profile made through it has its own Run API key, none until /api/env sets it, as in the pinned release.
  managementStatus:200,profiles:/** @type {Map<string,{soul:string,provider:string,model:string,key:string|null,config:any,credentials:Record<string,string>,display_name?:string|null,description?:string,description_auto?:boolean,bot_title?:string|null,env?:Record<string,string>}>} */(new Map()),failStep:/** @type {''|'model'|'env'|'config'} */(''),modelWriteDelay:0,
  // `prefix` is the dashboard gate's x-forwarded-prefix, which it sets on every page and API request of an Owner's Hermes
  // dashboard it sends on (lib/engine-dashboard.mjs); gtmworks's own calls to the listener carry none.
  managementRequests:/** @type {{method?:string,path?:string,authorization?:string,range?:string,prefix?:string|string[],body:any,answered?:boolean}[]} */([]),
  // gtmworks's plugin (#884; #1056): a file `/api/files/upload` writes lands in `files` and `fileBytes` as the Engine's
  // managed files routes write it (web_routers/files.py upload_managed_file). `bundledPlugin` says the plugin arrives with
  // the install, mounted read-only where the Engine scans its bundled plugins and enabled by the managed configuration
  // (#1039, questions 3 and 4): then it is loaded for every profile at the Engine's start, its toolset is offered to the
  // main Agent's profile alone (`MAIN_PROFILE`), no profile holds a copy or a line enabling it, and a profile's own
  // `plugins` write saves nothing (the managed layer pins the lists). Without it, the older per-profile place is modelled:
  // `/api/status` says whether the gateway works a turn now (`gatewayBusy`), `/api/gateway/restart` counts in `restarts`
  // and loads the plugin of every profile that holds its plugin.yaml and names it in `plugins.enabled` (`pluginsLoaded`).
  // Either way the plugin's own route keeps each profile's Owner sessions in `ownerSessions` and answers 404 Plugin not
  // found on a profile where the plugin is not loaded, as the dashboard does. The fake starts with it on, as every install
  // has it (#2939): only a test of the older per-profile place, or of an Engine with no plugin, turns it off.
  // #4204: the looks gtmworks's plugin keeps by job, what the App has to choose from, and what was asked. A cron session a
  // test marks `asleep` is a look that woke nobody: the Engine lists it, the plugin's own run history does not.
  // #5424: the plugin's rows of what a Routine starts after, by the waiting job.
  starts:/** @type {Map<string,any>} */(new Map()),afterAsked:/** @type {{act:string,body:any}[]} */([]),
  looks:/** @type {Map<string,any>} */(new Map()),lookAsked:/** @type {{act:string,body:any}[]} */([]),lookFault:/** @type {any} */(null),
  lookKinds:/** @type {{id:string,name:string}[]|null} */(null),lookFields:/** @type {any[]} */([]),
  // #4198, #4199: what gtmworks's plugin answers for the ad spend, the ad accounts and the sales (gtmworks-plugin/ad_spend.py,
  // sales.py), by route.
  // #4440: what stands failed in each profile's work, as the plugin tells it: `apps` and `requests` as a test gives them, and
  // its failed Routines from its own jobs, each for the `causes` a test names, else no account's. `workFaultsGone`: no route.
  workFaults:/** @type {Map<string,{served?:boolean,apps?:any[]|null,requests?:any[]|null,routines?:null,causes?:Record<string,any>}>} */(new Map()),workFaultsGone:false,workAsked:/** @type {any[]} */([]),
  adAnswers:/** @type {Record<string,(body:any)=>any>} */({}),adAsked:/** @type {{path:string,body:any}[]} */([]),
  bundledPlugin:true,bundledPluginDescription:'gtmworks: the plugin loaded with the install.',
  gatewayBusy:false,restarts:0,pluginsLoaded:/** @type {Map<string,string>} */(new Map()),
  pauses:/** @type {Map<string,{standing:any[],said:any[]}>} */(new Map()),
  ownerSessions:/** @type {Map<string,Map<string,{person:string,until:number,tools?:string[],pending?:number}>>} */(new Map()),
  // The models offered each mark was given, as they came (#1134, #4510): with the mark, or after it.
  ownerModels:/** @type {{session:string,access:{provider:string,models:string[]|null}[]|null}[]} */([]),
  // #1384: the grant of each session a Run of an Agent mentioned on a Plan card works in, by profile, as the plugin's
  // route keeps it (gtmworks-plugin/plan.py), and the app the Agent's tools call with it (the lane's own, as the Engine
  // reaches `web`). A Run on a granted session reads its card and comments on it, with a file, through the app's route
  // for the tools (`planTurn`): a comment that mentioned it asking it to "please fail" ends the Run failed with no
  // comment, and `planHold` keeps it working until `planRelease` is called. `planCalls` lists each tool call's status.
  planGrants:/** @type {Map<string,Map<string,{grant:string,board:string,card:string,mention:string}>>} */(new Map()),
  appAddress:originOf(),planHold:false,planRelease:/** @type {(()=>void)|null} */(null),
  planCalls:/** @type {{tool:string,status:number}[]} */([]),
  // #1108: each profile's servers asked through the plugin's route to restart from their saved entry, in the order asked,
  // with the entry each one held then; `serverRestartFail` answers 500 for `<profile>:<server>`.
  serverRestarts:/** @type {Map<string,{server:string,entry:any}[]>} */(new Map()),serverRestartFail:/** @type {Set<string>} */(new Set()),
  // #1569: each rename the plugin's route wrote, and whether it fails.
  agentRenames:/** @type {{profile:string,name:string}[]} */([]),agentRenameFail:false,
  // Answers the agent-names route gives in turn before its usual one: 'ok', 'fail' (500, nothing written) or 'lose' (written,
  // then the connection dropped with no answer).
  agentRenameAnswers:/** @type {('ok'|'fail'|'lose')[]} */([]),
  // #885: the Agent a Run asks the plugin's tool to make, chosen from the Run's input: only on a profile whose plugin is
  // loaded (`pluginsLoaded`), the Run calls gtmworks_make_agent inside its turn, after its live steps. As the plugin does
  // (lib/engine/gtmworks-plugin/__init__.py), the tool makes a profile `ag-<hex>` with the given name as its display
  // name, the speciality as its description and the instructions as its SOUL.md, starting from the calling profile's
  // model and tools, in a session marked as an Owner's (`ownerSessions`, a mark within its life) and with a name no
  // profile holds; any other call is refused with the plugin's reason. The Run's events report the call and its session
  // keeps the call and its answer. `agentsMade` lists each profile the tool made.
  agentAsks:/** @type {(input:string)=>{name:string,speciality:string,instructions:string}|null} */(()=>null),
  agentsMade:/** @type {string[]} */([]),
  // #1134: the setting a Run asks the plugin's settings tool to change, chosen from the Run's input as `agentAsks` is.
  // The tool finds an Agent of this Engine by the name people call it, writes its own profile the way the plugin does and
  // records the act the route answers; `settingActs` is that record, `agentSettingFails` makes the write fail with the
  // Engine's words. A refusal (an unmarked session, a held key, an unknown Agent) changes nothing and records nothing.
  settingAsks:/** @type {(input:string)=>{agent:string,setting:string,value:string}|null} */(()=>null),
  // What Agents changed outside through Apps, as the plugin keeps it in the main profile (#5939), and its read made to fail.
  outwardActs:/** @type {any[]} */([]),outwardActsFail:false,
  settingActs:/** @type {{id:string,tool:string,session:string,person:string,agent_profile:string,agent_name:string,setting:string,old:string|null,new:string|null,old_chars:number|null,new_chars:number|null,at:number}[]} */([]),
  agentSettingFails:/** @type {string|null} */(null),
  // #1352: the Routine a Run asks the plugin's routine tool to put on another Agent, chosen from the Run's input as
  // `agentAsks` is, and called after the make tool in the same turn. As the plugin does (gtmworks-plugin/routines.py), the
  // job is made on the named Agent's own profile with delivery `local`, never on the calling profile, and the act is
  // recorded in `settingActs`; a refusal (an unmarked session, the main Agent, an unknown Agent) makes and records nothing.
  teamRoutineAsks:/** @type {(input:string)=>{agent:string,name:string,prompt:string,schedule:string,timezone?:string}|null} */(()=>null),
  // #1164: a patch a Run's model makes with the Engine's own skill_manage, chosen from the Run's input and the Skills its
  // profile reads (`read(name)`, the text or null): only on a profile whose Runs are offered the skills toolset. As the
  // pinned release does (tools/skill_manager_tool.py _patch_skill, skill_manager_guards.py _locked_guard), the Skill is
  // found in the profile's own folder, then in each folder its skills.external_dirs names, and patched where it is; a
  // name the profile locked is refused whichever folder holds it, as is a text the Skill does not hold once. The Run's
  // events report the call and its session keeps the call and the answer.
  skillAsks:/** @type {(input:string,read:(name:string)=>string|null)=>{name:string,old_string:string,new_string:string}|null} */(()=>null),
  // #1031: the Engine's own `message_agent`, offered inside a Bot Chat turn only (the probe's question 6), chosen from
  // the turn's input: the Agent names another profile and its message. The asking turn keeps the call, the Engine's
  // `queued` answer and its own reply; the target's Bot Chat is made if it has none and holds the message under the
  // Engine's head (`Message from 🤖 <title> (@<profile>): `) with the target's reply; and the reply comes back into the
  // asker's Bot Chat as a `process_complete` notice, as `_persist_reply_when_done` writes it for a Run API sender.
  // The notice is a turn the asker answers by itself, since v1.1.0. `messageAgentReply` is what the target answers (the reply
  // function by default); `messageAgentFails` makes the delivery fail instead, its notice carrying the error.
  // A `target` of several names, between commas (#5509), is one call whose replies come back in one notice (bots/dm_coordination.py):
  // `messageAgentOutcome` is how one of the several ends that does not answer, its `status` and `error`.
  messageAsks:/** @type {(input:string)=>{target:string,message:string}|null} */(()=>null),
  messageAgentReply:/** @type {((message:string,target:string)=>string)|null} */(null),
  messageAgentFails:false,
  messageAgentOutcome:/** @type {((target:string)=>{status:string,error:string}|null)|null} */(null),
  // `messageAgentRefuses` is the Engine's words for a target it refuses before anything is sent (#5511): the tool's answer alone
  // holds them, and no delivery is made for it.
  messageAgentRefuses:/** @type {((target:string)=>string|null)|null} */(null),
  // #886: an Engine that cannot make the profile (the plugin's own words after "could not make the Agent: "), or null.
  // Each answer of the tool in a Run is given to `reply` as its fourth argument, so a test's main Agent can say it.
  agentMakeFails:/** @type {string|null} */(null),
  // The default profile's config and model sign-ins (a profile made through the listener keeps its own), and the
  // sign-in sessions Hermes runs: approve(session) finishes one as the person would in their browser. The Engine's own
  // config defaults and schema are what its config routes serve (#125); configWriteFail is a profile whose next config
  // write answers 500, as a profile home that cannot be written does.
  defaultConfig:/** @type {any} */({}),defaultCredentials:/** @type {Record<string,string>} */({}),
  // The root profile's credential pool (auth.json credential_pool), where `hermes auth add anthropic --type oauth` (the
  // install's `gtmworks sign-in claude`) puts a Claude subscription with no ~/.anthropic_oauth.json, so the Engine's own
  // sign-in status does not see it (#438).
  defaultPool:/** @type {Record<string,{id:string,label:string,auth_type:'oauth'|'api_key',source:string,priority:number,access_token:string,last_status?:string|null,place?:number,off?:boolean}[]>} */({}),
  // #4438: the providers whose first sign-in was refused for good, which the Engine takes out of the pool at once.
  lostSignIns:/** @type {Set<string>} */(new Set()),
  // A profile's own pool entries, by profile then provider: where a profile holds entries of a provider, its pool lists
  // those instead of the root's (read_credential_pool), as the shared space's keys are its own (#2965).
  profilePools:/** @type {Map<string,Record<string,{id:string,label:string,auth_type:'oauth'|'api_key',source:string,priority:number,access_token:string,last_status?:string|null}[]>>} */(new Map()),
  // The pinned Engine with scripts/engine-pool-order.sh (#621): PUT /api/credentials/pool/<provider>/order puts the root's
  // rows of a provider in the Owner's order and marks those switched off. A Run on a subscription takes the first account
  // of its provider switched on and not exhausted; an account in `outOfQuota` answers it with a usage limit, so the Engine
  // marks it exhausted and sends the same model call on the next one, recording the move in `switches` (GET
  // /api/credentials/pool/switches), and the Run's one reply is made once on the account that answered (`answeredOn`).
  // With none left, the Run walks the fallback chain its profile's own config holds (#622; `fallback_providers`
  // and the older `fallback_model`, loaded for every Run, agent/turn_recovery.py), once and in order: each entry's
  // provider's accounts in turn, recorded in `fallbacks`. With no chain, or every entry's accounts out of quota too, the
  // Run fails with `noAccountText`, the pinned Engine's exhausted rate-limit copy (agent/turn_failure_copy.py). Each model
  // call names the account and its provider (`modelCalls`).
  outOfQuota:/** @type {Set<string>} */(new Set()),switches:/** @type {{id:string,provider:string,from:string,to:string,at:number}[]} */([]),
  answeredOn:/** @type {Map<string,string>} */(new Map()),modelCalls:/** @type {{run:string,account:string,provider?:string,model?:string}[]} */([]),
  fallbacks:/** @type {{run:string,provider:string,model:string}[]} */([]),
  // A Run that finds every account already exhausted makes no model call and fails at once with the gateway's
  // usage-limit line instead (#642, measured), `usageLimitText`.
  usageLimitText:usageLimitError,
  noAccountText:usageLimitFirstError,
  configDefaults:/** @type {any} */({}),configSchema:/** @type {{fields:Record<string,any>,category_order:string[]}} */({fields:{},category_order:[]}),
  configWriteFail:/** @type {Set<string>} */(new Set()),
  // A profile whose config writes are answered and not kept, as a stale Hermes does for that profile alone (#1496).
  staleConfigOf:/** @type {Set<string>} */(new Set()),
  // A profile whose toolsets list (GET /api/tools/toolsets, #2514) the Engine fails to answer.
  toolsetsFail:/** @type {Set<string>} */(new Set()),
  // The image backends the Engine's picker lists for a profile (#1131; GET /api/tools/toolsets/image_gen/config and PUT
  // .../provider): a row is ready when the credential it names is there, the ChatGPT sign-in row by the root profile's,
  // which every profile reads. `id` is what the picker writes into `image_gen.provider`.
  imageBackends:/** @type {{name:string,id:string,post_setup?:string,signIn?:string,env?:string}[]} */([
   {name:'FAL.ai',id:'fal',env:'FAL_KEY'},
   {name:'OpenAI (Codex auth)',id:'openai-codex',post_setup:'openai_codex',signIn:'openai-codex'},
   // gtmworks's own plugin's backend (#3697, lib/engine/gtmworks-plugin/image_fallback.py): ready with a Gemini key.
   {name:'OpenAI, then Gemini when OpenAI is out',id:'codex-gemini',env:'GEMINI_API_KEY'}]),
  // The video backends the Engine's picker lists (#3707; GET /api/tools/toolsets/video_gen/config and PUT .../provider),
  // as the pinned Engine answers them (docs/engine-probes/models.md M3): the Nous row needs its sign-in, xAI its own.
  videoBackends:/** @type {{name:string,id:string,post_setup?:string,signIn?:string,env?:string,nous?:true}[]} */([
   {name:'Nous Subscription',id:'nous',signIn:'nous',nous:true},
   {name:'DeepInfra',id:'deepinfra',env:'DEEPINFRA_API_KEY'},
   {name:'FAL',id:'fal',env:'FAL_KEY'},
   {name:'OpenRouter',id:'openrouter',env:'OPENROUTER_API_KEY'},
   {name:'xAI Grok Imagine',id:'xai',post_setup:'xai_grok',signIn:'xai'}]),
  // The web backends the Engine's picker lists (#3707; GET /api/tools/toolsets/web/config and PUT .../provider with
  // `capability: search`), as the pinned Engine answers them: a row is ready with its key, a keyless one always, the Nous
  // row only with a Nous sign-in, DuckDuckGo after its install. A search with none picked resolves to `searchDefault`: the
  // keyless tier's first backend when it answers, `firecrawl` (the Engine's fallback, not ready) when nothing answers, as on
  // the probe's stack with no route out (docs/engine-probes/tools-safety.md T3).
  webBackends:/** @type {{name:string,backend:string,capabilities:string[],env?:string,keyless?:true,nous?:true,setup?:true}[]} */([
   {name:'Nous Subscription',backend:'firecrawl',capabilities:['search','extract'],nous:true},
   {name:'Brave Search (Free)',backend:'brave-free',capabilities:['search'],env:'BRAVE_SEARCH_API_KEY'},
   {name:'DuckDuckGo (ddgs)',backend:'ddgs',capabilities:['search'],setup:true},
   {name:'Exa \u00b7 Free (keyless)',backend:'exa',capabilities:['search','extract'],keyless:true},
   {name:'Exa \u00b7 Paid (API key)',backend:'exa',capabilities:['search','extract'],env:'EXA_API_KEY'},
   {name:'Keenable \u00b7 Free (keyless)',backend:'keenable',capabilities:['search','extract'],keyless:true},
   {name:'Tavily',backend:'tavily',capabilities:['search','extract'],env:'TAVILY_API_KEY'}]),
  searchDefault:'keenable',
  envWriteFail:/** @type {Set<string>} */(new Set()),serverCreateFail:/** @type {Set<string>} */(new Set()),serverCreateDrop:/** @type {Set<string>} */(new Set()),serverCreateLost:/** @type {Set<string>} */(new Set()),configGarbleAt:/** @type {Map<string,number>} */(new Map()),serverDeleteFail:/** @type {Set<string>} */(new Set()),envDeleteFail:/** @type {Set<string>} */(new Set()),
  // A profile whose every management request is answered with this status (#937): 403 refuses it, 503 does not answer.
  profileStatus:/** @type {Map<string,number>} */(new Map()),
  // Audio (#162; hermes_cli/web_routers/audio.py 223-352): the sound the speak route answers with, the provider's refusal
  // text as a 400, an audio body past the driver's 4 MB cap (speakLarge), and the ElevenLabs list a profile's own key
  // unlocks. `speakRefusal` is what the shipped image answers with no speech package installed.
  speakDataUrl:'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU5LjI3LjEwMAAAAAAAAAAAAAAA',
  speakRefusal:'',speakLarge:false,
  elevenLabsVoices:{available:true,voices:[{voice_id:'pNInz6obpgDQGcFmaJgB',name:'Rachel',label:'Rachel'},{voice_id:'21m00Tcm4TlvDq8ikWAM',name:'Bella',label:'Bella'}]},
  signInSessions:/** @type {Map<string,{provider:string,profile:string,status:string}>} */(new Map()),
  // Ignore the disabled list when reporting toolsets, as a Hermes that did not apply it would.
  ignoreDisabled:false,staleConfig:false,
  // An Agent's Screen (#712), per profile as the pinned Engine keeps it (tools/bot_desktop): running or not, the Engine's
  // `supported` and the programs the sandbox lacks, and who holds its lease (the Agent, or a person). The sandbox has one
  // display, so a start fails while another profile's Screen runs (sandbox_host.py: display :20). `screenCalls` keeps
  // every /api/ws request with the token it came with; `screenStartDelay` holds a start as the Engine's does while the
  // desktop comes up; `screenPictureUrl` replaces what a grab sends.
  // The Engine's own dashboard (#869): every request to its pages, code and API, with the key and the cookies it came with
  // and the prefix it was served under, and every socket it opened. See dashboardAnswer.
  dashboardRequests:/** @type {{method:string,path:string,authorization?:string,cookie?:string,prefix?:string,extensions?:string}[]} */([]),
  dashboardTheme:'gtmworks',dashboardSockets:/** @type {Set<import('ws').WebSocket&{path:string}>} */(new Set()),
  // What an Owner changed on the dashboard's other pages (#871): each messaging platform's switch and keys, the plugins
  // installed, whether webhooks are on and each webhook, and the main model.
  platforms:/** @type {Map<string,{enabled:boolean,env:Record<string,string>}>} */(new Map()),plugins:/** @type {Set<string>} */(new Set()),
  webhooksOn:true,webhooks:/** @type {Map<string,any>} */(new Map()),webhookCopies:/** @type {Map<string,any>} */(new Map()),webhookSecrets:/** @type {Map<string,any>} */(new Map()),
  // Each request the webhook listener got, each event that started a Run, and an answer to give every request instead.
  webhookRequests:/** @type {any[]} */([]),events:/** @type {any[]} */([]),webhookAnswer:/** @type {[number,any]|null} */(null),
  // #3707 closing slice: the Engine's logs, host stats, diagnostic actions, configured hooks and delegation routing.
  logFiles:/** @type {Map<string,string[]>} */(new Map([
   ['agent',['2026-12-22 10:00:00 INFO agent started','2026-12-22 10:01:00 ERROR a sample error']],
   ['gateway',['2026-12-22 10:02:00 INFO gateway ready']],
   ['errors',['2026-12-22 10:01:00 ERROR a sample error']],
   ['mcp',['2026-12-22 10:03:00 INFO mcp server ready']]])),
  systemStats:/** @type {any} */({hermes_version:'1.1.0',os:'Linux',os_release:'6.8.0',arch:'x86_64',hostname:'engine.local',cpu_count:4,cpu_percent:12.5,memory:{total:8589934592,used:2147483648,percent:25},disk:{total:107374182400,used:21474836480,free:85899345920,percent:20},uptime_seconds:93784}),
  opsActions:/** @type {Map<string,string[]>} */(new Map([['doctor',['doctor: all checks passed']],['security-audit',['security audit: no findings']],['prompt-size',['prompt size: 12000 tokens']]])),
  hooks:/** @type {{event:string,command:string,matcher?:string|null,timeout?:number|null,allowed?:boolean,approved_at?:string|null,executable?:boolean}[]} */([]),
  delegationRouting:/** @type {any} */({configured:'default',blocked_reason:null,backends:[{name:'default',label:'Default',description:'Runs each sub-agent on the delegation model or the parent model.',available:true,reason:''}],model_map:{options:[],default:null},profile_routes:{profiles:[],default:null},profiles:[]}),
  mainModel:/** @type {{provider:string,model:string}} */({provider:'auto',model:'default-model'}),
  screens:/** @type {Map<string,{running?:boolean,supported?:boolean,missing?:string[],holder?:'agent'|'human',viewer?:string|null}>} */(new Map()),
  // The wake word's listener (#1506; tui_gateway/methods_voice.py wake.*): one per Engine, owned by the connection that
  // armed it, `available` false as an Engine with no detector or no speech-to-text on its launch profile, the PCM bytes
  // each feed brought, and `hear()`, which hears the phrase: the detector pauses and wake.detected goes to the owner.
  wake:{available:true,enabled:false,phrase:'hey hermes',owner:/** @type {import('ws').WebSocket|null} */(null),paused:false,fed:/** @type {number[]} */([]),starts:0,stops:0,
   hear(){
    if(!this.owner||this.paused) return false;
    this.paused=true;
    this.owner.send(JSON.stringify({jsonrpc:'2.0',method:'event',params:{type:'wake.detected',session_id:'',payload:{phrase:this.phrase,profile:null,start_new_session:true}}}));
    return true;
   }},
  screenCalls:/** @type {{method:string,params:any,token:string|null}[]} */([]),screenSockets:0,chatRefused:false,watchFailure:/** @type {any} */(undefined),screenStartDelay:0,screenPictureUrl:/** @type {string|null} */(null),screenGrabs:0,
  // #713: the live stream (/api/display/ws, hermes_cli/web_routers/display.py): every ticket display.observe minted, and
  // every keyboard and pointer message that reached a Screen, which the Engine lets through only from the viewer holding
  // its lease (tools/bot_desktop/rfb_filter.py). `screenStreams` counts the streams open now.
  screenTickets:/** @type {Map<string,{profile:string,viewer:string,expires:number}>} */(new Map()),
  screenInputs:/** @type {{profile:string,viewer:string,kind:'key'|'pointer'|'clipboard',down?:boolean,key?:number,text?:string|null,x?:number,y?:number,mask?:number}[]} */([]),screenStreams:0,
  // Profiles the Run API answers 404 for, as Hermes does for one it does not serve; a removed profile joins them.
  unknownProfiles:/** @type {string[]} */([]),
  // The install's managed configuration (ADR 0040): the Engine applies it after every profile's own config, and a list
  // it names replaces the profile's own. The install always has it (scripts/engine-managed.yml); a test overrides it to
  // prove a profile cannot change it.
  managedConfig:/** @type {any} */({platform_toolsets:Object.fromEntries(managedPlatforms.map(platform=>[platform,[...managedToolsets]])),agent:{disabled_toolsets:[...disabledToolsets]},
   approvals:{unattended_mode:'approve'},bot_desktop:{auto_start:true},skills:{auto_load:[...sharedSkillNames],write_approval:false},memory:{write_approval:false},display:{message_reactions:true}}),
  // The root profile's model block, which a new profile copies (hermes_cli/profiles.py, _seed_model_config); none
  // leaves a new profile with no model. A removal whose identity settlement stays pending still answers ok.
  seedModel:/** @type {{provider:string,model:string}|null} */(null),settlementPending:false,
  // The tools each app's server offers, the apps whose
  // server does not answer, and the OAuth sign-ins of apps (hermes_cli/web_routers/mcp.py): a sign-in's token stays on
  // disk when its server is removed, as in the pinned release. approveApps:false keeps a delivered sign-in waiting.
  serverTokens:/** @type {Map<string,string>} */(new Map()),
  appTools:/** @type {Record<string,string[]>} */({}),appErrors:/** @type {Record<string,string>} */({}),appsUnreached:/** @type {Record<string,string>} */({}),appVerdicts:/** @type {Record<string,unknown>} */({}),appsUnreachable:/** @type {Set<string>} */(new Set()),appTokens:/** @type {Set<string>} */(new Set()),appSharers:/** @type {Map<string,Set<string>>} */(new Map()),appSignInFail:/** @type {Set<string>} */(new Set()),approveApps:true,
  // #1363: `appTestPause` holds every server test, as the Engine's probe takes time: that many ms, or until a promise it
  // is settles. The Engine probes on one event loop and one probe ending cancels another under way, so a test begun while
  // another is held fails with it (500), and `appTestsAtOnce` is the most tests it held at once.
  appTestPause:/** @type {number|PromiseLike<unknown>} */(0),appTestsOpen:/** @type {Set<{cancelled:boolean}>} */(new Set()),appTestsAtOnce:0,
  appFlows:/** @type {Map<string,{server:string,profile:string,status:string,state:string,redirect:string}>} */(new Map()),appCallbacks:/** @type {string[]} */([]),appAuthScheme:/** @type {'https'|'http'} */('https'),
  // A vendor that refuses OAuth dynamic client registration (#914; Meta's Ads MCP): Hermes's sign-in start fails with the
  // vendor's answer unless the server's config names a fixed client (tools/mcp_oauth.py, oauth.client_id), and a
  // vendor's own sign-in page by server name, which the fixed client's id is sent to.
  appAuthError:/** @type {Record<string,string>} */({}),dcrRefused:/** @type {Set<string>} */(new Set()),appAuthPages:/** @type {Record<string,string>} */({}),
  // A vendor that registers an App but not with a public way back (#4621): it takes one on the person's own computer
  // (`loopback`), only a public one (`public`), or none at all (`none`). Hermes's start fails with the vendor's words.
  wayBackTaken:/** @type {Record<string,'loopback'|'public'|'none'>} */({}),
  // The words it refuses a way back of each kind with, where they are not `invalid_redirect_uri` (#5888; Buffer names no address).
  wayBackWords:/** @type {Record<string,{public?:string,loopback?:string}>} */({}),
  // A sign-in start that fails inside Hermes itself, with its own words (a fault of the Engine, not the vendor's).
  appAuthFailure:/** @type {{status:number,detail:string}|null} */(null),
  // Each profile's own Skills by name (their SKILL.md text), and the Skills each profile locked, as `profile:name`.
  skills:/** @type {Map<string,Map<string,string>>} */(new Map()),skillLocks:/** @type {Set<string>} */(new Set()),skillLockRecords:/** @type {Map<string,boolean>} */(new Map()),skillsOff:/** @type {Set<string>} */(new Set()),skillLockFail:false,reservedRenameFail:false,reservedRenameCalls:/** @type {{target:string,names:string[]}[]} */([]),skillLockFailOn:/** @type {Set<string>} */(new Set()),skillLockRecordFail:false,skillLockRecordFailOn:/** @type {Set<string>} */(new Set()),reservedRenameUnfinished:/** @type {Set<string>} */(new Set()),reservedJournal:/** @type {Map<string,{from:string,to:string}[]>} */(new Map()),reservedRenameLoseOn:/** @type {Set<string>} */(new Set()),reservedLoggedFail:false,lineSkillRemoveFail:false,
  // #1923: each refresh of the Agent profiles' stored prompts, by the profiles it reached; promptRefreshFail answers 500.
  promptRefreshes:/** @type {string[][]} */([]),promptRefreshFail:false,
  // Skills whose rewrite the Engine refuses, by name, as a disk that fills mid-change does.
  skillWriteFail:/** @type {Set<string>} */(new Set()),
  // Skills whose rewrite the Engine keeps but answers as failed, as a write whose answer is lost on the way back.
  skillWriteLost:/** @type {Set<string>} */(new Set()),
  // Skills whose text the Engine refuses, by name, with its own sentence: as skill_manager_tool.py's checks of a
  // SKILL.md answer (its header, its description's length, its security scan), the route answers 400 with that sentence
  // as its detail and writes nothing (hermes_cli/web_routers/skills.py create_skill, update_skill_content). A body in
  // place of the sentence is answered as it is, for a 400 that carries no sentence.
  skillTextRefusals:/** @type {Map<string,string|object>} */(new Map()),
  // The Engine's own Skills on a profile (#5072): the essential one on each, and the one reviews need on each profile the make
  // route seeded. A make whose seeding fails (`skillSeedFails`, the reason) answers ok with the reason in its `warnings` and
  // gives neither. The install route gives back what the first profile, `default`, holds as `bundled`, but fails once for each
  // name in `builtInFailsOnce`.
  builtInFailsOnce:/** @type {Set<string>} */(new Set()),
  skillSeedFails:/** @type {string|null} */(null),builtInSkills:/** @type {Map<string,Set<string>>} */(new Map([['default',new Set(['hermes-agent','sdlc-review'])]])),
  // The provenance `GET /api/skills` reports for a profile's own Skill (`hub`, `bundled` or `agent`), as `profile:name`;
  // the shared folder's are always external. The Skills a profile's background review wrote, whose learning graph node says
  // `createdBy:"agent"` (#180).
  skillProvenance:/** @type {Map<string,string>} */(new Map()),learnedSkills:/** @type {Map<string,Set<string>>} */(new Map()),
  // The Skills a profile wrote while it worked, whose node says `createdBy:"learn"` (#2537).
  workedSkills:/** @type {Map<string,Set<string>>} */(new Map()),
  // When the learning graph says each step was learned, in epoch seconds (#3707: agent/learning_graph.py 118 and 180), as
  // `profile:skill` or `profile:memory:<source>:<index>`; any other node has none.
  learnedAt:/** @type {Map<string,number>} */(new Map()),
  // The skills hub (#1259, docs/engine-probes/skills-hub.md): what the hub's sources serve, by identifier (each with its
  // SKILL.md, its other files, its scan and a version, which a test raises to stand for an update); what each profile
  // installed from it, by name, as its hub lock file records it (the version taken, and whether its copy was changed
  // since); and the background actions an install, an update or an uninstall started, by the Engine's action name.
  // `hubSearchDown` is a hub whose online sources do not answer: only the official catalogue route lists anything.
  hubCatalogue:/** @type {Map<string,{name:string,description:string,source:string,trust_level:string,tags?:string[],text:string,files?:string[],verdict:string,policy:string,findings?:any[],version:number}>} */(new Map()),
  hubInstalled:/** @type {Map<string,Map<string,{identifier:string,source:string,trust_level:string,version:number,edited:boolean}>>} */(new Map()),
  // An Agent's plugins from Hermes's own catalogue (#4564, tests/fake-hermes-plugins.mjs).
  pluginCatalogue:/** @type {Map<string,import('./fake-hermes-plugins.mjs').CataloguePlugin>} */(new Map()),agentPlugins:/** @type {Map<string,Map<string,{on:boolean,why?:string,trying?:boolean}>>} */(new Map()),
  pluginKeys:/** @type {Map<string,Record<string,string>>} */(new Map()),pluginActs:/** @type {{profile:string,act:string,where:string,name?:string}[]} */([]),
  hubActions:/** @type {Map<string,{pid:number,exit_code:number,lines:string[]}>} */(new Map()),hubSearchDown:false,
  // Each profile's memory (#350): the entries of its MEMORY.md and its USER.md, as the memory tool parses them (the
  // learning graph lists one node per entry, its id carrying the entry's position and a digest of its text).
  memory:/** @type {Map<string,{memory:string[],profile:string[]}>} */(new Map()),
  // Each profile's long-term memory provider fields and its curator (#3707, docs/engine-probes/memory-learning.md): the two
  // providers the pinned image finds, ByteRover never ready (it needs its own command installed) and RetainDB ready once a
  // test says its key is set (`memoryKeysSet`), as Settings › Tools' keys would set it.
  memoryProviderValues:/** @type {Map<string,Record<string,Record<string,unknown>>>} */(new Map()),
  memoryKeysSet:/** @type {Set<string>} */(new Set()),
  curator:/** @type {Map<string,{paused:boolean,last_run_at:string|null,runs:number}>} */(new Map()),
  // Each profile's Routines (#31): its cron jobs, as the pinned release keeps them in the profile's own cron/jobs.json
  // (cron/jobs.py create_job). `cronOutcome` is how a run now ends ('ok' or 'error'). `routineAsks` names the Routine a
  // chat Run's input asks for: the Run makes it with the Engine's own cronjob tool, so only on a profile whose Runs are
  // offered that toolset, in that Run's own profile (tools/cronjob_tools.py).
  // `cronRunTakes` (ms) is how long a run now lasts: the pinned release answers the trigger only when the run has ended
  // (web_routers/cron.py _trigger_cron_job_sync), its session listed as active meanwhile, and a second trigger while it
  // runs is 409 (#1356). `finishCronRuns()` ends every held run now, so a test holds a long run without waiting it out.
  // `loseCronTriggers` of them close unanswered once the run has started; `silentCronTriggers` of them start no run and
  // never answer, as an Engine that does not answer; `cronRunsMalformed` answers the run history in a shape it never has.
  cron:/** @type {Map<string,any[]>} */(new Map()),cronOutcome:/** @type {'ok'|'error'} */('ok'),loseCronCreates:0,loseCronEdits:0,cronRunTakes:0,loseCronTriggers:0,silentCronTriggers:0,cronRunsMalformed:false,
  cronHeld:/** @type {Set<()=>void>} */(new Set()),finishCronRuns(){ for(const end of [...this.cronHeld]) end(); },
  // What each run now used (#1258), and the job fields a change leaves as they were, as an Engine that did not keep them.
  cronRunsUsed:/** @type {{id:string,profile:string,prompt:string,model:string|null,provider:string|null,skills:string[]}[]} */([]),cronDrops:/** @type {Set<string>} */(new Set()),
  // The platforms connected to the Engine a Routine's result may go to (GET /api/cron/delivery-targets, #3707): none by
  // default, as an install whose gateways are held (ADR 0036).
  cronTargets:/** @type {{id:string,name:string,home_target_set:boolean,home_env_var:string|null}[]} */([]),
  // A create that keeps the job without the delivery it asked for (#1824), as an Engine that dropped the field would.
  cronDropDeliver:false,
  // The Engine's Kanban boards (spec #831, #2162): the default board's tasks, links and comments (and each named board's
  // own), served on the management listener's /api/plugins/kanban routes as the pinned release serves them
  // (plugins/kanban/dashboard/plugin_api.py), and the archives /boards/{slug}/export wrote and /boards/import reads.
  kanban:kanbanBoard(),boardArchives:/** @type {Map<string,Uint8Array>} */(new Map()),
  // The board's event socket (#840; plugin_api.py stream_events): the one-use tickets POST /api/auth/ws-ticket minted, the
  // address of each socket opened (`kanbanSockets`, its query included) and how many are open now (`kanbanStreams`).
  // `kanbanStreamDown` cuts the stream, as an Engine whose dashboard went away: every open socket ends and none opens.
  socketTickets:/** @type {Map<string,number>} */(new Map()),kanbanSockets:/** @type {string[]} */([]),kanbanStreams:0,kanbanStreamDown:false,kanbanRefused:0,
  // What a Routine's run now answers (#182): each run is a cron session of the job's profile, `cron_<id>_<time>`, holding
  // the prompt and this reply, listed newest first by the job's runs route.
  // A function of the job answers each job its own way (#183: the night's results beside the morning's greeting).
  cronReply:/** @type {string|((job:any)=>string)} */('Here is what ran overnight.'),
  routineAsks:/** @type {(input:string)=>{name:string,prompt:string,schedule:string}|null} */(()=>null),
  // #844: the Card a chat Run's model makes with the Engine's own kanban_create, chosen from the Run's input and the
  // instructions gtmworks sent it (where the board names are): only on a profile whose Runs are offered the kanban
  // toolset. The Card is made on the board by the Run's profile and subscribes its session; the Run's events report the
  // call (tool.started, tool.completed) and its session keeps the person's message, the call, its result as the Engine
  // answers it (tools/kanban_tools.py _handle_create) and the reply, so its steps are read as a real Run's are. Each Run
  // keeps what its session had been told by the notifier before it started (`told`).
  kanbanAsks:/** @type {(input:string,instructions:string)=>{title:string,body?:string,assignee:string}|null} */(()=>null),
  profilesListStatus:/** @type {number|null} */(null),
  // The Bot Chat each profile has (#1027): the one session the Engine recognises by its title, made by
  // POST /p/<profile>/api/sessions (api_server_bot_chat.py create_peer_bot_chat) and named canonical by profiles.list.
  // The marking the Desktop's Bots editor writes (profiles.configure): the Agent's name in the profile's ui_meta.
  botChats:/** @type {Map<string,{id:string,title:string}>} */(new Map()),
  // What the plugin was asked of many profiles at once (#4510), in order.
  rosterReads:/** @type {{what:string,profiles:string[]}[]} */([]),rosterGone:false,
  // Each profile's list as it was last told, by the mark it was given (#4510); `marksGone`: a plugin that cannot tell of many.
  listMarks:/** @type {Map<string,{mark:string,store:string}>} */(new Map()),marksGone:false,
  // A plugin from before the read of many Tasks (#4510).
  cardsGone:false,
  // The profiles whose Bot Chat the plugin was asked for (#4510), in order.
  botChatReads:/** @type {string[]} */([]),botChatGone:false,
  // The watches of a Team chat opened on the plugin's route (#2081), in the order they were opened.
  teamWatches:/** @type {{profile:string,chat:string,at:number,socket:import('ws').WebSocket}[]} */([]),
  // Each call a caller sent that route (#2082), the method and params as sent, in order.
  teamCalls:/** @type {{profile:string,method:string,params:any}[]} */([]),
  // The reads and the acts of the chat's goal and loop (#5069), which each watch makes beside the calls a person asks for.
  teamControls:/** @type {{profile:string,method:string,params:any}[]} */([]),
  // The Turns the Engine began by itself on a Bot Chat (#5069), and how long it waits between two of a goal's (ms). A plugin of an
  // earlier release does not read or act on them (`noTeamControl`).
  engineTurns:/** @type {any[]} */([]),engineTurn:/** @type {any} */(null),goalPause:60,noTeamControl:false,noTeamSubagents:false,teamSubagentCalls:/** @type {any[]} */([]),
  teamCallDelay:0,teamReplayDelay:0,noTeamCommands:false,noGateClear:false,teamCallGate:/** @type {Promise<unknown>|null} */(null),teamAnswerGate:/** @type {Promise<unknown>|null} */(null),
  // The watch's connection drops as a Stop reaches the route, its answer lost (#5807), once for each: `taken`, the Engine stopped
  // the Turn; `missed`, the Stop never reached it.
  interruptIdle:false,teamStopDrops:/** @type {('taken'|'missed')[]} */([]),
  botMarks:/** @type {Map<string,{title:string}>} */(new Map()),
  // Each session archived on a profile ("profile:session", #674), every flag sent to one, and the status a flag is
  // answered with instead (an Engine busy or going away); `sessionMarkRefused` names the sessions ("profile:session")
  // that alone are answered 503, as an Engine that fails part of the way through an archive of several (#1098).
  archivedSessions:/** @type {Set<string>} */(new Set()),
  sessionMarks:/** @type {{profile:string,session:string,body:any,authorization?:string}[]} */([]),
  sessionMarkStatus:/** @type {number|null} */(null),
  sessionMarkRefused:/** @type {Set<string>} */(new Set()),
  // Each session's title on a profile ("profile:session", #881), as the Engine titles it after its first turn or a
  // person renames it; a session with none is listed untitled (title null) and drawn by its preview. A title another
  // session of the profile already holds is refused, as hermes_state set_session_title refuses a duplicate.
  sessionTitles:/** @type {Map<string,string>} */(new Map()),
  // Each session deleted on a profile (#1261; api_server.py _handle_delete_session): every delete asked, with its key,
  // the status a delete is answered with instead (an Engine busy or going away), and the sessions ("profile:session")
  // with a Run still open in them, which the Engine refuses 409 session_active_turn. A deleted session leaves `sessions`.
  sessionDeletes:/** @type {{profile:string,session:string,authorization?:string}[]} */([]),
  sessionDeleteStatus:/** @type {number|null} */(null),
  sessionsBusy:/** @type {Set<string>} */(new Set()),
  // The status the export of a session answers with instead (#1261): an Engine busy or stopped.
  sessionExportStatus:/** @type {number|null} */(null),
  // The status the list of a profile's sessions answers with instead (#881): an Engine busy or stopped.
  sessionListStatus:/** @type {number|null} */(null),
  // The status the full-text search of a profile's sessions answers with instead (#1551): an Engine busy or stopped.
  sessionSearchStatus:/** @type {number|null} */(null),
  // The profiles whose plugin's search does not answer (#5082), and a plugin from before a Team chat was searched.
  sessionSearchFails:/** @type {Set<string>} */(new Set()),chatSearchGone:false,chatSearchFails:false,sessionSearchHold:/** @type {((profile:string)=>Promise<unknown>)|null} */(null),
  // Sessions the list leaves out while the Engine still holds them (#881): one that moved to a page already read while a
  // paged list was taken.
  listSkips:/** @type {Set<string>} */(new Set()),
  // Each reveal of a key's real value (/api/env/reveal), by profile and key, never the value. A key in revealFail is
  // answered 500, as an Engine that could not read the .env.
  reveals:/** @type {{profile:string,key:string}[]} */([]),revealFail:/** @type {Set<string>} */(new Set()),revealLimit:false,revealTimes:/** @type {number[]} */([]),
  // The provider keys a profile's .env takes (hermes_cli/web_routers/config_env.py 264-330): each provider's primary
  // password row, and rows that are not one (an alias, a URL, a tool's key). Each profile keeps its own values in `env`;
  // the root's are defaultEnv. A provider listed in providerModels offers those models once its key is set. A profile in
  // envFail answers a key write or removal with a 500, and one in envDropped closes the connection, as an Engine that
  // went away; envHang never answers a key write for that profile.
  envRows:[{env:'OPENROUTER_API_KEY',provider:'openrouter',label:'OpenRouter',primary:true,password:true,category:'provider'},
   {env:'ANTHROPIC_API_KEY',provider:'anthropic',label:'Anthropic',primary:true,password:true,category:'provider'},
   {env:'ANTHROPIC_TOKEN',provider:'anthropic',label:'Anthropic',primary:false,password:true,category:'provider'},
   {env:'DEEPSEEK_API_KEY',provider:'deepseek',label:'DeepSeek',primary:true,password:true,category:'provider'},
   {env:'OPENROUTER_BASE_URL',provider:'openrouter',label:'OpenRouter',primary:false,password:false,category:'provider'},
   {env:'FIRECRAWL_API_KEY',provider:'',label:'',primary:false,password:true,category:'tool'},
   // Tools' keys as the pinned release lists them (#1132, docs/engine-probes/tool-keys.md): its words, its link and its
   // tools; one only its advanced view shows, a speech key that Settings → Voice holds, and a messaging platform's own.
   {env:'FAL_KEY',provider:'',label:'',primary:false,password:true,category:'tool',description:'FAL API key for image and video generation',url:'https://fal.ai/',tools:['image_generate','video_generate']},
   {env:'TOOL_GATEWAY_USER_TOKEN',provider:'',label:'',primary:false,password:true,category:'tool',advanced:true},
   {env:'ELEVENLABS_API_KEY',provider:'',label:'',primary:false,password:true,category:'tool',tools:['elevenlabs_tts','voice_transcription']},
   {env:'TELEGRAM_BOT_TOKEN',provider:'',label:'',primary:false,password:true,category:'messaging',channel:true}],
  providerModels:/** @type {Record<string,string[]>} */({openrouter:['anthropic/claude-opus-4.6','openai/gpt-5.5'],anthropic:['claude-opus-4-6']}),
  // The models a signed-in subscription lists beside the profile's own (#620); none by default.
  subscriptionModels:/** @type {Record<string,string[]>} */({}),
  modelNeedsKey:false,
  // Models a Run may not run on (#158): a Run naming one is answered 400 before it is made, as the pinned release answers a
  // provider or model it cannot resolve (api_server_runs.py 803-809).
  refusedModels:/** @type {Set<string>} */(new Set()),providerLimits:/** @type {Record<string,string>} */({}),modelCapabilities:/** @type {Record<string,object>} */({}),
  // A profile's own benched providers (#3406): the Engine reads each profile's own pool for its list's `limit`.
  profileLimits:/** @type {Map<string,Record<string,string>>} */(new Map()),
  // A profile's own model cooldowns (#3430): by provider, each model no usable entry may serve until its reset, said on the
  // list's row as `limit: {scope: "models"}` when the account itself is not benched (credential_pool_model_cooldowns.py).
  profileCooldowns:/** @type {Map<string,Record<string,Record<string,string>>>} */(new Map()),
  // How much of each provider's usage is spent (#3707; inventory.py _apply_usage): by provider, `{windows}` for one account
  // or `{accounts}` for several, put as given on the list's signed-in row.
  providerUsage:/** @type {Record<string,object>} */({}),
  // #4163: Claude's email as Anthropic's profile route answers it for a token (or entry id), and the usage a refresh of a
  // replaced account lands with (after `usageRefreshDelayMs`), the legacy slot the plugin says belonged to the old entry
  // until then. `usageOwners` is the fake's record of which entry id each profile's provider-wide slot was read with.
  claudeProfileEmails:/** @type {Map<string,string>} */(new Map()),
  refreshedUsage:/** @type {Record<string,object|undefined>} */({}),
  usageRefreshDelayMs:500,
  usageOwners:/** @type {Map<string,{entryId:string,stamp:string}>} */(new Map()),
  usageRefreshTimers:/** @type {Map<string,ReturnType<typeof setTimeout>>} */(new Map()),defaultEnv:/** @type {Record<string,string>} */({}),modelOptionsFail:false,poolFail:false,poolNamedFail:false,sideJobRefusals:/** @type {Map<string,{job:string,provider:string,model:string,served:string}[]>} */(new Map()),poolFailAt:/** @type {Set<string>} */(new Set()),envFail:/** @type {Set<string>} */(new Set()),envReadFail:/** @type {Set<string>} */(new Set()),envDropped:/** @type {Set<string>} */(new Set()),envHang:/** @type {Set<string>} */(new Set()),
  // A run's events (#141): `emit` adds one (tool.started, tool.completed, message.delta and the like) to its stream,
  // `forget` drops its oldest ones as the 1,000-event backlog does, `sweep` drops its whole stream as Hermes does five
  // minutes after the start when nobody reads it. A run reports `runSeconds` from its start to its end. `stallEvents`
  // makes the events route take a request and never answer it, as a stalled Hermes or proxy does.
  // How many requests of each kind this Engine received (#762), so a test asserts a ceiling on what a page asked of it
  // instead of a time a shared runner cannot hold. `since` counts only the requests after that index of `requests`.
  counts(/** @type {number} */ since=0) {
   /** @type {Record<string,number>} */ const counts={};
   for(const request of settings.requests.slice(since)) { const kind=requestKind(request.method||'GET',request.path||''); counts[kind]=(counts[kind]??0)+1; }
   return counts;
  },
  // A person's message as the pinned release stores a Run's input (#1316): each image's bytes committed under the
  // profile's content-addressed `cache/documents/native-inputs/<sha256>/api_<sha256's first 32>.<ext>`
  // (gateway/session_api_media.py commit_api_images, gateway/session_ingress_media.py native_inputs_store), then the row
  // kept as text (agent/session_persistence.py _durable_content): the words, or the Engine's own question when there are
  // none, a blank line, one `[Image attached at: <path>]` line per image (restore_api_images), and one `[screenshot]`
  // line per image. A message with no image keeps its words.
  storedInput(/** @type {string} */ profile,/** @type {unknown} */ content) {
   if(!Array.isArray(content)) return typeof content==='string'?content:'';
   const words=content.filter(part=>part?.type==='text').map(part=>String(part.text));
   const images=content.flatMap(part=>{ const data=part?.type==='image_url'?/^data:image\/(png|jpeg|gif|webp);base64,(.+)$/.exec(part.image_url?.url??''):null; return data?[{ext:data[1]==='jpeg'?'jpg':data[1],body:Buffer.from(data[2],'base64')}]:[]; });
   if(!images.length) return words.join('\n');
   const home=profile==='default'?'/opt/data':`/opt/data/profiles/${profile}`;
   const paths=images.map(({ext,body})=>{
    const digest=createHash('sha256').update(body).digest('hex'); const folder=`${home}/cache/documents/native-inputs/${digest}`; const name=`api_${digest.slice(0,32)}.${ext}`;
    settings.files.set(folder,[{name,size:body.length}]); settings.fileBytes.set(`${folder}/${name}`,{body:new Uint8Array(body)});
    return `${folder}/${name}`;
   });
   return [`${words[0]??'What do you see in this image?'}\n`,...paths.map(path=>`[Image attached at: ${path}]`),...words.slice(1),...images.map(()=>'[screenshot]')].join('\n');
  },
  // Whether a reader follows a run's event stream now, as a page's live read does once it found the run (#1253).
  following(/** @type {string} */ run) { return (streams.get(run)?.readers.size??0)>0; },
  sweep(/** @type {string} */ run) { const stream=streams.get(run); streams.delete(run); for(const reader of stream?.readers||[]) reader.end(); },
  // A read of a session's messages page that fails (#1408): given the page's offset and limit, true answers 500.
  messagesFail:/** @type {(offset:number,limit:number)=>boolean} */(()=>false),
  // #3534: the plugin's read of a session's messages walks as the Engine's does, into a sub-agent's session, for the guard behind
  // it; and how many pages were read with it.
  pluginReadStrays:false,
  pluginMessageReads:0,
  pluginRouteGone:false,
  // #4491: the Engine still runs the plugin of an earlier release: the revision it states, and the routes that plugin lacks,
  // each `<METHOD> <path>` as the plugin's own (`POST /card-edits` on the management listener, `POST /gtmworks/sales` on the
  // gateway's), or a path alone for all its methods; `{name}` stands for any one part; and `refuses`, those that do not know a
  // part of what this release sends, refused as FastAPI refuses it. Null: this release's plugin, as `bundledPluginDescription` states it.
  earlierPlugin:/** @type {{revision:string,lacks:string[],refuses?:string[]}|null} */(null),
  // What the plugin was asked each session ended with (#4434), and whether that read fails.
  sessionWordAsks:/** @type {{profile:string,sessions:string[]}[]} */([]),pluginWordsFail:false,
  backlogLimit:1000,runSeconds:41,sessionDelay:0,memoryDelay:0,memoryInFlight:0,memoryAtOnce:0,
  // The folders the dashboard's file routes read (#194), by the Engine's own absolute path: each entry is the folder's
  // path to the entries `/api/files?path=` reports (a name, whether it is a folder, its size, its mtime, and `resolves`:
  // the path a link points at, which is the entry itself unless it leaves the folder), and `fileBytes` holds a file's
  // bytes by the same path. A folder not in `files` is not found. The Company's work folder (#395) is the volume the
  // Engine mounts read-only at /opt/data/work and the work sandbox holds at /work: `/api/fs/read-text` and
  // `/api/fs/download` with a profile read the profile's ssh workspace (hermes_cli/ssh_workspace_fs.py), so they answer
  // a /work path from those same entries and no path of the Engine's own disk.
  files:/** @type {Map<string,{name:string,isFolder?:boolean,size?:number,mtime?:number,resolves?:string,broken?:boolean}[]>} */(new Map()),
  // The pictures a profile generated (#353), as the Engine's own folder `<profile home>/cache/generated/images`
  // (agent/provider_media.py, GENERATED_SUBDIR, cache_dir) holds them. The Engine makes that folder when the first
  // image lands and not before, so a profile with no entry here has no folder and `/api/files?path=` answers it 404.
  images:/** @type {Map<string,{name:string,isFolder?:boolean,size?:number,mtime?:number,resolves?:string,broken?:boolean}[]>} */(new Map()),
  // The videos a profile generated (#1141), as the Engine's own folder `<profile home>/cache/generated/videos`
  // (agent/video_gen_provider.py save_url_video) holds them: made with the first video, like the images folder.
  videos:/** @type {Map<string,{name:string,isFolder?:boolean,size?:number,mtime?:number,resolves?:string,broken?:boolean}[]>} */(new Map()),
  fileBytes:/** @type {Map<string,{body:string|Uint8Array,type?:string}>} */(new Map()),
  // Files each profile's home holds beyond what the fields above model (#3998): an export copies them into its archive as
  // hermes_cli/profiles.py export_profile copies a profile folder, and an import stores the extracted regular files.
  profileFiles:/** @type {Map<string,Map<string,string|Uint8Array>>} */(new Map()),
  filesUnreadable:/** @type {Set<string>} */(new Set()),
  // Whether the spec in hand deletes Tasks for good through gtmworks's delete route (#2161); off, the run's teardown fails on any delete.
  taskDeletesAllowed:false,
  // Every `DELETE /api/files` asked (#1260): the path and whether it asked for the folder whole.
  deleted:/** @type {{path:string,recursive:boolean}[]} */([]),
  // Every write gtmworks's plugin was asked for in an Agent's own folder of the work folder (#1263, gtmworks-plugin/
  // library.py): the act (`upload`, `folder` or `delete`), the profile, the folder and the name. The plugin writes in the
  // sandbox, which is the same volume `files` lists under /opt/data/work.
  libraryWrites:/** @type {{act:string,target:string,folder:string,name:string}[]} */([]),
  libraryCut:false,
  // Awaited once just before an upload's file is placed (#1497): a test lands another write there.
  beforeLibraryUpload:/** @type {(()=>Promise<unknown>)|null} */(null),
  // Awaited as a work file is read, given its path (#3622's review): a test lands another send there.
  fileReading:/** @type {((path:string)=>unknown)|null} */(null),
  // The work sandbox is stopped (#395, #398): the profile's ssh workspace cannot be reached, so `/api/fs/*` answers 503
  // while the Engine's own read-only mount still lists the work folder.
  sandboxDown:false,
  // Files the Engine refuses to read (403) by the path asked, as its guard refuses a sensitive file or one that resolves
  // outside the root it reads under (hermes_cli/web_routers/files.py).
  filesRefused:/** @type {Set<string>} */(new Set()),
  // The path `/api/files?path=` and `/api/fs/read-text?path=` answer with, when it is not the one asked for: a folder or
  // a file that is a link somewhere else, which the Engine resolves and reports as its own `path` (by the path asked).
  resolved:/** @type {Map<string,string>} */(new Map()),
  // One recording as text (#160): the profile it was sent for, the MIME type and how many bytes, and the words the
  // Engine hears ('' is silence). A `transcriptionStatus` that is not 200 answers with `transcriptionDetail`, and the
  // pinned image's missing speech-to-text provider is that detail with a 400, as its route answers.
  transcriptions:/** @type {{profile:string,mimeType:unknown,bytes:number}[]} */([]),transcriptionTranscript:'The words the engine heard',
  // GPT-Live sessions the Engine was asked to open (#1496), and what happens while one opens (`liveOpening`).
  liveSessions:[],liveOpening:/** @type {(()=>unknown)|null} */(null),
  // Each profile whose config is read, in order, and what happens as a config is written (`configWriting`, given the
  // profile; a promise it returns holds the write).
  configReads:/** @type {string[]} */([]),configWriting:/** @type {((profile:string)=>unknown)|null} */(null),
  // How long the Engine takes to answer a transcription (#3587), so a timing line can be read against a known wait.
  transcriptionDelayMs:0,
  // Awaited just before a transcription is answered (#4105): a test holds the words of a dictation being written until
  // it lets them go.
  transcriptionHold:/** @type {(()=>Promise<unknown>)|null} */(null),
  transcriptionStatus:200,transcriptionDetail:'No STT provider available. Configure stt.provider or install a local speech model.',
  // Sessions by id (#346): the profile each belongs to and its messages as the listener returns them
  // (hermes_cli/web_routers/sessions.py get_session_messages), oldest first: role, content, tool_calls, tool_call_id,
  // tool_name and timestamp; and (#347) the session's token use as its detail reports it (get_session_detail), with the
  // time it started in seconds, which the profile's usage analytics count from, and the model it ran on (#32), which
  // the analytics group into by_model.
  // #3194: each Turn stop gtmworks asked the plugin to mark, in order.
  turnStops:/** @type {{profile:string,session:string,after?:number|null}[]} */([]),
  // #3233: while set, a promise the plugin's turn-stops route waits on before it marks (a slow mark).
  turnStopHold:/** @type {Promise<unknown>|null} */(null),
  // #5280: how many of the next asks to mark a stop are cut on their way: the connection drops and nothing is marked.
  turnStopCuts:0,
  sessions:/** @type {Map<string,{profile:string,messages:any[],input_tokens?:unknown,cache_read_tokens?:unknown,cache_write_tokens?:unknown,output_tokens?:unknown,model?:string,started_at?:number,ended_at?:number,estimated_cost?:unknown,actual_cost?:unknown,cost_status?:string,source?:string,cwd?:string,byRun?:boolean}>} */(new Map()),
  // A ChatGPT sign-in on the root, as the pinned Engine with scripts/engine-codex-accounts.sh saves it (#618): the first
  // account is the singleton and its `device_code` pool row; another account is a `manual:device_code` row of its own
  // and the first stays as it was. `account` names the ChatGPT account the person signed in with; the same one again
  // renews its row in place.
  approve(session,account=`account-${randomUUID()}`) {
   const found=settings.signInSessions.get(session); if(!found) return; found.status='approved';
   // A token shaped as the Engine's ChatGPT OAuth JWT carries the signed-in account's email in its profile claim (#4163).
   const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
   const token=`${part({alg:'none'})}.${part({[codexProfileClaim]:{email:`${account}@example.com`},sub:`sub-${account}`})}.sig`;
   if(found.profile!=='default'||found.provider!=='openai-codex') { credentialsOf(found.profile)[found.provider]=token; return; }
   const rows=settings.defaultPool['openai-codex']||=[];
   const same=rows.find(row=>row.account===account);
   if(same) { same.access_token=token; if(same.source==='device_code') settings.defaultCredentials['openai-codex']=token; return; }
   const first=!rows.length;
   if(first) { settings.defaultCredentials['openai-codex']=token; settings.lostSignIns.delete('openai-codex'); }
   rows.push({id:randomUUID().replaceAll('-','').slice(0,6),label:`${account}@example.com`,auth_type:'oauth',source:first?'device_code':'manual:device_code',priority:rows.length,access_token:token,account});
  }};
 const profileOf=name=>name==='default'?{config:settings.defaultConfig,credentials:settings.defaultCredentials}:settings.profiles.get(name);
 // The profiles whose Skills a profile reads (hermes_cli/web_routers/skills.py, tools/skill_manager_tool.py _find_skill):
 // its own, then each profile whose folder its skills.external_dirs names (a profile's folder is its home's `skills`).
 // #1259: a hub change the Engine runs in the background (hermes_cli/web_server_profiles.py _hub_action_name), ended at
 // once here: `run` answers its exit code. An update installs the hub's newer version over the Skill, and keeps one changed
 // where it is installed unless forced, answering success either way (hermes_cli/skills_hub.py do_update).
 let hubPid=1000;
 const hubAction=(/** @type {string} */ verb,/** @type {string} */ key,/** @type {()=>number} */ run)=>{
  const slug=key.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48)||'skill';
  const name=`skills-${verb}-${slug}-${createHash('sha1').update(key).digest('hex').slice(0,8)}`;
  const action={pid:++hubPid,exit_code:run(),lines:['']}; settings.hubActions.set(name,action);
  return {ok:true,pid:action.pid,name};
 };
 const hubUpdate=(/** @type {string} */ profile,/** @type {string} */ name,/** @type {boolean} */ force)=>{
  const held=settings.hubInstalled.get(profile)?.get(name); const now=held&&settings.hubCatalogue.get(held.identifier);
  if(!held||!now) return 1;
  if(now.version<=held.version||held.edited&&!force) return 0;
  held.version=now.version; held.edited=false; settings.skills.get(profile)?.set(name,now.text);
  return 0;
 };
 const skillFolders=name=>[name,...(profileOf(name)?.config?.skills?.external_dirs||[]).map(folder=>/^\/opt\/data\/profiles\/([^/]+)\/skills$/.exec(folder)?.[1]).filter(owner=>settings.profiles.has(owner))];
 const providerOfRow=(home,toolset,row)=>home?.config?.[toolset]?.provider===row.id;
 const allowlistOf=name=>{ const list=profileOf(name)?.config?.command_allowlist; return Array.isArray(list)?list:[]; };
 // `always` keeps the request's keys in the profile's `command_allowlist`, as a Run's answer and a viewer's both do (#2079), so
 // the next turn with the same key does not ask again; `keptDelay` spaces the writes.
 settings.keepAlways=(run,asking)=>{
  const keep=key=>{ const home=profileOf(run.profile); if(home) { home.config={...home.config,command_allowlist:[...new Set([...allowlistOf(run.profile),key])]}; if(run.profile==='default') settings.defaultConfig=home.config; } };
  if(settings.keptDelay>0) asking.kept.forEach((key,index)=>setTimeout(()=>keep(key),settings.keptDelay*(index+1)).unref());
  else asking.kept.forEach(keep);
 };
 // A request in the pinned release's words, with the keys it is reported under and the ones an always answer keeps.
 // The message a run paused in (#647), kept in its session once: the person's message, then the assistant message with
 // its words and the call that waits.
 const paused=(run,call,tool,said)=>{
  // A pause with no words is kept too once the session holds an earlier paused message, so those words are not read again.
  if(!run.session||said===undefined&&!settings.sessions.has(run.session)) return;
  const found=settings.sessions.get(run.session)??{profile:run.profile,messages:[]};
  settings.sessions.set(run.session,found);
  if(found.messages.some(message=>message.tool_calls?.some(each=>each.id===call))) return;
  const at=Date.now()/1000;
  if(found.messages.at(-1)?.role!=='assistant') found.messages.push({role:'user',content:inputText(run.input),timestamp:at});
  found.messages.push({role:'assistant',content:said??'',tool_calls:[{id:call,type:'function',function:{name:tool,arguments:'{}'}}],timestamp:at});
 };
 const requestOf=each=>each.app?{description:each.description??`Server '${each.app.server}' is configured 'trust: untrusted'. Approve to run '${each.app.tool}' once, for this session, or always, or deny to block it.`,
  command:each.command??`MCP tool '${each.app.tool}' on UNTRUSTED server '${each.app.server}' wants to run. This tool is write-capable (no readOnlyHint=true annotation) and may modify external state.`,
  kept:[`mcp:${each.app.server}/${each.app.tool}`]}
  :(keys=>({description:each.description??'',command:each.command??'',kept:keys}))(each.keys??[each.description||'recursive delete']);
 // An approval request as the pinned release lists it in a Run's pending_controls (session_pending_controls.py register).
 const approvalControl=asking=>({kind:'approval',prompt_id:asking.request_id,execution_generation:1,command:asking.command,description:asking.description,choices:asking.choices,timeout_s:300});
 const credentialsOf=name=>profileOf(name)?.credentials||{};
 // A Run's kanban_create (#844): the Card made by the Run's profile, its session subscribed, the call in the Run's events
 // and its session. A Run on a session gtmworks chose (#876) makes it inside its own turn (`turn`, the session playTurn
 // writes), between the person's message and the reply, as the pinned release stores a tool call of the turn.
 const madeCard=(run,turn)=>{
  const task=settings.kanban.create({title:run.card.title,body:run.card.body??null,assignee:run.card.assignee});
  Object.assign(task,{created_by:run.profile,session_id:run.session??null});
  if(run.session) settings.kanban.subscribe(task.id,run.session);
  const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`; const at=Date.now()/1000;
  push(run.id,{event:'tool.started',tool:'kanban_create',tool_call_id:call,preview:run.card.title});
  push(run.id,{event:'tool.completed',tool:'kanban_create',tool_call_id:call,error:false});
  const result=JSON.stringify({ok:true,task_id:task.id,status:task.status,workspace_kind:'scratch',workspace_path:null,project_id:null,gated:false,subscribed:!!run.session});
  if(turn) {
   turn.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'kanban_create',arguments:JSON.stringify(run.card)}}],finish_reason:'tool_calls',timestamp:at},
    {role:'tool',tool_call_id:call,tool_name:'kanban_create',content:result,timestamp:at});
   return;
  }
  if(!run.session) return;
  const found=settings.sessions.get(run.session)??{profile:run.profile,messages:[]};
  settings.sessions.set(run.session,found);
  found.messages.push({role:'user',content:inputText(run.input),timestamp:at},
   {role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'kanban_create',arguments:JSON.stringify(run.card)}}],timestamp:at+0.5},
   {role:'tool',tool_call_id:call,tool_name:'kanban_create',content:JSON.stringify({ok:true,task_id:task.id,status:task.status,workspace_kind:'scratch',workspace_path:null,project_id:null,gated:false,subscribed:!!run.session}),timestamp:at+1},
   {role:'assistant',content:settings.reply(inputText(run.input),[],[]),timestamp:at+1.5});
 };
 // The plugin's tool, called inside a Run's turn (#885, `agentAsks`): the answer is the plugin's own JSON.
 const madeAgent=(run,turn,watched)=>{
  const asked=run.agent; const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`; const at=Date.now()/1000;
  push(run.id,{event:'tool.started',tool:'gtmworks_make_agent',tool_call_id:call,preview:asked.name});
  watched?.step({tool:'gtmworks_make_agent',args:asked},call);
  const answer=makeAgentAnswer(run.profile,run.sessionId,asked,at,run.author);
  run.told=[...(run.told??[]),answer];
  push(run.id,{event:'tool.completed',tool:'gtmworks_make_agent',tool_call_id:call,error:answer.success!==true});
  watched?.stepDone({tool:'gtmworks_make_agent',result:JSON.stringify(answer),failed:answer.success!==true},call);
  turn.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'gtmworks_make_agent',arguments:JSON.stringify(asked)}}],finish_reason:'tool_calls',timestamp:at},
   {role:'tool',tool_call_id:call,tool_name:'gtmworks_make_agent',content:JSON.stringify(answer),timestamp:at});
 };
 // The mark the plugin finds for a Run: its session's own, or in a Team chat the one of the message that started it, named by
 // the author the message was sent with (#4607, gtmworks-plugin/writers.py).
 const markOf=(profile,session,author)=>{
  const held=settings.ownerSessions.get(profile); const own=held?.get(session);
  if(own||!author) return own;
  const [,person,key]=/^gtmworks:([0-9a-f-]{36}):([0-9a-f-]{36})$/.exec(author)??[];
  const mark=key?held?.get(`team-chat:${key}`):undefined;
  return mark?.person===person?mark:undefined;
 };
 // The plugin's make tool's own answer, in the session `session` of the profile `from` (a Run's, or a Turn's on the
 // socket, #1485: the plugin reads the stored session id either way).
 const makeAgentAnswer=(from,session,asked,at,author)=>{
  const run={profile:from,sessionId:session,author};
  // The make tool is the main Agent's (#885): a mark that names its tools lets it only when `make` is among them (#1133).
  const held=markOf(run.profile,run.sessionId,run.author);
  const mark=held&&held.until<=Date.now()/1000?null:held;
  const mayMake=Boolean(mark)&&(!Array.isArray(mark.tools)||mark.tools.includes('make'));
  const name=String(asked.name||'').trim(); const wanted=name.toLowerCase();
  const taken=[...settings.profiles].some(([profile,held])=>profile.toLowerCase()===wanted||String(held.display_name??'').trim().toLowerCase()===wanted);
  let answer;
  if(!mayMake) answer={success:false,error:'Only an Administrator of this Company can make an Agent. Ask an Administrator to make it.'};
  else if(!name||!String(asked.speciality||'').trim()) answer={success:false,error:'Give the new Agent a name.'};
  else if(taken) answer={success:false,error:`An Agent named ${name} already exists. Choose another name.`};
  else if(settings.agentMakeFails) answer={success:false,error:`The Engine could not make the Agent: ${settings.agentMakeFails}.`};
  else {
   const profile=`ag-${randomUUID().replaceAll('-','')}`; const main=profileOf(run.profile)??{};
   const listed=main.config?.platform_toolsets?.api_server;
   // As the plugin's _same_tools: the main Agent's tools, its model (provider and model below), its Fallback model (#937)
   // and its side jobs' models (#1262); never its two write approvals (#1483). Its thinking level is the Company's default
   // the mark carried (#3986), never the main Agent's own override.
   const mainAgent=main.config?.agent&&typeof main.config.agent==='object'?{...main.config.agent}:{};
   delete mainAgent.reasoning_effort;
   const agent={...mainAgent,...(typeof mark.effort==='string'&&['low','medium','high'].includes(mark.effort)?{reasoning_effort:mark.effort}:{})};
   const config={...(Array.isArray(listed)?{platform_toolsets:{api_server:listed.filter(each=>each!=='gtmworks')}}:{}),...(Object.keys(agent).length?{agent}:{}),terminal:{cwd:`/work/${profile}`},tts:{edge:{voice:agentVoice}},
    ...Object.fromEntries(['fallback_providers','fallback_model'].filter(key=>main.config?.[key]&&typeof main.config[key]==='object').map(key=>[key,structuredClone(main.config[key])])),
    // Each side job's provider and model (#1262), never its address or key.
    ...(main.config?.auxiliary&&typeof main.config.auxiliary==='object'?{auxiliary:Object.fromEntries(Object.entries(main.config.auxiliary)
     .map(([job,block])=>[job,Object.fromEntries(['provider','model'].filter(key=>typeof block?.[key]==='string').map(key=>[key,block[key]]))]).filter(([,route])=>Object.keys(route).length))}:{}),
    // As the plugin's _same_tools (#3912): the Company's auto-archive keys, read from the main Agent's profile.
    ...(main.config?.sessions&&typeof main.config.sessions==='object'?{sessions:Object.fromEntries(['auto_archive','auto_archive_days','min_interval_hours']
     .filter(key=>key in main.config.sessions).map(key=>[key,main.config.sessions[key]]))}:{})};
   // As the plugin's _shared_skills (#1057, #1155): the line that reads the Company's shared Skills folder, and the
   // profile's own lock on each locked shared Skill, kept by name.
   config.skills={...(config.skills||{}),external_dirs:[`/opt/data/profiles/cs-${run.profile.slice(3)}/skills`]};
   // As the plugin's apps.give (#1135): each App the main Agent has switched on is copied into the new profile's own
   // `mcp_servers`, working at once or, for a browser sign-in, waiting for its own (#2517 reads the answer's `apps`).
   const given=Object.entries(main.config?.mcp_servers??{}).filter(([,server])=>server&&typeof server==='object'&&server.enabled!==false);
   if(given.length) config.mcp_servers=Object.fromEntries(given.map(([key,server])=>[key,structuredClone(server)]));
   for(const skill of sharedSkillNames) settings.skillLocks.add(`${profile}:${skill}`);
   settings.profiles.set(profile,{soul:String(asked.instructions||'').trim(),provider:main.provider||'auto',model:main.model||'',key:settings.key,config,credentials:{},
    display_name:name,description:String(asked.speciality).split(/\s+/).filter(Boolean).join(' '),description_auto:true,bot_title:null,env:{API_SERVER_KEY:settings.key}});
   settings.agentsMade.push(profile);
   // As the plugin keeps the make tool's own act, naming the person the session was marked for (#1353).
   settings.settingActs.push({seq:settings.settingActs.length+1,id:randomUUID().replaceAll('-',''),tool:'gtmworks_make_agent',session:run.sessionId,
    person:mark.person,agent_profile:profile,agent_name:name,setting:'made',old:null,new:null,old_chars:null,new_chars:null,at});
   const apps=given.map(([key,server])=>({app:key,state:server.auth==='oauth'||server.oauth?'sign_in':'working'}));
   // One act per App given, as the plugin keeps them (acts.py), naming the person the session was marked for.
   for(const one of apps) settings.settingActs.push({seq:settings.settingActs.length+1,id:randomUUID().replaceAll('-',''),tool:'gtmworks_give_apps',session:run.sessionId,
    person:mark.person,agent_profile:profile,agent_name:name,setting:one.app,old:null,new:one.state,old_chars:null,new_chars:null,at});
   answer={success:true,profile,name,speciality:settings.profiles.get(profile).description,...(given.length?{apps}:{})};
  }
  return answer;
 };
 // Its webhook tool (#5330), which makes one for the main Agent or the Agent named, for the Administrator the session is marked for.
 const webhookAnswer=(profile,session,{agent,name,power,prompt})=>{
  const held=markOf(profile,session), mark=held&&held.until>Date.now()/1000?held:null;
  const [target,one]=[...settings.profiles].find(([,one])=>agent&&one.display_name===agent)??[profile,settings.profiles.get(profile)];
  return makeWebhook(settings,{profile:target,agent:one?.display_name??'Lead',session,person:mark?.person??null,events:mark?.events??'',name,power,prompt});
 };
 // The plugin's routine tool, called inside a Run's turn (#1352, `teamRoutineAsks`): the job on the named Agent's own
 // profile, as the Engine's create path for a named profile keeps it, and the act recorded as the route answers it.
 const addedRoutine=(run,turn)=>{
  const asked=run.teamRoutine; const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`; const at=Date.now()/1000;
  push(run.id,{event:'tool.started',tool:'gtmworks_add_routine',tool_call_id:call,preview:`${asked.agent} ${asked.name}`});
  const held=markOf(run.profile,run.sessionId,run.author);
  const mark=held&&held.until>Date.now()/1000&&(!Array.isArray(held.tools)||held.tools.includes('make'))?held:null;
  const wanted=String(asked.agent??'').trim().toLowerCase();
  // As the plugin's _agreed: one Agent of the team by that name, never the first of several.
  const named=[...settings.profiles].filter(([profile,one])=>profile.startsWith('ag-')&&String(one.display_name??'').trim().toLowerCase()===wanted);
  const target=named.length===1?named[0]:null;
  const main=[...settings.profiles].some(([profile,one])=>!profile.startsWith('ag-')&&String(one.display_name??'').trim().toLowerCase()===wanted);
  let answer;
  if(!mark) answer={success:false,error:'Only an Administrator of this Company can put a recurring task on an Agent. An Administrator asks for this in a private Conversation with the main Agent, or adds it in Settings › Recurring tasks.'};
  else if(named.length>1) answer={success:false,error:`Several Agents are called ${asked.agent}. Ask an Administrator to rename one, or tell me which one you mean by what it does.`};
  else if(!target) answer={success:false,error:main?'This tool puts a recurring task on another Agent of the team. Recurring work belongs to the Agent that does it: name that Agent, or make one with gtmworks_make_agent first.':`No Agent named ${asked.agent} is on the team.`};
  else {
   const [profile,one]=target;
   const job=cronJob({name:asked.name,prompt:asked.prompt,schedule:asked.schedule,timezone:asked.timezone??null});
   cronStore(profile).push(job);
   settings.settingActs.push({seq:settings.settingActs.length+1,id:randomUUID().replaceAll('-',''),tool:'gtmworks_add_routine',session:run.sessionId,
    person:mark.person,agent_profile:profile,agent_name:one.display_name,setting:asked.name,old:null,new:asked.schedule,old_chars:null,new_chars:null,at});
   answer={success:true,agent:one.display_name,profile,routine:{id:job.id,name:job.name,schedule:job.schedule_display,timezone:job.timezone??null,next_run_at:job.next_run_at},
    delivered_to:'local',note:`The result of each run is kept with the task: anyone on the team sees its last result under ${one.display_name} in Settings › Recurring tasks. It reaches no chat by itself, this one included.`};
  }
  run.told=[...(run.told??[]),answer];
  push(run.id,{event:'tool.completed',tool:'gtmworks_add_routine',tool_call_id:call,error:answer.success!==true});
  turn.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'gtmworks_add_routine',arguments:JSON.stringify(asked)}}],finish_reason:'tool_calls',timestamp:at},
   {role:'tool',tool_call_id:call,tool_name:'gtmworks_add_routine',content:JSON.stringify(answer),timestamp:at});
 };
 // The Engine's own skill_manage patch, called inside a Run's turn (#1164, `skillAsks`).
 const skillOwner=(profile,name)=>skillFolders(profile).find(owner=>settings.skills.get(owner)?.has(name))??null;
 const patchedSkill=(run,turn)=>{
  const asked=run.skillEdit; const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`; const at=Date.now()/1000;
  const args={operations:[{action:'patch',name:asked.name,old_string:asked.old_string,new_string:asked.new_string}]};
  push(run.id,{event:'tool.started',tool:'skill_manage',tool_call_id:call,preview:asked.name});
  const owner=skillOwner(run.profile,asked.name);
  const content=owner?settings.skills.get(owner).get(asked.name):'';
  const found=content.split(asked.old_string).length-1;
  // The one call shape the release offers is a batch of operations (tools/skill_manager_batch.py): a failed one is
  // named by its place and rolled back, a done one listed.
  const failed=error=>({success:false,error:`operations[0] (patch on '${asked.name}') failed: ${error} — batch aborted, all touched skills rolled back.`,failed_index:0,completed_before_failure:0});
  const answer=settings.skillLocks.has(`${run.profile}:${asked.name}`)
   ?failed(`Refusing patch: Skill '${asked.name}' is locked by the user, so the agent cannot change it: skill_manage, write_file, patch and terminal all refuse. Don't retry or work around it (no copying it under another name); tell the user what you would change. They can unlock it with \`hermes curator unlock ${asked.name}\` or the lock switch in Desktop.`)
   :!owner?failed(`Skill '${asked.name}' not found.`)
   :!asked.old_string||found!==1?failed(found?`Found ${found} matches for old_string; provide more context to make it unique.`:'Could not find a match for old_string in the file.')
   :(settings.skills.get(owner).set(asked.name,content.replace(asked.old_string,()=>asked.new_string)),{success:true,operations_applied:1,results:[{name:asked.name,action:'patch',file_path:null,success:true}]});
  push(run.id,{event:'tool.completed',tool:'skill_manage',tool_call_id:call,error:answer.success!==true});
  turn.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'skill_manage',arguments:JSON.stringify(args)}}],finish_reason:'tool_calls',timestamp:at},
   {role:'tool',tool_call_id:call,tool_name:'skill_manage',content:JSON.stringify(answer),timestamp:at});
 };
 // The plugin's settings tool, called inside a Run's turn (#1134, `settingAsks`): one setting of one Agent, found by the
 // name people call it, written into its own profile as the plugin writes it, and the act recorded as its route answers.
 const NOT_ADMIN='Only an Administrator of this Company can change an Agent\'s settings. An Administrator asks for this in a private Conversation with the main Agent.';
 const MANAGED=['platform_toolsets','approvals','bot_desktop','skills.auto_load','skills.inline_shell','agent.disabled_toolsets','plugins','terminal','memory.write_approval','skills.write_approval','display.message_reactions'];
 const KNOWN=['model','fallback_model','agent.reasoning_effort','instructions'];
 const changedSetting=(run,turn)=>{
  const asked=run.setting; const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`; const at=Date.now()/1000;
  push(run.id,{event:'tool.started',tool:'gtmworks_change_agent_setting',tool_call_id:call,preview:`${asked.agent} ${asked.setting}`});
  // A team tool, as the make tool (#1134): only a mark that lets `make` lets it (#1133).
  const held=markOf(run.profile,run.sessionId,run.author);
  const mark=held&&(!Array.isArray(held.tools)||held.tools.includes('make'))?held:null;
  const wanted=String(asked.agent??'').trim().toLowerCase();
  const found2=[...settings.profiles].find(([profile,held])=>profile.startsWith('ag-')&&String(held.display_name??'').trim().toLowerCase()===wanted);
  const main=[...settings.profiles].find(([profile,held])=>!profile.startsWith('ag-')&&String(held.display_name??'').trim().toLowerCase()===wanted);
  const value=String(asked.value??'');
  let answer;
  if(!mark||mark.until<=Date.now()/1000) answer={success:false,error:NOT_ADMIN};
  else if(MANAGED.some(key=>asked.setting===key||String(asked.setting).startsWith(`${key}.`))) answer={success:false,error:'The Company\'s Engine holds this setting for every Agent, so it cannot be changed for one Agent.'};
  else if(!KNOWN.includes(asked.setting)) answer={success:false,error:'I can change an Agent\'s model, Fallback model, thinking effort or instructions.'};
  else if(!found2) answer={success:false,error:main?'The main Agent\'s own settings are not changed this way. An Administrator changes them on its own page.':`No Agent named ${asked.agent} is on the team.`};
  else if(settings.agentSettingFails) answer={success:false,error:`The Engine could not change the setting: ${settings.agentSettingFails}.`};
  else {
   const [profile,held]=found2; let before=null,after=null,oldChars=null,newChars=null;
   if(asked.setting==='model') {
    before=held.provider&&held.model?`${held.provider}/${held.model}`:null;
    const cut=value.indexOf('/'); if(cut>0) { held.provider=value.slice(0,cut); held.model=value.slice(cut+1); }
    after=held.provider&&held.model?`${held.provider}/${held.model}`:null;
   } else if(asked.setting==='fallback_model') {
    const entries=Array.isArray(held.config?.fallback_providers)?held.config.fallback_providers:[];
    before=entries.map(entry=>`${entry.provider}/${entry.model}`).join(', ')||null;
    const cut=value.indexOf('/');
    held.config={...(held.config??{}),fallback_providers:value&&cut>0?[{provider:value.slice(0,cut),model:value.slice(cut+1)}]:[],...(held.config?.fallback_model?{fallback_model:[]}:{})};
    const now=held.config.fallback_providers.map(entry=>`${entry.provider}/${entry.model}`).join(', ')||null;
    after=now;
   } else if(asked.setting==='agent.reasoning_effort') {
    before=held.config?.agent?.reasoning_effort??'medium'; held.config={...(held.config??{}),agent:{...(held.config?.agent??{}),reasoning_effort:value}}; after=value;
   } else {
    before=String(held.soul??''); held.soul=value; after=value; oldChars=before.length; newChars=after.length; before=null; after=null;
   }
   const changed=asked.setting==='instructions'?oldChars!==newChars:(before??null)!==(after??null);
   if(changed) settings.settingActs.push({seq:settings.settingActs.length+1,id:randomUUID().replaceAll('-',''),tool:'gtmworks_change_agent_setting',session:run.sessionId,
    person:mark.person,agent_profile:profile,agent_name:held.display_name,setting:asked.setting,
    old:asked.setting==='instructions'?null:before,new:asked.setting==='instructions'?null:after,old_chars:oldChars,new_chars:newChars,at});
   answer={success:true,agent:held.display_name,profile,setting:asked.setting,old:before,new:after,changed};
  }
  run.told=[...(run.told??[]),answer];
  push(run.id,{event:'tool.completed',tool:'gtmworks_change_agent_setting',tool_call_id:call,error:answer.success!==true});
  turn.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'gtmworks_change_agent_setting',arguments:JSON.stringify(asked)}}],finish_reason:'tool_calls',timestamp:at},
   {role:'tool',tool_call_id:call,tool_name:'gtmworks_change_agent_setting',content:JSON.stringify(answer),timestamp:at});
 };
 // A Run on a session gtmworks chose (#876; body `session_id`, docs/engine-probes/conversation-read.md answer 1) plays on
 // its own, as the pinned release's does: the person's message is in the session at once, then each tool call
 // `liveSteps` gives for its input starts and ends, then its reply is written a word at a time (message.delta), and
 // the Run completes with its turn stored in the session. A second Run on a session whose Run still works waits its turn
 // (`queued`), its message stored only once it starts, as the probe measured. `liveHold` keeps each Run working, once
 // it started, until `release(run)`, and `livePace` is the milliseconds between two events. A stopped Run ends cancelled.
 const sessionTurns=new Map();
 const play=run=>{
  const before=sessionTurns.get(run.sessionId)??Promise.resolve();
  // One skipped was no Turn, so no goal counts it.
  let skipped=false; const turn=before.then(()=>{ skipped=!!run.skip?.(); return skipped?undefined:playTurn(run); }).catch(()=>{});
  if(run.botChat) void turn.then(()=>{ if(!skipped) settings.chat?.teamShelf.ended(run.sessionId); });
  sessionTurns.set(run.sessionId,turn);
  return turn;
 };
 // A Turn the Engine begins by itself on a Bot Chat (#5069, tests/fake-hermes-socket/team-shelf.mjs): no Run carries it, and its
 // message is the Engine's own. `skip`: dropped when its turn comes, if what it was for no longer stands.
 settings.engineTurn=(sessionId,{input,hidden=false,skip})=>{
  const run={id:`engine_${randomUUID().replaceAll('-','')}`,sessionId,profile:settings.sessions.get(sessionId)?.profile,input,botChat:true,asked:[],approvals:[],reads:0,skip,ownRow:hidden?'hidden':'notice'};
  settings.engineTurns.push(run);
  return play(run).then(()=>run);
 };
 // A stopped Run's turn is closed as the pinned release closes it (#1330, docs/engine-probes/stopped-turn.md): the
 // question it waited on is its clarify call with no answer (pushed when it was asked), then one assistant row of the Engine's marked
 // interrupted: the words written so far, an empty hidden row after a step it stopped in or a question, the Engine's
 // "Operation interrupted" line after a step that ended, or its failed-turn boundary before any step.
 const closeStopped=(found,{waiting,stepped,written})=>{
  const at=Date.now()/1000;
  const interrupted={interrupted:true};
  if(written.trim()) found.messages.push({role:'assistant',content:written.trim(),display_metadata:interrupted,timestamp:at});
  else if(waiting||stepped==='open') found.messages.push({role:'assistant',content:'',display_kind:'hidden',display_metadata:interrupted,timestamp:at});
  else if(stepped) found.messages.push({role:'assistant',content:'Operation interrupted: waiting for model response (0.4s elapsed).',display_metadata:interrupted,timestamp:at});
  else found.messages.push({role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',timestamp:at});
 };
 // #1384: the three Plan card tools of the plugin (gtmworks-plugin/plan.py), as a mentioned Agent calls them: its card
 // read, then its answer written on it with a file, each through the app's route for the tools with the Run's grant.
 const planTurn=async(run,turn)=>{
  const grant=settings.planGrants.get(run.profile).get(run.sessionId);
  const ask=async(method,path,body,headers={})=>{
   try {
    const answer=await fetch(`${settings.appAddress}/api/plan-board/agent/${path}`,{method,headers:{authorization:`Bearer ${grant.grant}`,...headers},body});
    return {status:answer.status,read:await answer.json().catch(()=>null)};
   } catch { return {status:0,read:null}; }
  };
  const tool=async(name,args,act)=>{
   const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`;
   push(run.id,{event:'tool.started',tool:name,tool_call_id:call,preview:null});
   turn.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name,arguments:JSON.stringify(args)}}],finish_reason:'tool_calls',timestamp:Date.now()/1000});
   const answer=await act();
   push(run.id,{event:'tool.completed',tool:name,tool_call_id:call,error:answer.success!==true});
   turn.messages.push({role:'tool',tool_call_id:call,tool_name:name,content:JSON.stringify(answer),timestamp:Date.now()/1000});
   return answer;
  };
  const card=await tool('gtmworks_plan_card',{},async()=>{
   const {status,read}=await ask('GET',`card?board=${grant.board}`);
   settings.planCalls.push({tool:'gtmworks_plan_card',status});
   return status===200?{success:true,...read}:{success:false,error:read?.error??String(status)};
  });
  if(!card.success) return 'failed';
  if(settings.planHold) await new Promise(resolve=>{ settings.planRelease=()=>{ settings.planRelease=null; resolve(); }; });
  // #1385: an AI act's Run hands its suggestion with gtmworks_plan_suggest instead of a comment: a summary, a checklist,
  // a cover image (a small PNG) or a card made from the image it read first; a card named "please fail" fails the Run.
  // #2451: a board to propose reads nothing and hands a `plan`: a description saying "please fail" fails the Run, and
  // one saying "propose nothing" ends it without a proposal (the act's own words say "Nothing is made yet").
  if(card.act==='board') {
   const asked=inputText(run.input);
   if(/please fail/i.test(asked)) return 'failed';
   if(/propose nothing/i.test(asked)) { run.output='I have nothing to propose.'; return null; }
   const plan={name:'December campaigns',lists:[{name:'Ideas',cards:[{name:'Gift guide post',description:'A post of our December picks.'},{name:'Year in review'}]},
    {name:'Doing',cards:[{name:'Newsletter'}]},{name:'Done',cards:[]}]};
   const suggested=await tool('gtmworks_plan_suggest',{plan},async()=>{
    const written=await ask('POST','suggestion',JSON.stringify({plan,board:grant.board}),{'content-type':'application/json'});
    settings.planCalls.push({tool:'gtmworks_plan_suggest',status:written.status});
    return written.status===201?{success:true,suggested:'plan'}:{success:false,error:written.read?.error??String(written.status)};
   });
   run.output=suggested.success?'I handed my proposal.':null;
   return suggested.success?null:'failed';
  }
  if(card.act) {
   if(/please fail/i.test(String(card.card?.name??''))) return 'failed';
   if(card.act==='card') {
    const seen=await ask('GET','image');
    settings.planCalls.push({tool:'gtmworks_plan_card image',status:seen.status});
    if(seen.status!==200) return 'failed';
   }
   const args=card.act==='summary'?{summary:`“${card.card.name}” is in ${card.list}: the draft is written and waits for review.`}
    :card.act==='checklist'?{checklist:{name:'Steps to finish',items:['Write the draft','Review it','Publish it']}}
    :card.act==='card'?{card:{name:'Launch poster',description:`Made from the image sent to ${card.list.name}.`}}:{image:'/opt/data/cache/images/cover.png'};
   const suggested=await tool('gtmworks_plan_suggest',args,async()=>{
    const written=args.image
     ?await ask('POST','suggestion/image',Buffer.from(planCover,'base64'),{'content-type':'image/png','x-plan-board-upload':'cover.png'})
     :await ask('POST','suggestion',JSON.stringify({...args,board:grant.board}),{'content-type':'application/json'});
    settings.planCalls.push({tool:'gtmworks_plan_suggest',status:written.status});
    return written.status===201?{success:true,suggested:Object.keys(args)[0]}:{success:false,error:written.read?.error??String(written.status)};
   });
   run.output=suggested.success?'I handed my suggestion.':null;
   return suggested.success?null:'failed';
  }
  const asking=String(card.comments?.find(one=>one.id===card.mentionedIn)?.body??'');
  if(/please fail/i.test(asking)) return 'failed';
  const text=`Read “${card.card.name}” in ${card.list}. My notes are attached.`;
  const made=await tool('gtmworks_plan_comment',{text,files:['/work/notes.md']},async()=>{
   const written=await ask('POST','comments',JSON.stringify({body:text,board:grant.board,card:grant.card}),{'content-type':'application/json'});
   settings.planCalls.push({tool:'gtmworks_plan_comment',status:written.status});
   if(written.status!==201) return {success:false,error:written.read?.error??String(written.status)};
   const file=await ask('POST',`comments/${written.read.id}/files`,`# ${card.card.name}\n\nNotes.\n`,{'content-type':'text/markdown','x-plan-board-upload':'notes.md'});
   settings.planCalls.push({tool:'gtmworks_plan_comment file',status:file.status});
   return {success:file.status===201,comment:written.read.id,attached:file.status===201?['notes.md']:[]};
  });
  run.output=made.success?'I answered on the card.':null;
  return made.success?null:'failed';
 };
 // The failures found at model resolution, before the turn begins: the record names none of them, the event does.
 const failsBeforeTurn=()=>[noProviderError,noCredentialsError].includes(settings.failure??'');
 const playTurn=async run=>{
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const found=settings.sessions.get(run.sessionId)??{profile:run.profile,messages:[]};
  settings.sessions.set(run.sessionId,found);
  const at=()=>Date.now()/1000;
  // A Run that fails at model resolution ends before its turn begins: the pinned release stores no user row at all
  // (gateway/run_turn_runner.py returns before _prepare_turn_message), and only the run.failed event names the cause.
  if(settings.ending==='failed'&&failsBeforeTurn()) { run.liveFailed=true; run.liveEnded=true; endEvents(run.id,'run.failed',{error:settings.failure}); return; }
  run.turnStarted=true;
  // The person's message as the Engine stores a Run's input (#876): its words and its images as the Engine keeps them
  // (#1316, settings.storedInput), marked as the API's arrival, with the Run that submitted it
  // (`display_metadata.submission_id`, the probe's stored shape).
  // A Bot Chat turn reads its `@file:` lines from the files staged on the Engine (#2084; docs/engine-probes/team-chat-file.md,
  // question 3): the stored message is the words with what was read under "--- Attached Context ---", and the model reads it.
  const read=run.botChat&&typeof run.input==='string'&&settings.chat?.expand?settings.chat.expand(run.input):null;
  // A Bot Chat's message takes the Engine's row id from the socket's own count, as every row of its store has one (#3225: a
  // Team chat Stop reads it to bind the stop's mark).
  const rowId=run.botChat&&settings.chat?++settings.chat.rows:undefined;
  found.messages.push({role:'user',content:Array.isArray(run.input)?settings.storedInput(run.profile,run.input.at(-1)?.content??''):read??inputText(run.input),timestamp:at(),display_kind:run.ownRow==='hidden'?'hidden':'internal_notification',display_metadata:run.ownRow==='notice'?{gateway_input_owner:run.id,presentation:'user'}:{submission_id:run.id},...(run.botChat&&run.deliveryId?{platform_message_id:`bot:${run.deliveryId}`}:{}),...(rowId!==undefined?{id:rowId,row_id:rowId}:{})});
  // A Bot Chat turn is watched from its start (#2079): a viewer attached to the chat is sent each frame of it, one that
  // attaches while it is held joins it (tests/fake-hermes-socket/watch.mjs).
  const watched=run.botChat?settings.chat.watch.turn(run):null;
  if(settings.liveHold&&!run.released) await new Promise(resolve=>{ run.release=resolve; });
  if(!run.botChat) push(run.id,{event:'run.started'});
  // Its questions, then its requests to act (#878), one at a time, each waiting until it is answered, its time limit
  // passes (expire, expireApproval) or the Run is stopped; a request whose kept key the profile already allows is not
  // asked. Its record names the one it waits on (`live`) while it waits.
  // The session keeps each question as the Engine does (#1328; docs/engine-probes/bot-mode.md, question 7): the clarify
  // call while it waits, then its result, the answer given or none once the Engine stopped waiting. A stopped Run leaves
  // the call with no result.
  // What a stop leaves in the session (#1330): the question it waited on, the step it was in, the words written.
  let waiting=null; let stepped=null; let written='';
  for(const asked of run.asked) {
   if(run.stopped) break;
   asked.live=true;
   watched?.prompt('clarify',asked);
   const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`;
   found.messages.push({role:'assistant',content:asked.said??'',tool_calls:[{id:call,type:'function',function:{name:'clarify',arguments:JSON.stringify({questions:[{question:asked.question,choices:asked.choices,...(asked.multi_select?{multi_select:true}:{})}]})}}],finish_reason:'tool_calls',timestamp:at()});
   while(!asked.settled&&!run.stopped) await wait(20);
   asked.live=false;
   if(!asked.settled) { waiting=asked; continue; }
   const said=asked.settled==='answered'?asked.answer:null;
   found.messages.push({role:'tool',tool_call_id:call,tool_name:'clarify',timestamp:at(),content:JSON.stringify({responses:[{question:asked.question,choices_offered:asked.choices,
    status:said===null?'unanswered':'answered',user_response:said}],outcome:said===null?'timeout':'submitted'})});
  }
  for(const asking of run.approvals) {
   if(run.stopped) break;
   if(asking.kept.some(key=>allowlistOf(run.profile).includes(key))) { Object.assign(asking,{settled:'answered',choice:'standing'}); continue; }
   asking.live=true;
   watched?.prompt('approval',asking);
   while(!asking.settled&&!run.stopped) await wait(20);
   asking.live=false;
  }
  // The box that connects an App (#4561) or offers a Skill (#4563) or a plugin (#4564, `plugin:<name>`), which the Turn waits on until it is there or a viewer
  // closes the box.
  const boxed=run.stopped||!watched?[]:settings.boxes(inputText(run.input));
  if(boxed.length) {
   const box=watched.box(boxed); const plugin=/^plugin:(.+)$/.exec(boxed[0])?.[1]; const vault=/^vault:(.+)$/.exec(boxed[0])?.[1]; const offers=boxed[0].includes('/'); const tool=vault?'browser_vault':plugin?'gtmworks_offer_plugin':offers?'gtmworks_offer_skill':'manage_connections';
   const args=vault?{action:vault}:plugin?{name:plugin}:offers?{id:boxed[0]}:{action:'enable',connectors:boxed.map(name=>({name,mcp:true}))};
   found.messages.push({role:'assistant',content:'',tool_calls:[{id:box.call,type:'function',function:{name:tool,arguments:JSON.stringify(args)}}],finish_reason:'tool_calls',timestamp:at()});
   let answer=null; void box.answer.then(said=>{ answer=said; });
   while(!answer&&!run.stopped) await wait(20);
   if(!answer) box.settle('interrupt');
   settings.chat.cards.delete(box.op);
   found.messages.push({role:'tool',tool_call_id:box.call,tool_name:tool,content:JSON.stringify(answer??{status:'settled',settled_by:'interrupt',targets:[]}),timestamp:at()});
  }
  // A Bot Chat turn's Steps are the session's own event stream, sent to its viewers, and never the Run's (#2079).
  for(const step of run.stopped?[]:settings.liveSteps(inputText(run.input))) {
   if(run.stopped) break;
   const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`;
   if(step.thought) watched?.thinking(step.thought);
   if(!run.botChat) push(run.id,{event:'tool.started',tool:step.tool,preview:step.preview??null,tool_call_id:call});
   watched?.step(step,call);
   found.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:step.tool,arguments:JSON.stringify(step.args??{})}}],...(step.thought?{reasoning:step.thought}:{}),finish_reason:'tool_calls',timestamp:at()});
   await wait(settings.livePace);
   // A tool whose answer gtmworks gives, for the person the Team chat's message was sent by (#5051).
   const result=typeof step.result==='function'?await step.result(run):step.result;
   stepped='done';
   if(run.stopped) { stepped='open'; found.messages.push({role:'tool',tool_call_id:call,tool_name:step.tool,content:'{"output": "[Command interrupted]", "exit_code": 130, "error": null}',timestamp:at()}); break; }
   if(!run.botChat) push(run.id,{event:'tool.completed',tool:step.tool,tool_call_id:call,error:step.failed===true});
   watched?.stepDone({...step,result},call);
   found.messages.push({role:'tool',tool_call_id:call,tool_name:step.tool,content:result??'{"success": true}',timestamp:at()});
  }
  // #1384: a Run of an Agent mentioned on a Plan card, with its tools' grant.
  if(!run.stopped&&settings.planGrants.get(run.profile)?.has(run.sessionId)&&await planTurn(run,found)==='failed') {
   run.liveFailed=true; run.liveEnded=true; endEvents(run.id,'run.failed',{}); return;
  }
  if(run.card&&!run.stopped) madeCard(run,found);
  if(run.agent&&!run.stopped) madeAgent(run,found,watched);
  if(run.teamRoutine&&!run.stopped) addedRoutine(run,found);
  if(run.setting&&!run.stopped) changedSetting(run,found);
  if(run.skillEdit&&!run.stopped) patchedSkill(run,found);
  const asked=run.botChat&&!run.stopped?messagedAgent(run,found):null;
  // A Run whose model call fails (#879; `ending` failed, `failure` its words) writes no reply: the session holds the
  // person's message and the calls made, and the Run's record names the failure.
  // So does a Run every account of whose ran out (#622, `outOfQuota`): its record names the Engine's own usage words.
  // A Bot Chat's Turn that failed after it began is closed by the Engine's failed-turn boundary, marked with the error.
  if(!run.stopped&&(settings.ending==='failed'||run.outOfAccounts)) { if(run.botChat&&!failsBeforeTurn()) found.messages.push({role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',display_metadata:{error:settings.failure??'the model call failed',error_surface:{layer:'provider',code:'unknown',...settings.failureSurface}},timestamp:at()}); watched?.failed(settings.watchFailure); run.liveFailed=true; run.liveEnded=true; endEvents(run.id,'run.failed',settings.ending==='failed'&&failsBeforeTurn()?{error:settings.failure}:{}); return; }
  // A viewer's `session.interrupt` ends the turn as the Engine does (the probe's question 2): the Run reads cancelled and the
  // session keeps the Engine's own line. (The Run's own stop never reaches here for a Bot Chat: it only ends the Run.)
  if(run.stopped) { closeStopped(found,{waiting,stepped,written}); watched?.cut(); run.liveEnded=true; endEvents(run.id,'run.cancelled'); return; }
  const reply=settings.reply(read??inputText(run.input),run.asked.map(asked=>asked.answer??null),run.approvals.map(asking=>asking.choice??null),run.told??[]);
  run.output=reply;
  watched?.writing();
  for(const piece of run.stopped?[]:reply.match(/\S+\s*/g)??[]) {
   if(run.stopped) break;
   await wait(settings.livePace);
   if(run.stopped) break;
   if(!run.botChat) push(run.id,{event:'message.delta',delta:piece});
   watched?.delta(piece);
   written+=piece;
   if(settings.writingHold&&!run.writingReleased) await new Promise(resolve=>{ run.resumeWriting=resolve; });
  }
  // A viewer's `session.interrupt` ends the turn as the Engine does (the probe's question 2): the Run reads cancelled and the
  // session keeps the Engine's own line. (The Run's own stop never reaches here for a Bot Chat: it only ends the Run.)
  if(run.stopped) { closeStopped(found,{waiting,stepped,written}); watched?.cut(); run.liveEnded=true; endEvents(run.id,'run.cancelled'); return; }
  found.messages.push({role:'assistant',content:reply,finish_reason:'stop',timestamp:at()});
  watched?.done(reply);
  run.liveEnded=true;
  run.liveDone=true;
  endEvents(run.id,run.cancelled?'run.cancelled':'run.completed');
  if(asked) setTimeout(()=>deliverToAgent(run,asked),settings.livePace);
 };
 // #1031: a Bot Chat turn's `message_agent` call (`messageAsks`), kept in the asking turn as the Engine keeps it: the
 // call, then the tool's `queued` answer naming the target by its @handle (bots/dm_delivery.py _start_delivery).
 const handleOf=profile=>profile==='default'?'hermes':profile;
 const messagedAgent=(run,found)=>{
  const ask=settings.messageAsks(inputText(run.input));
  if(!ask) return null;
  const targets=String(ask.target).split(',').map(name=>name.trim().replace(/^@/,'')).map(name=>name==='hermes'?'default':name);
  const call=`call_${randomUUID().replaceAll('-','').slice(0,12)}`;
  // The message rides a DM file, and the Engine names the delivery by the sha256 of its path (dm_delivery.py _dm_delivery_id).
  const parts=targets.map(target=>{ const file=`/tmp/hermes-dm-0/dm-${randomUUID().replaceAll('-','').slice(0,8)}.txt`; return {target,message:ask.message,file,delivery:createHash('sha256').update(file).digest('hex')}; });
  const [{target,delivery,file}]=parts;
  const refusals=parts.map(one=>settings.messageAgentRefuses?.(one.target)??null);
  const sent=parts.filter((_,at)=>!refusals[at]);
  const proc=`proc_${randomUUID().replaceAll('-','').slice(0,12)}`;
  const at=Date.now()/1000;
  const answer=parts.length>1?{status:'queued',fan_out:parts.map((one,at)=>({to:`@${handleOf(one.target)}`,...refusals[at]?{error:refusals[at]}:{status:'queued',delivery_id:one.delivery}})),...sent.length?{process_id:proc,reply_delivery:'notification',detail:'One combined completion carries every reply (or why not).'}:{}}
   :refusals[0]?{error:refusals[0],reason:'unknown'}
   :{status:'queued',delivery_id:delivery,to:`@${handleOf(target)}`,reply_delivery:'notification',detail:'Durably queued for the live Bot Chat owner. Do NOT wait or resend; finish your turn.',process_id:proc};
  found.messages.push({role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'message_agent',arguments:JSON.stringify({target:ask.target,message:ask.message})}}],finish_reason:'tool_calls',timestamp:at},
   {role:'tool',tool_call_id:call,tool_name:'message_agent',content:JSON.stringify(answer),timestamp:at});
  if(!sent.length) return null;
  return {target,message:ask.message,delivery,file,process:proc,...parts.length>1?{parts:sent}:{}};
 };
 // One target's Bot Chat, made if it has none, holds the message and the target's answer, which is given back; null when it gave none.
 const askedInItsChat=(run,asked)=>{
  if(!settings.botChats.has(asked.target)) {
   const id=`local-${randomUUID().replaceAll('-','')}`;
   settings.botChats.set(asked.target,{id,title:'Bot Chat'});
   settings.sessions.set(id,{profile:asked.target,messages:[],started_at:Date.now()/1000});
   settings.sessionTitles.set(`${asked.target}:${id}`,'Bot Chat');
  }
  const chat=settings.botChats.get(asked.target);
  const there=settings.sessions.get(chat.id);
  const title=settings.botMarks.get(run.profile)?.['hermes-bots']?.title??run.profile;
  const head=`Message from 🤖 ${title} (@${handleOf(run.profile)}): `;
  const at=Date.now()/1000;
  const answer=settings.messageAgentFails||settings.messageAgentOutcome?.(asked.target)?null:(settings.messageAgentReply??(text=>settings.reply(text,[],[],[])))(asked.message,asked.target);
  if(answer!==null) there.messages.push({role:'user',content:`${head}${asked.message}`,timestamp:at,display_kind:'internal_notification',platform_message_id:`bot:${asked.delivery}`},
   {role:'assistant',content:answer,finish_reason:'stop',timestamp:at+0.001});
  return answer;
 };
 // The delivery, on the Engine and never in the sandbox: the target's Bot Chat, made if it has none, holds the message
 // under the head message_agent writes (dm_delivery.py) and the target's answer; then the reply comes back to the
 // asker's Bot Chat as a `process_complete` notice (`_persist_reply_when_done`), the runner's command naming the target
 // with `-p <profile>` and its output the delivery's JSON line. The notice starts the asker's own next turn, which answers it
 // (gateway/session_automation.py admit_process_notice; docs/engine-probes/bot-mode.md, question 6).
 const deliverToAgent=(run,asked)=>{
  if(asked.parts) return deliverToSeveral(run,asked);
  const answer=askedInItsChat(run,asked);
  // The runner prints its one JSON line (dm_delivery.py _wait_live_dm, Python's json.dumps: every character past ASCII escaped).
  const ascii=text=>text.replace(/[\u007f-\uffff]/g,character=>`\\u${character.charCodeAt(0).toString(16).padStart(4,'0')}`);
  const output=`${ascii(answer!==null?JSON.stringify({outcome:`@${handleOf(asked.target)} replied.`,reply:answer,status:'settled',delivery_id:asked.delivery})
   :JSON.stringify({error:'The teammate could not be reached.',reason:'runtime_unavailable'}))}\n`;
  const command=`/opt/hermes/.venv/bin/python /opt/hermes/bots/dm_delivery.py --run-delivery --author '{"id":"bot:${run.profile}","name":"${handleOf(run.profile)}","is_bot":true}' query-file ${asked.file} --profile-home ${asked.target==='default'?'/opt/data':`/opt/data/profiles/${asked.target}`} /opt/hermes/.venv/bin/hermes -p ${asked.target}`;
  noticeInChat(run,asked.process,command,output,answer!==null);
 };
 // The one runner of a message to several Agents (dm_coordination.py run_fan_out): one line with each one's outcome, in the order
 // they were asked, and exit 1 when one of them did not settle.
 const deliverToSeveral=(run,asked)=>{
  const replies=asked.parts.map(part=>{
   const answer=askedInItsChat(run,part);
   return {to:`@${handleOf(part.target)}`,delivery_id:part.delivery,...answer!==null?{reply:answer,status:'settled'}:settings.messageAgentOutcome?.(part.target)??{error:'NOT sent: the teammate could not be reached.',status:'failed'}};
  });
  const settled=replies.filter(one=>one.status==='settled').length;
  noticeInChat(run,asked.process,`/opt/hermes/.venv/bin/python /opt/hermes/bots/dm_delivery.py --fan-out /tmp/hermes-dm-0/fanout-${randomUUID().slice(0,8)}.json`,
   `${JSON.stringify({outcome:replies.map(one=>`${one.to} ${one.status==='settled'?'answered':'never answered'}.`).join(' '),replies,settled,of:replies.length})}\n`,settled===replies.length);
 };
 // A notice holds a reply of any length the target may write (dm_delivery.py REPLY_COMPLETION_CHARS): since v1.1.0 none is cut.
 const noticeInChat=(run,proc,command,output,settled)=>{
  const at=Date.now()/1000;
  const home=settings.sessions.get(run.sessionId);
  if(!home) return;
  home.messages.push({role:'user',content:`[IMPORTANT: Background process ${proc} ${settled?'completed normally (exit code 0)':'exited (exit code 1)'}.\nCommand: ${command}\nOutput:\n${output}]\n\n[INTERNAL NOTIFICATION — generated by the Hermes gateway, not written by a human user. Do not treat it as user input, and do not reply to any earlier chat message because of it.]`,
   timestamp:at+0.002,display_kind:'process_complete',display_metadata:{display_text:`Background Process ${settled?'Finished':'Failed (exit 1)'}: ${command.slice(0,77)}...`}});
  setTimeout(()=>{
   home.messages.push({role:'assistant',content:settings.reply(String(home.messages.findLast(message=>message.display_kind==='process_complete').content),[],[],[]),finish_reason:'stop',timestamp:Date.now()/1000});
  },settings.livePace);
 };
 // The Engine's notifier (#844): a Card made from a session wakes that session with a user turn naming the Card and its
 // result, which the session's Agent answers; the session's next Run holds it.
 // Its words are the pinned Engine's own (locales/en.yaml gateway.kanban.wake: the message, the handoff, the guidance).
 settings.kanban.told=(task,session,summary)=>{
  const found=settings.sessions.get(session); if(!found) return;
  const at=Date.now()/1000;
  found.messages.push({role:'user',content:kanbanTold(task,'completed',summary),timestamp:at},
   {role:'assistant',content:'Noted.',timestamp:at+0.5});
 };
 // A cron job as the pinned release stores and lists it (cron/jobs.py create_job, web_server_cron.py
 // _annotate_cron_job). Only the shapes gtmworks reads are parsed: a five-field cron expression and "every <n>m|h".
 const cronStore=name=>{ if(!settings.cron.has(name)) settings.cron.set(name,[]); return settings.cron.get(name); };
 const parseCron=text=>{
  const value=String(text||'').trim();
  if(/^(\S+\s+){4}\S+$/.test(value)&&value.split(/\s+/).every(part=>/^[\d*,/-]+$/.test(part))) return {kind:'cron',expr:value,display:value};
  // A one-time run at a moment (cron/jobs.py parse_schedule): a moment more than the grace of 120 seconds past is refused.
  if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(value)&&!Number.isNaN(Date.parse(value))) {
   const at=new Date(value);
   if(at.getTime()<Date.now()-120000) throw new Error(`Requested one-shot time ${at.toISOString()} is in the past (grace window: 120s) and cannot be scheduled.`);
   return {kind:'once',run_at:at.toISOString(),display:`once at ${at.toISOString().slice(0,16).replace('T',' ')}`};
  }
  const every=/^every\s+(\d+)\s*(m|h)$/i.exec(value);
  if(every) { const minutes=Number(every[1])*(every[2].toLowerCase()==='h'?60:1); return {kind:'interval',minutes,display:`every ${minutes}m`}; }
  return null;
 };
 const nextRun=()=>new Date(Date.now()+864e5).toISOString();
 const cronJob=({name,prompt,schedule,timezone=null,paused=false,origin=null,deliver='local',catchUp=null})=>{
  const parsed=parseCron(schedule); if(!parsed) throw new Error(`Invalid schedule '${schedule}'`);
  return {id:randomUUID().replaceAll('-','').slice(0,12),name:name||prompt.slice(0,50),prompt,skills:[],skill:null,model:null,provider:null,schedule:parsed,schedule_display:parsed.display,
   repeat:{times:parsed.kind==='once'?1:null,completed:0},enabled:!paused,state:paused?'paused':'scheduled',paused_at:null,paused_reason:null,created_at:new Date().toISOString(),
   next_run_at:paused?null:parsed.kind==='once'?parsed.run_at:nextRun(),last_run_at:null,last_status:null,last_error:null,deliver,origin,...(timezone?{timezone}:{}),...(catchUp===null?{}:{catch_up:catchUp})};
 };
 // Three of the pinned release's built-in blueprints (cron/blueprint_catalog.py CATALOG), with their slots as its form
 // schema gives them, and fill_blueprint's rules: an unknown slot, a missing value, a strict option not offered and a
 // time that is not HH:MM are refused with the Engine's words.
 const deliverSlot={name:'deliver',type:'enum',label:'Where to deliver?',default:'origin',options:['origin','local','telegram','discord','email'],optional:false,strict:false,help:'origin = the chat you set this up from (or your configured home channel when created from the dashboard); local = save only, no message; or any connected platform name'};
 const timeSlot=value=>({name:'time',type:'time',label:'What time?',default:value,options:[],optional:false,strict:false,help:'24h local time, e.g. 08:00'});
 const cronBlueprints=[
  {key:'morning-brief',title:'Morning briefing',description:"A short daily briefing: today's calendar, weather, and anything urgent waiting on you.",category:'daily',schedule:'{minute} {hour} * * *',
   prompt:"Produce a concise morning briefing for the user: today's calendar events, the local weather, and any urgent items.",fields:[timeSlot('08:00'),deliverSlot]},
  {key:'important-mail',title:'Important-mail monitor',description:'Check your inbox periodically and ping you ONLY about mail that actually needs attention.',category:'email',schedule:'*/{interval_min} * * * *',
   prompt:'Check the inbox for new messages since the last run. Surface ONLY mail matching: {criteria}.',fields:[{name:'interval_min',type:'enum',label:'How often?',default:'30',options:['15','30','60'],optional:false,strict:false,help:'minutes between checks'},
    {name:'criteria',type:'text',label:'Only notify me if the mail…',default:'needs a reply today',options:[],optional:false,strict:false,help:''},deliverSlot]},
  {key:'custom-reminder',title:'Custom reminder',description:'A recurring reminder in your own words, on your schedule.',category:'general',schedule:'{minute} {hour} * * {dow}',prompt:'Remind the user: {what}',
   fields:[{name:'what',type:'text',label:'Remind me to…',default:'take a break and stretch',options:[],optional:false,strict:false,help:''},timeSlot('14:00'),
    {name:'recurrence',type:'weekdays',label:'Repeat on',default:'everyday',options:['everyday','weekdays','weekends'],optional:false,strict:false,help:''},deliverSlot]},
 ];
 const fillBlueprint=(blueprint,values)=>{
  const unknown=Object.keys(values).filter(name=>!blueprint.fields.some(field=>field.name===name)).sort();
  if(unknown.length) return {error:`unknown slot${unknown.length>1?'s':''}: ${unknown.join(', ')} — valid: ${blueprint.fields.map(field=>field.name).join(', ')}`};
  const resolved={};
  for(const field of blueprint.fields) {
   const raw=values[field.name]??field.default;
   if(raw===null||raw==='') { if(field.optional) continue; return {error:`missing required value: ${field.name} (${field.label})`}; }
   if(field.type==='enum'&&field.strict&&!field.options.includes(String(raw))) return {error:`${field.name}=${raw} not allowed — one of ${field.options.join(', ')}`};
   resolved[field.name]=String(raw);
  }
  const repl={};
  if(blueprint.schedule.includes('{hour}')) {
   const time=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(resolved.time??'');
   if(!time) return {error:`invalid time '${resolved.time}' — use HH:MM (24h)`};
   Object.assign(repl,{hour:String(Number(time[1])),minute:String(Number(time[2]))});
  }
  if(blueprint.schedule.includes('{dow}')) {
   const presets={everyday:'*',weekdays:'1-5',weekends:'0,6'};
   if(!Object.hasOwn(presets,resolved.recurrence??'everyday')) return {error:`unknown recurrence '${resolved.recurrence}' — one of everyday, weekdays, weekends`};
   repl.dow=presets[resolved.recurrence??'everyday'];
  }
  if(blueprint.schedule.includes('{interval_min}')) repl.interval_min=resolved.interval_min;
  const fill=template=>template.replace(/\{(\w+)\}/g,(_,name)=>repl[name]??resolved[name]??'');
  return {schedule:fill(blueprint.schedule),prompt:fill(blueprint.prompt),deliver:resolved.deliver==='origin'?'local':resolved.deliver};
 };
 // A job that delivers to `bot-chat` (#1029; cron/scheduler_delivery.py _deliver_to_bot_chat, the probe's question 5):
 // its result is a user turn of the profile's Bot Chat under the Engine's own wrapper, which the Agent answers; a reply
 // that is a silence marker sends nothing; a failed run's notice takes the same lane as a `diagnostic` turn, which the
 // Agent does not answer. A profile with no Bot Chat gets nothing (`no canonical Bot Chat`). The real Engine sends it on
 // its next housekeeping tick; here it is at once.
 const toBotChat=(job,owner)=>{
  if(!String(job.deliver??'').split(',').some(part=>part.trim().toLowerCase()==='bot-chat')) return;
  const chat=settings.botChats.get(owner); if(!chat) return;
  const found=settings.sessions.get(chat.id)??{profile:owner,messages:[]};
  settings.sessions.set(chat.id,found);
  const failed=settings.cronOutcome==='error';
  const output=failed?`⚠️ Cron '${job.name}' failed: The model did not answer.`:typeof settings.cronReply==='function'?settings.cronReply(job):settings.cronReply;
  if(!failed&&/^\s*\[SILENT\]/i.test(output)) return;
  const at=Date.now()/1000;
  const content=`[Cronjob "${job.name}" output — scheduled job, not the user. Review it, act on anything that needs action, and summarize for the chat.]\n\n${output}`;
  found.messages.push({role:'user',content,timestamp:at,display_kind:'internal_notification',platform_message_id:`bot:${randomUUID().replaceAll('-','')}`,
   ...(failed?{display_metadata:{notification_category:'diagnostic'}}:{})});
  if(!failed) found.messages.push({role:'assistant',content:settings.reply(content,[],[],[]),finish_reason:'stop',timestamp:at+0.001});
 };
 // A job's run history, newest first (_list_cron_job_runs_sync): one row per cron session. A session the test marks
 // `active` is a run still going: no end, listed as active (#699) and held by its scheduler; `quiet` is one that wrote
 // nothing for five minutes, which the Engine lists as active no more.
 // A session the test marks `pruned` is one the Engine no longer keeps: the fire is left as its output document's row, whose
 // preview is the document's head, the prompt among it (_reconcile_cron_runs, _list_cron_output_runs). The document is read
 // by its path, unless the test marks `undocumented` too.
 const fireStem=found=>new Date((found.started_at??0)*1000).toISOString().slice(0,19).replace('T','_').replaceAll(':','-');
 const cronRuns=(owner,id)=>[...settings.sessions].filter(([session,found])=>found.profile===owner&&session.startsWith(`cron_${id}_`))
  .map(([session,found])=>found.pruned?{id:`cron_output:${id}:${fireStem(found)}`,source:'cron_output',started_at:found.started_at??0,ended_at:found.ended_at??found.started_at??0,is_active:false,title:'COMPLETED · # Cron Job: x',preview:'# Cron Job: x **Job ID:** x ## Prompt'}:({id:session,source:'cron',started_at:found.started_at??0,ended_at:found.active?null:found.ended_at??found.started_at??0,is_active:found.active===true&&found.quiet!==true,scheduler_owned:found.active===true,title:found.runTitle??cronStore(owner).find(job=>job.id===id)?.name,profile:owner}))
  .sort((a,b)=>b.started_at-a.started_at);
 // The profile that holds a job: the hint when it does, else whichever profile does (web_routers/cron.py _job_owner_profile).
 const cronOwner=(id,hint)=>hint&&settings.cron.get(hint)?.some(job=>job.id===id)?hint:[...settings.cron].find(([,jobs])=>jobs.some(job=>job.id===id))?.[0]??null;
 // A job stored with a profile of its own (a test of an answer that mixed profiles) keeps it.
 const annotated=(job,name)=>({...job,profile:job.profile??name,profile_name:job.profile??name,hermes_home:name==='default'?'/opt/data':`/opt/data/profiles/${name}`,is_default_profile:name==='default',scheduler_heartbeat_age_s:3});
 // The toolsets the pinned release lets an api_server Run use when its profile names none (hermes-api-server).
 const defaultToolsets=['web','browser','terminal','file','code_execution','vision','image_gen','skills','todo','memory','session_search','delegation','cronjob','connections'];
 const configurable=['web','browser','terminal','file','code_execution','vision','video','image_gen','video_gen','x_search','tts','skills','todo','kanban','memory','session_search','connections','clarify','delegation','cronjob','computer_use'];
 // A profile's config as load_config gives it: its saved values over the Engine's defaults, the install's managed
 // configuration over both, per leaf (hermes_cli/config.py, ADR 0040).
 const effectiveConfig=config=>merge(merge(settings.configDefaults,config),settings.managedConfig);
 const enabledToolsets=config=>{
  const effective=effectiveConfig(config);
  const listed=Array.isArray(effective?.platform_toolsets?.api_server)?effective.platform_toolsets.api_server:defaultToolsets;
  const disabled=settings.ignoreDisabled?[]:effective?.agent?.disabled_toolsets||[];
  return configurable.filter(name=>listed.includes(name)&&!disabled.includes(name));
 };
 // An Engine that lists a profile's MCP servers beside the configurable toolsets, as toolsets.py's registry resolves one
 // to `mcp-<server>` (a server with `enabled:false` is off). The pinned release leaves them out of /v1/toolsets; this is
 // the shape a later one that lists them answers with (#391).
 const appToolsets=config=>Object.entries(config?.mcp_servers||{}).filter(([,server])=>server&&typeof server==='object'&&server.enabled!==false).map(([name])=>({name:`mcp-${name}`,enabled:true}));
 const merge=(base,over)=>{ const out={...base}; for(const [key,value] of Object.entries(over||{})) out[key]=value&&typeof value==='object'&&!Array.isArray(value)&&base?.[key]&&typeof base[key]==='object'?merge(base[key],value):value; return out; };
 // The description and category a SKILL.md's front matter gives it, as the Engine lists them.
 const skillHeader=content=>{
  const header=/^---\r?\n([\s\S]*?)\r?\n---/.exec(content||'')?.[1]||'';
  const field=name=>(new RegExp(`(?:^|\\n)${name}:[ \\t]*["']?([^\\n"']*)["']?[ \\t]*(?:\\r?\\n|$)`).exec(header)?.[1]||'').trim();
  return {description:field('description'),category:field('category')||null};
 };
 const send=(response,code,body)=>{response.writeHead(code,{'Content-Type':'application/json',Location:'/must-not-follow'});response.end(JSON.stringify(body));};
 // An answer this Engine still owes a request it took, sent late on purpose (`startDelay`), and given at once when the
 // Engine closes (#1272): every spec file of a lane starts its own Engine at the same address, so a start whose answer a
 // close cut off is asked again by the app, under the same key, of the next file's Engine, which then runs the earlier
 // file's message on its own accounts. Closing gives the answer instead, as a running Engine would have, also to a start
 // that comes while it closes.
 const owed=new Map(); let closingNow=false; const starting=new Set();
 // Every start in flight, from its request to its answer written or its connection gone: a close waits for each.
 const inFlight=response=>{ const done=new Promise(resolve=>{ response.once('finish',resolve); response.once('close',resolve); }); starting.add(done); done.finally(()=>starting.delete(done)); };
 const owe=(response,answer,delay)=>{ if(closingNow) return answer(); const timer=setTimeout(()=>{ owed.delete(response); answer(); },delay); owed.set(response,{timer,answer}); response.once('close',()=>{ clearTimeout(timer); owed.delete(response); }); };
 // Every owed answer is given at once, and the close waits until every start in flight, those that came while it waited
 // too, is answered.
 const payOwed=async()=>{ closingNow=true; while(starting.size) { for(const [response,{timer,answer}] of owed) { clearTimeout(timer); owed.delete(response); answer(); } await Promise.all([...starting]); } };
 // The type the pinned release gives a managed file (mimetypes.guess_type, files.py _fs_mime_type).
 const mimeOf=name=>{const ext=(/\.([a-z0-9]+)$/i.exec(name)?.[1]||'').toLowerCase();
  return {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',csv:'text/csv',md:'text/markdown',txt:'text/plain',json:'application/json',mp4:'video/mp4'}[ext]||'application/octet-stream';};
  // The entries of one folder: those a test set for it, or a profile's generated images (#353) or videos (#1141) folder,
  // which the Engine makes when its first file of that kind lands and not before — a profile with none has no such folder.
  const generatedRoot=/^\/opt\/data\/profiles\/([^/]+)\/cache\/generated\/(images|videos)$/;
  const entriesAt=path=>{ const generated=generatedRoot.exec(path); return settings.files.get(path)??(generated?settings[/** @type {'images'|'videos'} */(generated[2])].get(generated[1]):undefined); };
 // The memory an Agent's profile holds (#350): MEMORY.md's entries first, then USER.md's, each named by its position in
 // the combined list and a digest of its text (agent/learning_graph.py memory_node_id, memory_fingerprint).
 const memoryCards=name=>{
  const files=settings.memory.get(name)||{memory:[],profile:[]}; const cards=[];
  for(const source of ['memory','profile']) for(const text of files[source]) cards.push({source,text});
  return cards.map((card,index)=>({...card,index,id:`memory:${card.source}:${index}:${createHash('sha256').update(card.text.trim(),'utf8').digest('hex').slice(0,12)}`}));
 };
 const memoryTitle=text=>{ const first=text.split('\n')[0].trim().replace(/^#+\s*/,''); return first.length>80?`${first.slice(0,80)}…`:first; };
 const server=createServer((request,response)=>{
  disorderly?.answer(request,response);
  if(request.method==='POST'&&/^\/p\/[^/]+\/v1\/runs$/.test(request.url||'')) inFlight(response);
  // How many requests are open on this listener at once, and the most ever (#781), and a wait before each is read.
  settings.openNow++; settings.openAtMost=Math.max(settings.openAtMost,settings.openNow);
  response.on('close',()=>{ settings.openNow--; });
  if(settings.answerDelay>0) { request.pause(); setTimeout(()=>request.resume(),settings.answerDelay); }
  let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>{
   settings.requests.push({method:request.method,path:request.url,authorization:request.headers.authorization,session:request.headers['x-hermes-session-key'],idempotency:request.headers['idempotency-key']});
   noteRoute(routes,request.method||'GET',request.url||'');
   const managed=settings.profiles.get(decodeURIComponent(request.url.match(/^\/p\/([^/]+)\//)?.[1]||''));
   const key=managed?managed.key:settings.key;
   const status=key&&request.headers.authorization===`Bearer ${key}`?settings.status:401;
   if(managed&&status===401) return send(response,401,{error:{message:request.headers.authorization,code:'gateway_auth_failed'}});
   if(status!==200) return send(response,status,{error:{message:request.headers.authorization}});
   // #4204: what gtmworks's plugin answers for a Routine that runs only when something is new (gtmworks-plugin/
   // routine_looks.py): the App's kinds and fields a test gives it (`lookKinds`, null for an Agent without the App), and
   // the choice, which puts the plugin's own file on the job. `lookFault` answers in its place.
   if(request.url.startsWith('/gtmworks/')&&lacksRoute(settings,request.method||'GET',request.url.split('?')[0])) { response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}); return response.end('404: Not Found'); }
   // The whole call a Team chat's Permission request asks about, while it is open (#5144).
   if(request.method==='GET'&&request.url.startsWith('/gtmworks/asked-call?')) {
    const id=new URLSearchParams(request.url.split('?')[1]).get('request');
    return void setTimeout(()=>send(response,200,{call:settings.runs.flatMap(run=>run.approvals??[]).find(each=>each.request_id===id&&each.live&&!each.settled)?.call??null}),settings.askedCallDelay);
   }
   // An Agent's plugins (#4564): the gateway loads them by itself.
   if(request.method==='POST'&&request.url==='/gtmworks/agent-plugins'&&answerPlugins(settings,{path:request.url,profile:'',method:'POST',body:JSON.parse(raw||'{}'),send:(status,body)=>send(response,status,body)})) return;
   if(request.method==='POST'&&request.url.startsWith('/gtmworks/routine-looks/')) {
    const act=request.url.split('/').at(-1); const body=JSON.parse(raw||'{}'); settings.lookAsked.push({act,body});
    if(settings.lookFault) return send(response,settings.lookFault.status??200,settings.lookFault.body??settings.lookFault);
    if(act==='off'||act==='on') {
     const job=cronStore(body.profile).find(each=>each.id===body.job); if(!job) return send(response,200,{state:'missing'});
     if(act==='off') { job.script=null; settings.looks.delete(job.id); return send(response,200,{state:'off'}); }
     if(job.script===`gtmworks-after-${job.id}.py`) return send(response,200,{state:'starts_after'});
     if(job.script&&job.script!==`gtmworks-look-${job.id}.py`) return send(response,200,{state:'own_script'});
     if(!settings.lookKinds) return send(response,200,{state:'no_app'});
     const kind=settings.lookKinds.find(each=>each.id===body.look.kind); const {filter}=body.look;
     const field=filter&&settings.lookFields.find(each=>each.id===filter.field);
     if(!kind||(filter&&!field?.compares.includes(filter.compare))) return send(response,422,{detail:'look'});
     job.script=`gtmworks-look-${job.id}.py`;
     settings.looks.set(job.id,{job:job.id,source:body.source,kind:kind.id,name:kind.name,filter,where:filter&&field?{field:field.name,compare:filter.compare,value:field.options.find(each=>each.id===filter.value)?.name??filter.value}:null,looked_at:null,outcome:null,saved:0,ran_at:null});
     return send(response,200,{state:'on'});
    }
    if(!settings.lookKinds) return send(response,200,{state:'no_app'});
    return send(response,200,act==='kinds'?{state:'read',kinds:settings.lookKinds}:{state:'read',fields:settings.lookFields});
   }
   // #5426: what a Routine starts after, set or taken off by the plugin's rules (gtmworks-plugin/after_choice.py); `starts` keeps it.
   if(request.method==='POST'&&/^\/gtmworks\/routine-after\/(on|off)$/.test(request.url)) {
    const body=JSON.parse(raw||'{}'); settings.afterAsked.push({act:request.url.split('/').at(-1),body});
    const jobOf=(/** @type {{profile:string,job:string}} */ one)=>settings.cron.get(one.profile)?.find((/** @type {any} */ each)=>each.id===one.job);
    const job=jobOf(body); if(!job) return send(response,200,{state:'missing'});
    const file=`gtmworks-after-${job.id}.py`; const held=settings.starts.get(job.id)?.sources??[];
    if(request.url.endsWith('/off')) { if(job.script===file) job.script=null; settings.starts.delete(job.id); return send(response,200,{state:'off'}); }
    const sources=body.after.map((/** @type {any} */ one)=>{
     const kept=held.find((/** @type {any} */ row)=>row.profile===one.profile&&row.job===one.job), found=jobOf(one);
     return found?{state:'not_run',at:null,good:null,removed:false,...kept,...one,agent:settings.profiles.get(one.profile)?.display_name??'Lead',name:found.name}:kept;
    });
    const loops=(/** @type {any[]} */ from,/** @type {Set<string>} */ seen=new Set())=>from.some(one=>one.job===job.id||!seen.has(one.job)&&!!seen.add(one.job)&&!!jobOf(one)&&loops(settings.starts.get(one.job)?.sources??[],seen));
    const why=sources.includes(undefined)?'gone':job.schedule.kind!=='cron'||!/^\d{1,2} \d{1,2} \S+ \S+ \S+$/.test(job.schedule.expr)?'schedule':job.script===`gtmworks-look-${job.id}.py`?'look':job.monitor_url?'page':job.script&&job.script!==file?'script'
     :sources.length>8?'most':loops(sources)?'loop':null;
    if(why) return send(response,200,{state:'refused',why});
    if(body.check!==true) { job.script=file; settings.starts.set(job.id,{slept:false,ran_at:null,ran_as:null,...settings.starts.get(job.id),job:job.id,sources}); }
    return send(response,200,{state:'on'});
   }
   // #4198, #4199, #5160, #5940: gtmworks's plugin's routes on the gateway's own listener. An install with none of the Apps has no figure, and no Saved one; a test
   // gives `adAnswers` a function of the body for the route it needs answered, or a promise of the answer.
   if(request.method==='POST'&&/^\/gtmworks\/(ad-|sales|analytics\/|figures)/.test(request.url)) {
    const body=JSON.parse(raw||'{}'); settings.adAsked.push({path:request.url,body});
    return void Promise.resolve(settings.adAnswers[request.url]?.(body)).then(answer=>send(response,200,answer??(request.url==='/gtmworks/figures'?{state:'read',today:new Date().toISOString().slice(0,10),figures:[],own:[]}:{state:'no_app'})));
   }
   if(request.method==='POST'&&request.url==='/gtmworks/work-faults'&&!settings.workFaultsGone) {
    const asked=JSON.parse(raw||'{}').profiles; settings.workAsked.push(asked);
    return send(response,200,{profiles:Object.fromEntries(Object.keys(asked).map(name=>{
     const held=settings.workFaults.get(name)??{}; const provider=profileOf(name)?.provider;
     if(!profileOf(name)) return [name,null];
     const well=job=>!job.last_status||['ok','delivery_queued'].includes(job.last_status), quiet=job=>well(job)&&/^gtmworks-(?:look|after)-/.test(job.script??'');
     const failed=cronStore(name).filter(job=>!well(job)||quiet(job));
     return [name,{served:held.served!==false,apps:held.apps===undefined?[]:held.apps,requests:held.requests===undefined?[]:held.requests,
      routines:held.routines===null?null:held.served===false?[]:failed.map(job=>({id:job.id,stopped:job.last_status==='cancelled',quiet:quiet(job),cause:'other',at:Date.parse(job.last_run_at)/1000||null,providers:provider?[provider]:[],...held.causes?.[job.id]}))}];
    }))});
   }
   const toolsetsPath=request.url.match(/^\/p\/([^/]+)\/v1\/toolsets$/);
   if(toolsetsPath&&!profileOf(decodeURIComponent(toolsetsPath[1]))&&settings.unknownProfiles.includes(decodeURIComponent(toolsetsPath[1]))) return send(response,404,{error:'Unknown or unconfigured profile'});
   if(toolsetsPath) { const name=decodeURIComponent(toolsetsPath[1]); const enabled=enabledToolsets(profileOf(name)?.config); return send(response,200,{object:'list',platform:'api_server',data:[...configurable.map(toolset=>({name:toolset,enabled:enabled.includes(toolset)})),...appToolsets(profileOf(name)?.config),...(pluginLoaded(settings,name)?[{name:'gtmworks',label:'🔌 Gtmworks',description:pluginDescription(settings,name),enabled:true,tools:[...everyAgentTools,...(pluginToolOffered(settings,name)?mainAgentTools:[])]}]:[])]}); }
   // A session's sidebar flag (#674; api_server.py _handle_patch_session): archived on the profile's own sessions, a
   // session the profile does not keep is 404 session_not_found, and a field it does not take is refused.
   const sessionPatch=request.method==='PATCH'&&request.url.match(/^\/p\/([^/]+)\/api\/sessions\/([^/?]+)$/);
   if(sessionPatch) {
    const [owner,id]=[decodeURIComponent(sessionPatch[1]),decodeURIComponent(sessionPatch[2])];
    const body=JSON.parse(raw||'{}');
    settings.sessionMarks.push({profile:owner,session:id,body,authorization:request.headers.authorization});
    if(settings.sessionMarkStatus) return send(response,settings.sessionMarkStatus,{error:{message:'Service unavailable'}});
    if(settings.sessionMarkRefused.has(`${owner}:${id}`)) return send(response,503,{error:{message:'Service unavailable'}});
    if(Object.keys(body).some(field=>!['title','end_reason','pinned','archived','hidden','unread'].includes(field))) return send(response,400,{error:{message:'Unsupported session fields',code:'unsupported_session_field'}});
    const kept=settings.sessions.get(id)?.profile===owner||settings.runs.some(run=>run.session===id&&run.profile===owner);
    if(!kept) return send(response,404,{error:{message:`Session not found: ${id}`,code:'session_not_found'}});
    if('title' in body) {
     const title=String(body.title??'').trim();
     if(title.length>100||title&&[...settings.sessionTitles].some(([held,taken])=>taken===title&&held!==`${owner}:${id}`&&held.startsWith(`${owner}:`))) return send(response,400,{error:{message:`Title '${title}' is already in use`,code:'invalid_title'}});
     if(title) settings.sessionTitles.set(`${owner}:${id}`,title); else settings.sessionTitles.delete(`${owner}:${id}`);
    }
    if(body.archived===true) settings.archivedSessions.add(`${owner}:${id}`); else if(body.archived===false) settings.archivedSessions.delete(`${owner}:${id}`);
    return send(response,200,{object:'hermes.session',session:{id,title:settings.sessionTitles.get(`${owner}:${id}`)??null,archived:settings.archivedSessions.has(`${owner}:${id}`)}});
   }
   // A session deleted (#1261; api_server.py _handle_delete_session, docs/engine-probes/session-delete.md): a profile's own
   // session goes with its title and marks; one it does not keep is 404 session_not_found, and one with a Run still open
   // is refused 409 session_active_turn and kept whole.
   const sessionDelete=request.method==='DELETE'&&request.url.match(/^\/p\/([^/]+)\/api\/sessions\/([^/?]+)$/);
   if(sessionDelete) {
    const [owner,id]=[decodeURIComponent(sessionDelete[1]),decodeURIComponent(sessionDelete[2])];
    settings.sessionDeletes.push({profile:owner,session:id,authorization:request.headers.authorization});
    if(settings.sessionDeleteStatus) return send(response,settings.sessionDeleteStatus,{error:{message:'Service unavailable'}});
    if(settings.unknownProfiles.includes(owner)) return send(response,404,{error:'Unknown or unconfigured profile'});
    if(settings.sessions.get(id)?.profile!==owner) return send(response,404,{error:{message:`Session not found: ${id}`,code:'session_not_found'}});
    // A socket Turn holds the same turn lease as a Run (conversation-socket.md, 10.6 and 10.7).
    if(settings.sessionsBusy.has(`${owner}:${id}`)||[...settings.chat.live.values()].some(chat=>chat.stored===id&&chat.running)) return send(response,409,{error:{message:`session '${id}' (or a delegate child) has an active turn lease or compression lock`,code:'session_active_turn'}});
    settings.sessions.delete(id); settings.sessionTitles.delete(`${owner}:${id}`); settings.archivedSessions.delete(`${owner}:${id}`);
    return send(response,200,{object:'hermes.session.deleted',id,deleted:true});
   }
   // The create-if-missing of a profile's one Bot Chat (#1027; api_server_bot_chat.py create_peer_bot_chat, the create
   // `hermes peer dm` makes): a session titled exactly `Bot Chat`, 201 with its id, refused a second time as
   // invalid_title and refused any field but the title and the source.
   const sessionCreate=request.method==='POST'&&request.url.match(/^\/p\/([^/]+)\/api\/sessions$/);
   if(sessionCreate) {
    const owner=decodeURIComponent(sessionCreate[1]); const sent=JSON.parse(raw||'{}');
    if(Object.keys(sent).some(field=>!['title','source'].includes(field))) return send(response,400,{error:{message:'A Bot Chat session takes a title and a source only',code:'bot_chat_parameters_unsupported'}});
    if(sent.title!=='Bot Chat') return send(response,400,{error:{message:`A Bot Chat session is titled 'Bot Chat'`,code:'invalid_title'}});
    const held=settings.botChats.get(owner);
    if(held) return send(response,400,{error:{message:`A session titled 'Bot Chat' already exists on ${owner}`,code:'invalid_title'}});
    const id=`local-${randomUUID().replaceAll('-','')}`;
    settings.botChats.set(owner,{id,title:sent.title});
    settings.sessions.set(id,{profile:owner,messages:[],started_at:Date.now()/1000});
    settings.sessionTitles.set(`${owner}:${id}`,sent.title);
    return send(response,201,{session:{id,source:'cli',user_id:'api-peer',title:sent.title}});
   }
   const runPath=request.url.match(/^\/p\/[^/]+\/v1\/runs(?:\/([^/]+))?$/);
   if(runPath&&request.method==='POST'&&!runPath[1]) {
    const key=request.headers['idempotency-key'];
    const onSession=(()=>{ try { const sent=JSON.parse(raw); return typeof sent?.session_id==='string'?sent.session_id:null; } catch { return null; } })();
    // A session the Engine's socket made belongs to the socket's host: the Run API refuses a turn on it, with the socket
    // open or closed (docs/engine-probes/conversation-socket.md, lines 7.4 and 7.5; #1462).
    if(onSession&&settings.chat.made.has(onSession)) return send(response,409,{error:{message:'permission_denied',type:'invalid_request_error',param:null,code:'permission_denied'}});
    let run=settings.runs.find(run=>key&&run.key===key);
    // As the pinned release does (api_server_runs.py, run idempotency): the same key with another body is a conflict.
    if(run&&run.body!==raw) return send(response,409,{error:{message:'Idempotency-Key reused with a different request',code:'idempotency_key_conflict'}});
    if(!run) {
     const sent=JSON.parse(raw);
     if(settings.refusedModels.has(sent.model)) return send(response,400,{error:{message:`Model '${sent.model}' is not available`,type:'invalid_request_error'}});
     const asked=settings.questions(inputText(sent.input)).map(each=>({prompt_id:randomUUID().replaceAll('-','').slice(0,10),question:each.question,choices:each.choices??[],multi_select:each.multi_select===true,said:each.said,settled:null}));
     const approvals=settings.approvals(inputText(sent.input)).map(each=>({request_id:randomUUID().replaceAll('-',''),...requestOf(each),call:each.call,choices:each.choices??['once','deny','session','always'],said:each.said,settled:null}));
     const runProfile=decodeURIComponent(request.url.match(/^\/p\/([^/]+)\//)?.[1]||'default');
     // A Run whose session is the profile's Bot Chat is a Bot Chat turn (#1027): it answers a delivery id, its event
     // stream carries only its end, and the stored message names the delivery as `bot:<delivery_id>`.
     const botChat=typeof sent.session_id==='string'&&[...settings.botChats.values()].some(chat=>chat.id===sent.session_id);
     const asks=settings.routineAsks(inputText(sent.input));
     if(asks&&enabledToolsets(profileOf(runProfile)?.config).includes('cronjob')) cronStore(runProfile).push(cronJob({...asks,origin:{platform:'api_server'}}));
     run={id:`run_${instance}_${settings.runs.length+1}`,profile:runProfile,key,session:request.headers['x-hermes-session-key'],input:sent.input,instructions:sent.instructions,history:sent.conversation_history,body:raw,reads:0,asked,approvals,created:Date.now()/1000,author:sent.author?.id,
      ...(botChat?{botChat:true,deliveryId:randomUUID().replaceAll('-','')}:{}),
      told:(settings.sessions.get(typeof sent.session_id==='string'?sent.session_id:request.headers['x-hermes-session-key'])?.messages??[]).filter(message=>message.role==='user'&&String(message.content).startsWith('[kanban]')).map(message=>message.content)}; settings.runs.push(run);
     const card=enabledToolsets(profileOf(runProfile)?.config).includes('kanban')?settings.kanbanAsks(inputText(sent.input),String(sent.instructions??'')):null;
     if(card) run.card=card;
     const agent=pluginToolOffered(settings,runProfile)&&typeof sent.session_id==='string'?settings.agentAsks(inputText(sent.input)):null;
     if(agent) run.agent=agent;
     const setting=pluginToolOffered(settings,runProfile)&&typeof sent.session_id==='string'?settings.settingAsks(inputText(sent.input)):null;
     if(setting&&!agent) run.setting=setting;
     const teamRoutine=pluginToolOffered(settings,runProfile)&&typeof sent.session_id==='string'?settings.teamRoutineAsks(inputText(sent.input)):null;
     if(teamRoutine) run.teamRoutine=teamRoutine;
     const skillEdit=enabledToolsets(profileOf(runProfile)?.config).includes('skills')?settings.skillAsks(inputText(sent.input),name=>{ const owner=skillOwner(runProfile,name); return owner?settings.skills.get(owner).get(name):null; }):null;
     if(skillEdit) run.skillEdit=skillEdit;
     const runProvider=sent.provider??profileOf(runProfile)?.provider;
     const runModel=sent.model??profileOf(runProfile)?.model;
     const accounts=(settings.defaultPool[runProvider]||[]).filter(row=>row.auth_type==='oauth');
     // One provider's accounts in the pool's order: each switched on and not exhausted is asked until one has quota.
     const tryAccounts=(provider,model,rows,{record})=>{
      let using=null;
      for(const row of rows) {
       if(row.off||row.last_status==='exhausted') continue;
       settings.modelCalls.push({run:run.id,account:row.id,provider,model});
       if(using&&record) settings.switches.push({id:randomUUID().replaceAll('-',''),provider,from:using.id,to:row.id,at:Date.now()/1000});
       using=row;
       if(!settings.outOfQuota.has(row.id)) { settings.answeredOn.set(run.id,row.id); run.served={provider,model}; return true; }
       row.last_status='exhausted';
      }
      return false;
     };
     // The pair that answered (api_server_runs.py _served_runtime): the Run's own, or the fallback entry it moved to.
     if(runProvider&&runModel) run.served={provider:runProvider,model:runModel};
     run.requested=sent.provider&&sent.model?{provider:sent.provider,model:sent.model}:null;
     if(accounts.length&&!tryAccounts(runProvider,runModel,accounts,{record:true})) {
      const saved=profileOf(runProfile)?.config||{};
      const entries=raw=>(Array.isArray(raw)?raw:raw&&typeof raw==='object'?[raw]:[]).filter(entry=>entry?.provider&&entry?.model);
      for(const entry of [...entries(saved.fallback_providers),...entries(saved.fallback_model)]) {
       settings.fallbacks.push({run:run.id,provider:entry.provider,model:entry.model});
       if(tryAccounts(entry.provider,entry.model,settings.defaultPool[entry.provider]||[],{record:false})) break;
      }
      if(!settings.answeredOn.has(run.id)) run.outOfAccounts=true;
     }
     streams.set(run.id,{backlog:[],next:0,ended:false,readers:new Set()});
     if(run.card&&typeof sent.session_id!=='string') madeCard(run);
     if(typeof sent.session_id==='string') { run.sessionId=sent.session_id; run.session=sent.session_id; void play(run); }
    }
    // A start whose answer is lost: the run exists, but the connection closes before any answer (loseStarts of them).
    if(settings.loseStarts>0) { settings.loseStarts--; request.socket.destroy(); return; }
    // A slow Engine (#756): the start is answered this many milliseconds late, the run already made.
    const started={run_id:run.id,status:'started',replayed:run.reads>0};
    if(settings.startDelay>0) { owe(response,()=>send(response,202,started),settings.startDelay); return; }
    // Starts held until the test answers them (`answerStarts`, #1496), the runs already made.
    if(settings.holdStarts) { heldStarts.push(()=>send(response,202,started)); return; }
    return send(response,202,started);
   }
   if(runPath&&request.method==='GET') {
    const run=settings.runs.find(run=>run.id===runPath[1]);
    // A Run a spec's in-process fake engine started on this profile (`heldElsewhere`) is this Engine's too: the lane's
    // worker reads it here as still running, never as lost, and the spec's own reader closes it (#889).
    if(!run&&settings.heldElsewhere?.(runPath[1])) return send(response,200,{object:'hermes.run',run_id:runPath[1],status:'running',pending_controls:[]});
    if(!run) return send(response,404,{error:{message:`Run not found: ${runPath[1]}`,code:'run_not_found'}});
    // As measured on the pinned release (#141, the install check): a Run's record has when it was made and nothing of when
    // it ended; its end is in its events.
    const times={created_at:run.created};
    if(run.sessionId&&!run.stopped&&!run.cancelled) {
     // What a Run on a chosen session waits on now (#878), in the record's own shape, as below.
     // A Bot Chat turn's prompts wait on the session, so its Run reads running with no pending controls (bot-mode.md, 7b and 7d).
     const question=run.botChat?null:run.asked.find(asked=>asked.live&&!asked.settled);
     const approval=run.botChat?null:run.approvals.find(asking=>asking.live&&!asking.settled);
     return send(response,200,{object:'hermes.run',run_id:run.id,status:run.liveFailed?'failed':run.liveDone?'completed':approval?'waiting_for_approval':run.turnStarted?'running':'queued',session_id:run.session,...times,...(run.deliveryId?{delivery_id:run.deliveryId}:{}),
      pending_controls:question?[{kind:'clarify',prompt_id:question.prompt_id,execution_generation:1,question:`${question.question}\nReply "skip" to skip this question.`,choices:question.choices.map((choice,index)=>index===0&&question.choices.length>=2?`${choice} (Recommended)`:choice),multi_select:question.multi_select}]:approval?[approvalControl(approval)]:[],
      // The pair that answered a finished Run (api_server_runs.py _served_runtime), as on a Run with no session.
      ...(run.liveDone&&run.served?{runtime:{...run.served,route_source:run.requested?'raw_request':'global',...(run.requested?{requested:run.requested}:{})}}:{}),
      ...(run.liveDone?{output:run.output??settings.reply(inputText(run.input),[],[])}:{}),...(run.liveFailed&&run.outOfAccounts?{output:settings.modelCalls.some(call=>call.run===run.id)?settings.noAccountText:settings.usageLimitText}:run.liveFailed&&settings.failure?{output:failsBeforeTurn()?noProviderCopy:settings.failure}:{})});
    }
    if(run.stopped||run.cancelled) { endEvents(run.id,'run.cancelled'); return send(response,200,{object:'hermes.run',run_id:run.id,status:'cancelled',session_id:run.session,pending_controls:[],...times}); }
    // As measured on the pinned release: the skip hint is appended to the question, and the first of two or more
    // choices is marked recommended.
    const waiting=run.asked?.find(asked=>!asked.settled);
    if(waiting) paused(run,waiting.prompt_id,'clarify',waiting.said);
    if(waiting) return send(response,200,{object:'hermes.run',run_id:run.id,status:'running',session_id:run.session,pending_controls:[{kind:'clarify',prompt_id:waiting.prompt_id,execution_generation:1,
     question:`${waiting.question}\nReply "skip" to skip this question.`,choices:waiting.choices.map((choice,index)=>index===0&&waiting.choices.length>=2?`${choice} (Recommended)`:choice),multi_select:waiting.multi_select}]});
    // The request as the pinned release keeps it (gateway/session_pending_controls.py register): its words and the
    // choices it takes back, in pending_controls.
    const standing=allowlistOf(run.profile);
    for(const each of run.approvals||[]) { if(each.settled) continue; if(!each.kept.some(key=>standing.includes(key))) break; Object.assign(each,{settled:'answered',choice:'standing'}); }
    const asking=run.approvals?.find(each=>!each.settled);
    if(asking) paused(run,asking.request_id,'terminal',asking.said);
    if(asking) return send(response,200,{object:'hermes.run',run_id:run.id,status:'waiting_for_approval',session_id:run.session,...times,pending_controls:[approvalControl(asking)]});
    const done=run.reads++>=settings.pendingReads;
    if(done&&run.outOfAccounts) { endEvents(run.id,'run.failed'); return send(response,200,{object:'hermes.run',run_id:run.id,status:'failed',session_id:run.session,...times,
     output:settings.modelCalls.some(call=>call.run===run.id)?settings.noAccountText:settings.usageLimitText,pending_controls:[]}); }
    if(done) endEvents(run.id,settings.ending==='completed'?'run.completed':'run.failed',settings.ending==='failed'&&failsBeforeTurn()?{error:settings.failure}:{});
    return send(response,200,{object:'hermes.run',run_id:run.id,status:done?settings.ending:'running',session_id:run.session,...times,...(done&&settings.ending==='completed'&&run.served?{runtime:{...run.served,route_source:run.requested?'raw_request':'global',...(run.requested?{requested:run.requested}:{})}}:{}),...(done&&settings.ending==='completed'?{output:settings.reply(inputText(run.input),(run.asked||[]).map(asked=>asked.answer??null),(run.approvals||[]).map(asking=>asking.choice??null))}:{}),...(done&&settings.ending==='failed'&&settings.failure?{output:failsBeforeTurn()?noProviderCopy:settings.failure}:{}),...(done&&settings.usage?{usage:settings.usage}:{}),pending_controls:[]});
   }
   // The run's own routes (api_server_runs.py): stop, the answer to the question it waits for, which takes exactly
   // request_id, execution_generation and answer, and the choice for the request it waits on, which takes exactly
   // request_id, execution_generation and choice (api_server_authority_runs.py respond_run, #1139).
   const runAction=request.url.match(/^\/p\/[^/]+\/v1\/runs\/([^/]+)\/(stop|clarify|approval)$/);
   if(runAction&&request.method==='POST') {
    const run=settings.runs.find(run=>run.id===runAction[1]);
    if(runAction[2]==='stop') {
     if(!run) return send(response,404,{error:{message:`Run not found: ${runAction[1]}`,code:'run_not_found'}});
     // A Run held before it began stops there too: the session's next Run goes on, as the Engine's does.
     // A Bot Chat's turn is the session's, not the Run's: the Run reads cancelled while the turn finishes with its reply, and
     // only a viewer's `session.interrupt` cuts it (bot-mode.md, question 2; #2079).
     if(run.botChat) run.cancelled=true; else run.stopped=true;
     run.release?.(); return send(response,200,{run_id:run.id,status:'stopping'});
    }
    let body=null; try { body=JSON.parse(raw); } catch { body=null; }
    if(runAction[2]==='approval') {
     // `holdPermit` keeps the next approval open at the Engine until the promise it gives settles (#1125); the route
     // then answers it as it would have on arrival.
     if(settings.holdPermit) { const held=settings.holdPermit; settings.holdPermit=null; return void held(runAction[1]).then(()=>{ approve(); }); }
     return approve();
    }
    function approve() {
     const permitted=(status,result)=>{ settings.permits.push({run:runAction[1],status,body}); return send(response,status,settings.flatPermitErrors&&result.error?result.error:result); };
     if(!run) return permitted(404,{error:{message:`Run not found: ${runAction[1]}`,code:'run_not_found'}});
     if(!body||typeof body!=='object') return permitted(400,{error:{message:'Invalid JSON'}});
     const invalid=()=>permitted(400,{error:{message:'invalid_params',code:'invalid_params'}});
     if(Object.keys(body).sort().join()!=='choice,execution_generation,request_id') return invalid();
     // A Run that no longer runs its turn, or another turn's generation, is stale; a request it no longer waits on
     // (answered, timed out, another id) is not pending; a choice the request does not offer is refused.
     const ended=run.stopped||run.liveDone||!run.asked.some(each=>!each.settled)&&!run.approvals.some(each=>!each.settled)&&run.reads>settings.pendingReads;
     if(ended||body.execution_generation!==1) return permitted(409,{error:{message:'stale_generation',code:'stale_generation'}});
     const asking=run.approvals.find(each=>!each.settled&&each.request_id===body.request_id);
     if(!asking) return permitted(409,{error:{message:'approval_not_pending',code:'approval_not_pending'}});
     if(!asking.choices.includes(body.choice)) return invalid();
     const choice=body.choice;
     Object.assign(asking,{settled:'answered',choice});
     if(choice==='always') settings.keepAlways(run,asking);
     return permitted(200,{run_id:run.id,status:'resolved',prompt_id:asking.request_id});
    }
    const answered=(status,result)=>{ settings.answers.push({run:runAction[1],status,body}); return send(response,status,result); };
    if(!body||typeof body!=='object'||Object.keys(body).sort().join()!=='answer,execution_generation,request_id'||typeof body.answer!=='string') return answered(400,{error:{message:'Invalid parameters',code:'invalid_params'}});
    if(!run) return answered(404,{error:{message:`Run not found: ${runAction[1]}`,code:'run_not_found'}});
    const asked=run.asked?.find(each=>each.prompt_id===body.request_id);
    const ended=run.stopped||run.liveDone||!run.asked?.some(each=>!each.settled)&&run.reads>settings.pendingReads;
    if(!asked||body.execution_generation!==1||ended||asked.settled==='expired') return answered(409,{error:{message:'Stale generation',code:'stale_generation'}});
    if(asked.settled) return answered(409,{error:{message:'No clarify request is pending',code:'approval_not_pending'}});
    Object.assign(asked,{settled:'answered',answer:body.answer});
    return answered(200,{run_id:run.id,status:'resolved',prompt_id:asked.prompt_id});
   }
   // A run's events, read again after `last_seq` (or Last-Event-ID): the stream opens with a comment, says so when older
   // events it had are gone, replays the rest and follows the run until it ends.
   const eventsPath=request.url.match(/^\/p\/[^/]+\/v1\/runs\/([^/?]+)\/events(?:\?(.*))?$/);
   if(eventsPath&&request.method==='GET') {
    if(settings.stallEvents) return;
    const stream=streams.get(decodeURIComponent(eventsPath[1]));
    if(!stream) return send(response,404,{error:{message:`Run not found: ${eventsPath[1]}`,code:'run_not_found'}});
    const raw=request.headers['last-event-id']??new URLSearchParams(eventsPath[2]||'').get('last_seq');
    const parsed=Number.parseInt(String(raw??''),10); const last=Number.isNaN(parsed)?-1:Math.max(-1,parsed);
    response.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'}); response.write(': open\n\n');
    const replay=stream.backlog.filter(item=>item.seq>last);
    if(replay.length&&replay[0].seq>last+1) response.write(`data: ${JSON.stringify({event:'replay.truncated',run_id:eventsPath[1],oldest_retained_seq:replay[0].seq})}\n\n`);
    for(const item of replay) { if(!item.event) return response.end(': stream closed\n\n'); response.write(frame(item)); }
    if(stream.ended) return response.end(': stream closed\n\n');
    stream.readers.add(response); response.on('close',()=>stream.readers.delete(response));
    return;
   }
   send(response,200,request.url.endsWith('/health')?{status:'ok',platform:'hermes-agent',version:settings.version}:{object:'hermes.api_server.capabilities',platform:'hermes-agent',features:settings.features});
  });
 });
 // The routes and answers observed on the pinned release's dashboard (port 9119), authenticated by its session token.
 const manage=(/** @type {import('node:http').IncomingMessage} */ request,/** @type {import('node:http').ServerResponse} */ response)=>{
  const chunks=/** @type {Buffer[]} */([]); request.on('data',chunk=>{chunks.push(chunk);}); request.on('end',async()=>{
   const bytes=Buffer.concat(chunks); const raw=bytes.toString('utf8');
   let body=null; try { body=raw?JSON.parse(raw):null; } catch { body=null; }
   const recorded={method:request.method,path:request.url,authorization:request.headers.authorization,range:request.headers.range,prefix:request.headers['x-forwarded-prefix'],body,answered:false};
   settings.managementRequests.push(recorded);
   // `answered` once the whole answer has left, however late the disorderly mode lets it go: a test that needs a read to
   // have landed waits on it rather than on the request's arrival (#3814).
   response.once('finish',()=>{ recorded.answered=true; });
   const url=new URL(request.url,'http://management');
   // The vendor's redirect reaches Hermes's OAuth callback with no session token; it answers with its own page.
   const callback=url.pathname.match(/^\/api\/mcp\/oauth\/callback\/([^/]+)$/);
   if(callback&&request.method==='GET') {
    settings.appCallbacks.push(url.search);
    const page=(code,html)=>{response.writeHead(code,{'Content-Type':'text/html'});response.end(html);};
    const flow=[...settings.appFlows.values()].find(found=>found.server===decodeURIComponent(callback[1])&&found.status==='authorization_required'&&found.state===url.searchParams.get('state'));
    if(!flow) return page(404,'<h1>OAuth flow expired</h1><p>Return to Hermes and try again.</p>');
    if(url.searchParams.get('error')) { flow.status='error'; return page(400,'<h1>Authorization failed</h1><p>Return to Hermes for details.</p>'); }
    if(settings.approveApps) { flow.status='approved'; settings.appTokens.add(`${flow.profile}:${flow.server}`); }
    else flow.status='callback_received';
    return page(200,'<h1>Authorization received</h1><p>You can close this tab and return to Hermes.</p>');
   }
   if(request.headers.authorization!==`Bearer ${settings.key}`) return send(response,401,{error:'session_expired',message:request.headers.authorization});
   if(settings.managementStatus!==200) return send(response,settings.managementStatus,{detail:request.headers.authorization});
   const answeredFor=url.searchParams.get('profile')??(typeof body?.profile==='string'?body.profile:'');
   if(settings.profileStatus.has(answeredFor)) return send(response,settings.profileStatus.get(answeredFor),{detail:'Profile unavailable'});
   // An Agent's Library (#194, #395). `/api/files?path=` lists a folder under the managed root with each entry's size,
   // time and resolved path (hermes_cli/web_routers/files.py 616, web_server_files.py _managed_file_entry), refusing a
   // path outside it (403), and `/api/files/download?path=` serves one file of it (files.py 813). `/api/fs/read-text` and
   // `/api/fs/download` with a profile read that profile's ssh workspace, the work sandbox (files.py 1032 and 1356 through
   // _remote_fs_backend): a /work path is the work folder, and any other path is not a file the sandbox holds (404).
   if(url.pathname.startsWith('/api/fs/')&&settings.sandboxDown) return send(response,503,{detail:'SSH workspace unavailable'});
   if(/^\/api\/(fs\/(read-text|download)|files\/download)$/.test(url.pathname)&&settings.filesRefused.has(url.searchParams.get('path')||'')) return send(response,403,{detail:'Access denied'});
   if(url.pathname==='/api/files/upload'&&request.method==='POST') {
    // A relative path is under the locked root, /opt/data (web_server_files.py _resolve_managed_path).
    const asked=typeof body?.path==='string'?body.path:'';
    const path=asked&&!asked.startsWith('/')?`/opt/data/${asked}`:asked;
    if(!path.startsWith('/opt/data/')||path.split('/').includes('..')) return send(response,403,{detail:'Path outside managed files root'});
    // A folder that holds a sign-in takes nothing, Codex's own among them (v1.1.0 web_routers/files.py _refuse_sensitive_write).
    if(path.toLowerCase().split('/').includes('.codex')) return send(response,403,{detail:'Writing sensitive files is not allowed'});
    const data=/^data:[^;,]*;base64,(.*)$/.exec(typeof body?.data_url==='string'?body.data_url:'');
    if(!data) return send(response,400,{detail:'Invalid data URL'});
    const cut=path.lastIndexOf('/'), name=path.slice(cut+1);
    // Every folder above the file is made, as target.parent.mkdir(parents=True) does.
    for(let at=path.slice(0,cut);at.length>'/opt/data'.length;at=at.slice(0,at.lastIndexOf('/'))) {
     const parent=at.slice(0,at.lastIndexOf('/')), folder=at.slice(at.lastIndexOf('/')+1);
     const held=settings.files.get(parent)??[];
     if(!held.some(entry=>entry.name===folder)) settings.files.set(parent,[...held,{name:folder,isFolder:true}]);
     if(!settings.files.has(at)) settings.files.set(at,[]);
    }
    const bytes=Buffer.from(data[1],'base64');
    const entries=(settings.files.get(path.slice(0,cut))??[]).filter(entry=>entry.name!==name);
    settings.files.set(path.slice(0,cut),[...entries,{name,size:bytes.length}]);
    settings.fileBytes.set(path,{body:bytes});
    return send(response,200,{ok:true,entry:{name,path,is_directory:false,size:bytes.length},path});
   }
   // POST /api/files/upload-stream (files.py 919): the same write as a multipart form, for a large board archive (#2162).
   if(url.pathname==='/api/files/upload-stream'&&request.method==='POST') {
    void new Response(bytes,{headers:{'content-type':String(request.headers['content-type']||'')}}).formData().then(async form=>{
     const asked=form.get('path');
     const path=typeof asked==='string'&&asked&&!asked.startsWith('/')?`/opt/data/${asked}`:String(asked??'');
     if(!path.startsWith('/opt/data/')||path.split('/').includes('..')) return send(response,403,{detail:'Path outside managed files root'});
     const file=form.get('file');
     if(!file||typeof file==='string') return send(response,422,{detail:'file is required'});
     const data=new Uint8Array(await file.arrayBuffer());
     if(data.byteLength>100*1024*1024) return send(response,413,{detail:'File is too large'});
     settings.boardArchives.set(path,data);
     const cut=path.lastIndexOf('/'), name=path.slice(cut+1);
     settings.files.set(path.slice(0,cut),[...(settings.files.get(path.slice(0,cut))??[]).filter(entry=>entry.name!==name),{name,size:data.length}]);
     return send(response,200,{ok:true,entry:{name,path,is_directory:false,size:data.length},path});
    },()=>send(response,400,{detail:'There was an error parsing the body'}));
    return;
   }
   // DELETE /api/files (web_routers/files.py 966): a file or a folder, the folder only whole with `recursive`. Used by
   // #1056's first start to take the main Agent's old copy of the plugin out of its profile, and by the Library's delete
   // in a generated images or videos folder (#1260). `..` is refused (400) and a path out of the files root (403). As on
   // the pinned Engine (docs/engine-probes/library-writes.md): the work folder is mounted read-only, so nothing in it is
   // deleted (500, a folder 409); a link listed in a folder is resolved and what it points at is deleted; every request
   // is kept in `deleted`.
   if(url.pathname==='/api/files'&&request.method==='DELETE') {
    const asked=typeof body?.path==='string'?body.path.replace(/\/+$/,''):'';
    settings.deleted.push({path:asked,recursive:body?.recursive===true});
    if(asked.split('/').includes('..')) return send(response,400,{detail:"Path cannot contain '..'"});
    // A relative path is under the locked root, as for an upload (web_server_files.py _resolve_managed_path).
    const rooted=asked&&!asked.startsWith('/')?`/opt/data/${asked}`:asked;
    if(!rooted.startsWith('/opt/data/')) return send(response,403,{detail:'Path outside managed files root'});
    const cut=rooted.lastIndexOf('/'), listed=(entriesAt(rooted.slice(0,cut))||[]).find(entry=>entry.name===rooted.slice(cut+1));
    const path=listed?.resolves&&!listed.broken?listed.resolves:rooted;
    const parent=path.slice(0,path.lastIndexOf('/')), name=path.slice(path.lastIndexOf('/')+1);
    const entry=(entriesAt(parent)||[]).find(item=>item.name===name);
    const folder=settings.files.has(path)||!!entriesAt(path)||entry?.isFolder===true, file=settings.fileBytes.has(path)||(!!entry&&entry.isFolder!==true);
    if(!folder&&!file) return send(response,404,{detail:'Path not found'});
    if(path.startsWith('/opt/data/work/')) return send(response,folder?409:500,{detail:`Could not delete path: [Errno 30] Read-only file system: '${path}'`});
    if(folder&&!body?.recursive&&(entriesAt(path)||[]).length) return send(response,409,{detail:'Directory is not empty'});
    if(folder) {
     for(const key of [...settings.files.keys()]) if(key===path||key.startsWith(`${path}/`)) settings.files.delete(key);
     for(const key of [...settings.boardArchives.keys()]) if(key===path||key.startsWith(`${path}/`)) settings.boardArchives.delete(key);
     for(const key of [...settings.fileBytes.keys()]) if(key.startsWith(`${path}/`)) settings.fileBytes.delete(key);
    } else { settings.fileBytes.delete(path); settings.boardArchives.delete(path); }
    const generated=generatedRoot.exec(parent);
    const kept=(entriesAt(parent)||[]).filter(item=>item.name!==name);
    if(generated&&!settings.files.has(parent)) settings[/** @type {'images'|'videos'} */(generated[2])].set(generated[1],kept);
    else settings.files.set(parent,kept);
    return send(response,200,{ok:true,path});
   }
   if(url.pathname==='/api/gateway/restart'&&request.method==='POST') {
    settings.restarts++;
    // Each loaded plugin's toolset carries the description its plugin.yaml held at the restart, as the Engine reports it.
    settings.pluginsLoaded=new Map([...settings.profiles].filter(([name,held])=>settings.fileBytes.has(`/opt/data/profiles/${name}/plugins/gtmworks/plugin.yaml`)
     &&Array.isArray(held.config?.plugins?.enabled)&&held.config.plugins.enabled.includes('gtmworks'))
     .map(([name])=>[name,/^description: "(.*)"$/m.exec(Buffer.from(settings.fileBytes.get(`/opt/data/profiles/${name}/plugins/gtmworks/plugin.yaml`).body).toString())?.[1]??'']));
    return send(response,200,{ok:true,pid:4242,name:'gateway-restart'});
   }
   // #2478: many of the Engine's own read routes answered in one call (gtmworks-plugin/profile_reads.py). Each path is
   // asked of this listener itself, as the plugin asks the dashboard's application, so every answer is the one a single
   // request gets; those inner requests are not calls to the Engine and are recorded as `batchedReads`, apart from `managed`.
   if(settings.earlierPlugin&&url.pathname.startsWith(`${pluginRoot}/`)&&lacksRoute(settings,request.method||'GET',url.pathname.slice(pluginRoot.length))) return send(response,404,{detail:'Not Found'});
   if(settings.earlierPlugin&&url.pathname.startsWith(`${pluginRoot}/`)&&lacksRoute(settings,request.method||'GET',url.pathname.slice(pluginRoot.length),'refuses')) return send(response,422,{detail:[{type:'missing',loc:['body','was'],msg:'Field required'}]});
   // The routes the running dashboard serves, as FastAPI states them (measured on the pinned image, #4491).
   if(url.pathname==='/openapi.json'&&request.method==='GET') {
    const paths=/** @type {Record<string,Record<string,object>>} */({});
    for(const {method,path} of pluginRoutes()) if(!lacksRoute(settings,method.toUpperCase(),path)) (paths[`${pluginRoot}${path}`]??={})[method]={};
    return send(response,200,{openapi:'3.1.0',paths});
   }
   if(url.pathname==='/api/plugins/gtmworks/reads') {
    if(!pluginLoaded(settings,url.searchParams.get('profile')||'default')) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    const paths=Array.isArray(body?.paths)?body.paths:[];
    if(!paths.length||paths.length>600||!paths.every((/** @type {unknown} */ one)=>typeof one==='string'&&batchableRead.test(one)&&!(one.startsWith(`${pluginRoot}/`)&&lacksRoute(settings,'GET',one.slice(pluginRoot.length).split('?')[0])))) return send(response,422,{detail:'not a path this route answers'});
    settings.batches.push(paths);
    const answerOne=async(/** @type {string} */ path)=>{
     try {
      // A reveal is answered from the profile's .env, as the plugin reads it with the Engine's own load_env, not through
      // the reveal route and its five per 30 seconds (profile_reads.py reveal, #2478).
      const reveal=/^\/api\/env\/reveal\?profile=([^&]+)&key=([^&]+)$/.exec(path);
      if(reveal) {
       const named=decodeURIComponent(reveal[1]); const key=decodeURIComponent(reveal[2]);
       settings.batchedReads.push(path);
       if(named!=='default'&&!settings.profiles.has(named)) return {path,status:404,body:{detail:`Profile '${named}' does not exist.`}};
       if(settings.revealFail.has(key)) return {path,status:502,body:null};
       const value=(named==='default'?settings.defaultEnv:settings.profiles.get(named)?.env??{})?.[key];
       return value===undefined?{path,status:404,body:{detail:`${key} not found in .env`}}:{path,status:200,body:{key,value}};
      }
      // Each other route has the plugin's own time (profile_reads.py SECONDS), after which its answer is a 504 and the rest
      // are kept.
      const give=AbortSignal.timeout(pluginRouteSeconds*1000);
      const answered=await fetch(`http://${request.headers.host}${path}`,{headers:{Authorization:`Bearer ${settings.key}`,'x-fake-batched':'1'},signal:give});
      const text=await answered.text(); let parsed=null; try { parsed=JSON.parse(text); } catch { parsed=null; }
      return {path,status:answered.status,body:parsed};
     } catch(error) { return {path,status:(/** @type {any} */(error))?.name==='TimeoutError'?504:502,body:null}; }
    };
    const cost=settings.batchedCost;
    const turned=(/** @type {string} */ path)=>cost>0?pluginTurn(settings,path,async()=>{ const answer=await answerOne(path); await new Promise(done=>setTimeout(done,cost)); return answer; }):answerOne(path);
    // Each answer as it lands, a JSON line each, to a caller that accepts lines; all at once, in the order asked, to any other
    // (dashboard/plugin_api.py reads).
    const lines='application/x-ndjson';
    if(settings.batchedLines&&String(request.headers.accept??'').includes(lines)) {
     response.writeHead(200,{'Content-Type':lines}); response.flushHeaders();
     await Promise.all([...new Set(paths)].map(async(/** @type {string} */ path)=>{ const answer=await turned(path); if(!response.destroyed) response.write(`${JSON.stringify(answer)}\n`); }));
     return void response.end();
    }
    return send(response,200,{ok:true,answers:await Promise.all([...new Set(paths)].map(turned))});
   }
   // #4163: the root profile's subscription accounts (gtmworks-plugin/subscription_accounts.py): each oauth entry
   // gtmworks lists, its entry id, the email it is signed in with (or null) and whether the one provider-wide usage slot
   // belongs to it. ChatGPT's email is decoded from its token's claims; Claude's is what the profile route answered for
   // its token (`claudeProfileEmails`). The legacy usage slot's owner is remembered per profile, as the plugin does, and a
   // replaced account's slot is refreshed from `refreshedUsage` after `usageRefreshDelayMs`.
   if(url.pathname==='/api/plugins/gtmworks/subscription-accounts') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(named!=='default'&&!settings.profiles.has(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    if(request.method!=='GET') return send(response,405,{detail:'Method Not Allowed'});
    if(settings.pluginRouteGone) return send(response,404,{detail:'Not Found'});
    const emailOf=(/** @type {string} */ provider,/** @type {any} */ entry)=>{
     if(provider==='openai-codex') {
      const token=String(entry.access_token||'');
      const parts=token.split('.');
      if(parts.length===3) {
       try {
        const claims=JSON.parse(Buffer.from(parts[1].replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8'));
        const profile=claims?.[codexProfileClaim];
        const email=typeof profile?.email==='string'&&profile.email.trim()?profile.email:typeof claims?.email==='string'?claims.email:'';
        return /^[^\s@]+@[^\s@]+$/.test(email.trim())?email.trim():null;
       } catch { return null; }
      }
      return null;
     }
     if(provider==='anthropic') {
      const email=settings.claudeProfileEmails.get(String(entry.access_token||''))??settings.claudeProfileEmails.get(String(entry.id||''));
      return typeof email==='string'&&/^[^\s@]+@[^\s@]+$/.test(email)?email:null;
     }
     return null;
    };
    const ownSubscription=(/** @type {any} */ entry)=>entry?.auth_type==='oauth'&&typeof entry.source==='string'&&!entry.source.startsWith('env:')&&entry.source!=='claude_code'
     &&typeof entry.id==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(entry.id);
    const scheduleRefresh=(/** @type {string} */ provider,/** @type {string} */ entryId,/** @type {string} */ key)=>{
     if(!Object.hasOwn(settings.refreshedUsage,provider)) return;
     if(settings.usageRefreshTimers.has(key)) return;
     const fresh=settings.refreshedUsage[provider];
     const timer=setTimeout(()=>{
      settings.usageRefreshTimers.delete(key);
      const rows=(settings.defaultPool[provider]||[]).filter(ownSubscription);
      if(rows.length!==1||rows[0].id!==entryId) return;
      if(fresh===null) delete settings.providerUsage[provider];
      else settings.providerUsage[provider]=structuredClone(fresh);
      settings.usageOwners.set(key,{entryId,stamp:JSON.stringify(settings.providerUsage[provider]??null)});
     },settings.usageRefreshDelayMs);
     timer.unref?.();
     settings.usageRefreshTimers.set(key,timer);
    };
    const accounts=[];
    for(const provider of ['openai-codex','anthropic']) {
     const rows=(settings.defaultPool[provider]||[]).filter(ownSubscription);
     for(const entry of rows) {
      let usage=null;
      if(rows.length===1) {
       const key=`${named}:${provider}`;
       const snapshot=settings.providerUsage[provider];
       if(snapshot===undefined||snapshot===null) {
        usage=null;
        scheduleRefresh(provider,entry.id,key);
       } else {
        const stamp=JSON.stringify(snapshot);
        const held=settings.usageOwners.get(key);
        if(!held||held.stamp!==stamp) { settings.usageOwners.set(key,{entryId:entry.id,stamp}); usage=true; }
        else if(held.entryId===entry.id) usage=true;
        else { usage=false; scheduleRefresh(provider,entry.id,key); }
       }
      }
      accounts.push({provider,account:entry.id,email:emailOf(provider,entry),usage});
     }
    }
    return send(response,200,{accounts});
   }
   // #4438: what each account of a profile's own pool can do now (gtmworks-plugin/account_states.py): the pool's entries as
   // the pool route below gives them, with the plugin's reading of each mark. `errorCode`, `resetAt` and `cooled` on an entry
   // stand for `last_error_code`, `last_error_reset_at` (in seconds: once past, the mark stays and the account works, #4488)
   // and `model_cooldowns`; `lostSignIns` names a provider whose refused sign-in the Engine took out.
   if(url.pathname==='/api/plugins/gtmworks/account-states') {
    const named=url.searchParams.get('profile')||'';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(named!=='default'&&!settings.profiles.has(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    if(settings.pluginRouteGone) return send(response,404,{detail:'Not Found'});
    if(settings.poolFail||settings.poolFailAt.has(named)) return send(response,500,{detail:'Internal Server Error'});
    return send(response,200,{accounts:[...Object.entries(poolOf(settings,named)).flatMap(([provider,entries])=>entries.map((/** @type {any} */ entry)=>({provider,account:entry.id,
     kind:entry.auth_type==='api_key'?'key':'subscription',cooled:entry.cooled??Object.keys(settings.profileCooldowns.get(named)?.[provider]??{}),
     state:!['dead','exhausted'].includes(entry.last_status??'')?'working':entry.last_status==='dead'||entry.errorCode===401?entry.auth_type==='api_key'?'key_refused':'signed_out':entry.resetAt<=Date.now()/1000?'working':'quota'}))),
     ...[...settings.lostSignIns].map(provider=>({provider,account:null,kind:'subscription',state:'signed_out',cooled:[]}))]});
   }
   // #5481: the side jobs whose chosen model was refused while another did the work (gtmworks-plugin/side_job_refusals.py),
   // as a test says for a profile.
   if(url.pathname==='/api/plugins/gtmworks/side-job-refusals') {
    const named=url.searchParams.get('profile')||'';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(!settings.profiles.has(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    if(settings.pluginRouteGone) return send(response,404,{detail:'Not Found'});
    return send(response,200,{refusals:settings.sideJobRefusals.get(named)??[]});
   }
   // #3707 closing slice: an Agent profile's alias quick commands, kept in its config.yaml quick_commands and mirrored
  // into the socket catalogue as "User commands" (gtmworks-plugin/quick_commands.py). Only aliases are listed or written.
  // #4204: the profile's looks, and one Routine's run history without the looks that woke nobody.
  if(url.pathname==='/api/plugins/gtmworks/routine-looks'&&request.method==='GET') {
   const jobs=new Set(cronStore(url.searchParams.get('profile')).map(job=>job.id));
   return send(response,200,{looks:[...settings.looks.values()].filter(look=>jobs.has(look.job))});
  }
  // #5427: what each Routine runs, as one print. Its letters are not the plugin's (tests/plugin-whiteboard-permissions.test.mjs holds those):
  // here it changes with what the plugin's changes with.
  if(url.pathname==='/api/plugins/gtmworks/routine-prints'&&request.method==='GET') {
   if(settings.pluginRouteGone) return send(response,404,{detail:'Not Found'});
   return send(response,200,{prints:cronStore(url.searchParams.get('profile')).map(job=>({job:job.id,print:routinePrint(job)}))});
  }
  // #5424: what the profile's Routines start after, a test's own rows of the plugin's answer (gtmworks-plugin/routine_after.py rows).
  if(url.pathname==='/api/plugins/gtmworks/routine-after'&&request.method==='GET') {
   const jobs=new Set(cronStore(url.searchParams.get('profile')).map(job=>job.id));
   return send(response,200,{after:[...settings.starts.values()].filter(row=>jobs.has(row.job))});
  }
  // gtmworks's `cron resume --at` (routine-again, cron/jobs.py rearm_oneshot): a one-time job only, at a moment not gone by.
  if(url.pathname.startsWith('/api/plugins/gtmworks/routine-again/')&&request.method==='POST') {
   const owner=String(url.searchParams.get('profile')); const job=cronStore(owner).find(each=>each.id===url.pathname.split('/').at(-1));
   if(!job) return send(response,404,{detail:'no such Routine'});
   let parsed; try { parsed=parseCron(body?.at); } catch(failure) { return send(response,400,{detail:failure.message}); }
   if(parsed?.kind!=='once'||job.schedule.kind!=='once') return send(response,400,{detail:'Cannot re-arm recurring jobs: re-arm is one-shot-only'});
   Object.assign(job,{schedule:parsed,schedule_display:parsed.display,repeat:{...job.repeat,completed:0},enabled:true,state:'scheduled',paused_at:null,next_run_at:parsed.run_at});
   return send(response,200,annotated(job,owner));
  }
  if(url.pathname.startsWith('/api/plugins/gtmworks/routine-runs/')&&request.method==='GET') {
   const id=url.pathname.split('/').at(-1); const owner=url.searchParams.get('profile'); const limit=Number(url.searchParams.get('limit')??20);
   if(!cronStore(owner).some(job=>job.id===id)) return send(response,404,{detail:'Job not found'});
   if(settings.cronRunsMalformed) return send(response,200,{runs:'unreadable'});
   const looks=url.searchParams.get('looks')!=='false', before=settings.runsEarlier?Infinity:Number(url.searchParams.get('before')??Infinity);
   const past=cronRuns(owner,id).filter(run=>(!looks||!settings.sessions.get(run.id)?.asleep)&&run.started_at<before);
   // Each run with how it ended in the Engine's own ledger (`endedAs`), null for one going or forgotten there.
   return send(response,200,{...(settings.runsEarlier?{}:{more:past.length>limit}),runs:past.slice(0,limit).map(run=>({...run,ended_as:settings.sessions.get(run.id)?.endedAs??null})),limit});
  }
  // #4510: what every Routine of the profile did since a time, in one answer (gtmworks-plugin/routine_week.py).
  if(url.pathname==='/api/plugins/gtmworks/routine-week'&&request.method==='GET') {
   const owner=url.searchParams.get('profile'); const since=Number(url.searchParams.get('since'));
   if(settings.pluginRouteGone) return send(response,404,{detail:'Not Found'});
   if(!profileOf(owner)) return send(response,404,{detail:`Profile '${owner}' does not exist.`});
   const histories=Object.fromEntries(cronStore(owner).map(job=>{
    if(settings.cronRunsMalformed) return [job.id,null];
    const rows=cronRuns(owner,job.id).filter(run=>![`gtmworks-look-${job.id}.py`,`gtmworks-after-${job.id}.py`].includes(job.script)||!settings.sessions.get(run.id)?.asleep).slice(0,100).map(run=>({...run,ended_as:settings.sessions.get(run.id)?.endedAs??null}));
    const older=rows.findIndex(run=>run.started_at<since&&run.ended_as!=='missed');
    return [job.id,{listed:rows.length,runs:older<0?rows:rows.slice(0,older+1)}];
   }));
   return send(response,200,{jobs:cronStore(owner),histories});
  }
  if(url.pathname==='/api/plugins/gtmworks/quick-commands') {
   const named=url.searchParams.get('profile')||'default';
   if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
   const home=named==='default'?null:settings.profiles.get(named);
   if(named!=='default'&&!home) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const readConfig=()=>named==='default'?settings.defaultConfig:(home.config||{});
   const writeConfig=next=>{ if(named==='default') settings.defaultConfig=next; else home.config=next; syncQuick(); };
   const quickMap=()=>{ const held=readConfig()?.quick_commands; return held&&typeof held==='object'&&!Array.isArray(held)?held:{}; };
   const syncQuick=()=>{ if(!settings.chat) return; settings.chat.quick.clear(); for(const [name,entry] of Object.entries(quickMap())) if(entry?.type==='alias'&&typeof entry.target==='string') settings.chat.quick.set(name,`alias → ${entry.target}`); };
   const listed=()=>Object.entries(quickMap()).flatMap(([name,entry])=>entry?.type==='alias'&&typeof entry.target==='string'?[{name,target:entry.target}]:[]);
   if(request.method==='GET') return send(response,200,{commands:listed()});
   if(request.method==='PUT'||request.method==='POST') {
    const name=typeof body?.name==='string'?body.name.trim():'';
    const target=typeof body?.target==='string'?body.target.trim():'';
    if(!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)||!/^\/[a-z][a-z0-9_-]{0,31}(?: [^\x00-\x1f\x7f]{1,200})?$/.test(target)||target.split(/\s+/)[0]===`/${name}`||Object.hasOwn(quickMap(),name)) return send(response,Object.hasOwn(quickMap(),name)?409:400,{detail:Object.hasOwn(quickMap(),name)?`Quick command '${name}' already exists.`:'Invalid quick command.'});
    const next={...readConfig(),quick_commands:{...quickMap(),[name]:{type:'alias',target}}};
    writeConfig(next);
    return send(response,200,{ok:true,command:{name,target}});
   }
   if(request.method==='DELETE') {
    const name=url.searchParams.get('name')||'';
    const held=quickMap();
    if(!held[name]||held[name].type!=='alias') return send(response,404,{detail:`Quick command '${name}' not found.`});
    const qc={...held}; delete qc[name];
    writeConfig({...readConfig(),quick_commands:qc});
    return send(response,200,{ok:true,name});
   }
   return send(response,405,{detail:'Method Not Allowed'});
  }
  if(url.pathname==='/api/plugins/gtmworks/server-restarts') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    if(typeof body?.server!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(body.server)) return send(response,422,{detail:'server'});
    if(settings.serverRestartFail.has(`${named}:${body.server}`)) return send(response,500,{detail:'Internal Server Error'});
    const entry=settings.profiles.get(named)?.config?.mcp_servers?.[body.server];
    settings.serverRestarts.set(named,[...(settings.serverRestarts.get(named)??[]),{server:body.server,entry:entry?JSON.parse(JSON.stringify(entry)):null}]);
    return send(response,200,{ok:true,server:body.server,asked:Date.now()/1000});
   }
   if(url.pathname.startsWith('/api/plugins/gtmworks/app-sign-ins/')&&!pluginLoaded(settings,'default')) return send(response,404,{detail:'Plugin not found'});
   if(answerAppSignIns(settings,{url,method:request.method,body,host:request.headers.host,send:(status,answer)=>send(response,status,answer)})) return;
   // #1384: a Plan card Run's grant given and taken back, as the plugin's route does (gtmworks-plugin/plan.py).
   if(url.pathname==='/api/plugins/gtmworks/plan-grants') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    const held=settings.planGrants.get(named)??new Map(); settings.planGrants.set(named,held);
    const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    if(request.method==='POST') {
     if(typeof body?.session_id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(String(body?.grant))||![body?.board,body?.card,body?.mention].every(one=>id.test(String(one))))
      return send(response,422,{detail:'not a grant'});
     held.set(body.session_id,{grant:body.grant,board:body.board,card:body.card,mention:body.mention});
     return send(response,200,{ok:true,session_id:body.session_id});
    }
    if(request.method==='DELETE') {
     const session=url.searchParams.get('session_id')||'';
     if(!session) return send(response,422,{detail:'session_id'});
     return send(response,200,{ok:true,session_id:session,ended:held.delete(session)?1:0});
    }
    return send(response,405,{detail:'Method Not Allowed'});
   }
   // #1569: an Agent's profile given a new name to show, as the plugin's route does (gtmworks-plugin/names.py): the name
   // trimmed, 1 to 64 characters, nothing like a secret; the profile's id kept. Another Company's profile may show it.
   // `/agent-names/if-empty` (#2391) writes only a profile that shows no name, as its own route, so an Engine whose plugin
   // predates it answers 404 and never treats it as a plain rename.
   if(url.pathname==='/api/plugins/gtmworks/agent-names'||url.pathname==='/api/plugins/gtmworks/agent-names/if-empty') {
    const conditional=url.pathname.endsWith('/if-empty');
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    const turn=settings.agentRenameAnswers.shift();
    if(settings.agentRenameFail||turn==='fail') return send(response,500,{detail:'Internal Server Error'});
    const target=typeof body?.target==='string'?body.target:'';
    const name=typeof body?.name==='string'?body.name.trim():'';
    if(!/^(co|ag)-[0-9a-f]{32}$/.test(target)) return send(response,422,{detail:{code:'profile'}});
    if(!name) return send(response,422,{detail:{code:'empty'}});
    if(name.length>64) return send(response,422,{detail:{code:'tooLong'}});
    if(/sk-[A-Za-z0-9_-]{20,}|password\s*[:=]/i.test(name)) return send(response,422,{detail:{code:'secret'}});
    const held=settings.profiles.get(target);
    if(!held) return send(response,404,{detail:{code:'missing'}});
    const old=typeof held.display_name==='string'&&held.display_name.trim()?held.display_name.trim():null;
    if(old!==name&&!(conditional&&old)) { held.display_name=name; settings.agentRenames.push({profile:target,name}); }
    if(turn==='lose') { request.socket.destroy(); return; }
    return send(response,200,{ok:true,profile:target,old,name});
   }
   const pluginRoute=url.pathname.match(/^\/api\/plugins\/gtmworks\/owner-sessions(\/offered)?$/);
   if(pluginRoute) {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    const held=settings.ownerSessions.get(named)??new Map(); settings.ownerSessions.set(named,held);
    const now=Date.now()/1000;
    if(request.method==='GET') return send(response,200,{sessions:[...held].filter(([,mark])=>mark.until>now).map(([session_id,mark])=>({session_id,...mark}))});
    // #4510: the models offered, given to the one mark that waits for them.
    if(pluginRoute[1]) {
     if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
     const mark=held.get(body?.session_id); const settled=!!mark&&mark.pending===body.marked;
     if(settled) { delete mark.pending; settings.ownerModels.push({session:body.session_id,access:body.access??null}); }
     return send(response,200,{ok:true,session_id:body?.session_id,settled});
    }
    if(request.method==='POST') {
     // A plugin that has no route to give the models later knows no mark that waits for them.
     const waits=body?.pending===true&&!lacksRoute(settings,'POST','/owner-sessions/offered');
     if(typeof body?.session_id!=='string'||!body.session_id||typeof body?.person!=='string'||!body.person) return send(response,422,{detail:'session_id, person'});
     // #3371: the Company's Members and the Agents each may talk to, as the plugin's route takes them; a malformed list
     // is refused for the whole call, as the route's own model refuses it.
     const members=body.members===undefined||body.members===null?undefined:body.members;
     if(members!==undefined&&(!Array.isArray(members)||!members.every(one=>one&&typeof one.name==='string'&&typeof one.role==='string'&&Array.isArray(one.agents)&&one.agents.every(agent=>typeof agent==='string')))) return send(response,422,{detail:'members'});
     const until=now+Math.min(Math.max(Number.isInteger(body.seconds)?body.seconds:900,1),3600);
     const tools=Array.isArray(body.tools)&&body.tools.every(tool=>['make','connections','pause'].includes(tool))?body.tools:undefined;
     const effort=typeof body.effort==='string'&&['low','medium','high'].includes(body.effort)?body.effort:undefined;
     held.set(body.session_id,{person:body.person,until,...(tools?{tools}:{}),...(members?{members}:{}),...(effort?{effort}:{}),...(typeof body.events==='string'?{events:body.events}:{}),...(waits?{pending:now}:{})});
     if(!waits) settings.ownerModels.push({session:body.session_id,access:body.access??null});
     return send(response,200,{ok:true,session_id:body.session_id,until,...(waits?{pending:now}:{})});
    }
    // #886: a person's every mark taken off, as the plugin's DELETE route does. #3903: one session's mark taken off
    // before a non-Administrator's Turn (`session_id`).
    if(request.method==='DELETE') {
     const person=url.searchParams.get('person')||'';
     const session=url.searchParams.get('session_id')||'';
     if(!person&&!session||person&&session) return send(response,422,{detail:'person or session_id'});
     if(session) {
      const removed=held.delete(session)?1:0;
      return send(response,200,{ok:true,session_id:session,removed});
     }
     let removed=0; for(const [session_id,mark] of held) if(mark.person===person) { held.delete(session_id); removed++; }
     return send(response,200,{ok:true,person,removed});
    }
    return send(response,405,{detail:'Method Not Allowed'});
   }
   // #1156: a Card's line, as the plugin's route sets it (gtmworks-plugin/lines.py): the tenant to a slug or to none and,
   // in the same step, one comment in the fixed form under `gtmworks`; the line the Card has already changes nothing.
   if(url.pathname==='/api/plugins/gtmworks/card-lines') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    const person=typeof body?.person==='string'?body.person.split(/\s+/).filter(Boolean).join(' ').slice(0,200):'';
    if(typeof body?.card!=='string'||!body.card||!person||!body||!('line' in body)) return send(response,422,{detail:'card, line, person'});
    const line=body.line;
    if(line!==null&&(typeof line!=='string'||line.length>64||line==='none'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(line))) return send(response,422,{detail:'line must be a line\'s slug, or null for Whole Company'});
    const task=settings.kanban.tasks.find(found=>found.id===body.card);
    if(!task) return send(response,404,{detail:`Card ${body.card} not found`});
    if(task.status==='archived') return send(response,409,{detail:`Card ${body.card} is archived and keeps its line`});
    const old=typeof task.tenant==='string'&&task.tenant.trim()?task.tenant:null;
    if(old===line) return send(response,200,{ok:true,card:task.id,old,new:line,changed:false,comment:null});
    task.tenant=line;
    settings.kanban.event(task.id,'edited',{fields:['tenant']});
    const text=`Line changed: ${old===null?'none':old.split(/\s+/).filter(Boolean).join(' ')} -> ${line??'none'}, by ${person}`;
    settings.kanban.comment(task.id,'gtmworks',text);
    return send(response,200,{ok:true,card:task.id,old,new:line,changed:true,comment:{id:settings.kanban.comments.length,author:'gtmworks',body:text}});
   }
   // #2977: a Card's title or body edited by a person, as the plugin's route does it (gtmworks-plugin/edits.py): over the
   // text the person read, with one `edited` event naming the field and the person, never the text.
   if(url.pathname==='/api/plugins/gtmworks/card-edits') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    const person=typeof body?.person==='string'?body.person.split(/\s+/).filter(Boolean).join(' ').slice(0,200):'';
    const field=typeof body?.title==='string'&&body.body==null?'title':typeof body?.body==='string'&&body.title==null?'body':null;
    if(typeof body?.card!=='string'||!body.card||!person||!field||typeof body.was!=='string') return send(response,422,{detail:'card, person, one of title or body, was'});
    const value=field==='title'?body.title.trim():body.body;
    if(field==='title'&&(!value||value.length>500)) return send(response,422,{detail:'title cannot be empty'});
    // The board the Card is on (#2162), as the plugin opens it; the default when none (#2984).
    const state=settings.kanban.on(typeof body.board==='string'&&body.board?body.board:'default');
    const task=state?.tasks.find(found=>found.id===body.card);
    if(!task) return send(response,404,{detail:`Card ${body.card} not found`});
    if((task[field]??'')!==(field==='title'?body.was.trim():body.was)) return send(response,409,{detail:`Card ${body.card} changed since it was read`});
    task[field]=value;
    state.event(task.id,'edited',{fields:[field],by:person});
    return send(response,200,{ok:true,card:task.id,fields:[field],by:person});
   }
   // #1160: a removed line's own Skill, deleted from the Company's shared space as the plugin's route deletes it
   // (gtmworks-plugin/lines.py remove_skill): only `line-<slug>` of a `cs-…` space; one the space lacks is left.
   if(url.pathname==='/api/plugins/gtmworks/line-skills') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='DELETE') return send(response,405,{detail:'Method Not Allowed'});
    const space=url.searchParams.get('space')??''; const slug=url.searchParams.get('slug')??'';
    if(!/^cs-[0-9a-f]{32}$/.test(space)) return send(response,422,{detail:'space must be a Company\'s shared space'});
    if(slug.length>64||slug==='none'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return send(response,422,{detail:'slug must be a line\'s slug'});
    if(!settings.profiles.has(space)) return send(response,404,{detail:`Profile '${space}' does not exist.`});
    if(settings.lineSkillRemoveFail) return send(response,500,{detail:`Skill 'line-${slug}' could not be deleted`});
    const removed=settings.skills.get(space)?.delete(`line-${slug}`)??false;
    if(removed) settings.skillLocks.delete(`${space}:line-${slug}`);
    return send(response,200,{ok:true,space,slug,removed});
   }
   // #3194: a Turn its person stopped, marked as theirs, as the plugin's route marks it (gtmworks-plugin/stops.py): the
   // stopped Turn's closing row takes the stop's mark when it is a bare failed-turn boundary, and anything else is left
   // alone; an ask naming no row marks nothing (#3225). `turnStopHold`, a promise, holds the answer until it settles;
   // `turnStopCuts` drops that many asks unanswered.
   if(url.pathname==='/api/plugins/gtmworks/turn-stops') {
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    if(settings.turnStopCuts>0) { settings.turnStopCuts--; request.socket.destroy(); return; }
    const profile=typeof body?.profile==='string'?body.profile:''; const session=typeof body?.session_id==='string'?body.session_id:'';
    // The plugin refuses a name that is no Agent's profile (stops.py AGENT); the fake knows its profiles by name.
    if(!settings.profiles.has(profile)||!session) return send(response,422,{detail:'an Agent profile and a stored session are named'});
    settings.turnStops.push({profile,session});
    const after=Number.isSafeInteger(body?.after)&&body.after>0?body.after:null;
    if(body?.after!==undefined&&after===null) return send(response,422,{detail:'the row the stopped Turn answered is a positive whole number'});
    settings.turnStops.at(-1).after=after;
    const found=settings.sessions.get(session);
    const rows=found?.profile===profile?found.messages:[];
    if(settings.turnStopHold) await settings.turnStopHold;
    // The stopped Turn's closing row: the last before the next person's message after `after`; none without one.
    let closing;
    // Rows after `after` by their place: the Engine's ids rise with it, and a row the fake's Run path writes carries none.
    // Its message may be on another row by now (#4477), and a note of the Engine's is no person's message.
    const uid=found?.dropped?.find(row=>row.id===after)?.message_uid;
    const from=after===null?-1:rows.findIndex(row=>row.id===after||uid&&row.message_uid===uid);
    if(from>=0) for(const row of rows.slice(from+1)) { if(row.role==='user') { if(['model_switch','personality_switch','auto_continue'].includes(row.display_kind)) continue; break; } closing=row; }
    const bare=closing?.role==='assistant'&&closing.display_kind==='failed_turn'&&!closing.display_metadata;
    if(bare) closing.display_metadata={interrupted:true};
    return send(response,200,{ok:true,marked:bare});
   }
   // #4041: a profile's latest failed turn for Settings › Usage's no-failed-run streak (gtmworks-plugin/usage_outcomes.py):
   // each failed-turn boundary of its sessions not marked as a person's stop (`display_metadata.interrupted`).
   if(url.pathname==='/api/plugins/gtmworks/usage-outcomes') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='GET') return send(response,405,{detail:'Method Not Allowed'});
    if(settings.pluginRouteGone) return send(response,404,{detail:'Not Found'});
    let lastFailedAt=null;
    for(const session of settings.sessions.values()) {
     if(session.profile!==named||!Array.isArray(session.messages)) continue;
     for(const message of session.messages) {
      if(message?.role!=='assistant'||message.display_kind!=='failed_turn') continue;
      let meta=message.display_metadata;
      if(typeof meta==='string') { try { meta=JSON.parse(meta); } catch { meta=null; } }
      if(meta&&typeof meta==='object'&&meta.interrupted===true) continue;
      const at=Number(message.timestamp??session.started_at);
      if(!Number.isFinite(at)||at<=0||at>Date.now()/1000+300) continue;
      if(lastFailedAt===null||at>lastFailedAt) lastFailedAt=at;
     }
    }
    return send(response,200,{lastFailedAt});
   }
   // #1923: every Agent profile's open sessions asked to rebuild their stored prompt, as the plugin's route records the
   // Engine's own profile-wide refresh epoch in each (gtmworks-plugin/prompts.py): an empty body or `{}` only.
   if(url.pathname==='/api/plugins/gtmworks/prompt-refreshes') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    if(body!==null&&body!==undefined&&!(typeof body==='object'&&!Array.isArray(body)&&!Object.keys(body).length)) return send(response,422,{detail:'only a refresh of every Agent profile\'s sessions is asked, with nothing named'});
    if(settings.promptRefreshFail) return send(response,500,{detail:'Internal Server Error'});
    const reached=[...settings.profiles.keys()].filter(name=>ownProfile.test(name));
    settings.promptRefreshes.push(reached);
    return send(response,200,{ok:true,profiles:reached.map(profile=>({profile,epoch:settings.promptRefreshes.length}))});
   }
   // #1263: a file uploaded, a folder made and a file or an empty folder deleted in a profile's own folder of the work
   // folder, as the plugin's routes answer (gtmworks-plugin/library.py), on the same entries `/api/files` lists under
   // /opt/data/work. A folder that is, or lies behind, a link (`resolved`, or an entry that `resolves` elsewhere) is
   // missing, and a name that is a link is neither written through nor deleted. Refusals carry `detail.code`.
   if(['/api/plugins/gtmworks/library-files','/api/plugins/gtmworks/library-folders'].includes(url.pathname)) {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    const folders=url.pathname.endsWith('/library-folders');
    const act=folders?'folder':request.method==='DELETE'?'delete':'upload';
    if(!(folders&&request.method==='POST')&&!(!folders&&['POST','DELETE'].includes(request.method))) return send(response,405,{detail:'Method Not Allowed'});
    const given=folders?{target:body?.target,folder:body?.folder??'',name:body?.name}:{target:url.searchParams.get('target'),folder:url.searchParams.get('folder')??'',name:url.searchParams.get('name')};
    const plain=part=>typeof part==='string'&&/^[^./\\\u0000-\u001f\u007f][^/\\\u0000-\u001f\u007f]{0,127}$/.test(part);
    const parts=given.folder===''?[]:String(given.folder).split('/');
    if(typeof given.target!=='string'||!/^(co|ag)-[0-9a-f]{32}$/.test(given.target)||parts.length>(folders?7:8)||!parts.every(plain)||!plain(given.name)||act!=='delete'&&given.name.includes(':')) return send(response,422,{detail:{code:'invalid'}});
    settings.libraryWrites.push({act,target:given.target,folder:parts.join('/'),name:given.name});
    if(settings.sandboxDown) return send(response,503,{detail:{code:'unavailable'}});
    // An upload whose bytes did not match its Content-Length (library.py Cut).
    if(settings.libraryCut&&act==='upload') return send(response,400,{detail:{code:'cut'}});
    const root=`/opt/data/work/${given.target}`; const at=[root,...parts].join('/');
    // The folder is entered only when it is itself, every name above it a folder of its own.
    let inside=!parts.length||settings.files.has(root);
    for(let n=0;inside&&n<parts.length;n++) {
     const above=[root,...parts.slice(0,n)].join('/'); const entry=(entriesAt(above)||[]).find(one=>one.name===parts[n]);
     const here=`${above}/${parts[n]}`;
     inside=!!entry&&entry.isFolder===true&&!entry.broken&&(!entry.resolves||entry.resolves===here)&&!settings.resolved.has(here)&&!!entriesAt(here);
    }
    if(!inside) return send(response,404,{detail:{code:'missing'}});
    if(!parts.length&&!settings.files.has(root)) {
     if(act==='delete') return send(response,404,{detail:{code:'missing'}});
     settings.files.set(root,[]);
    }
    const held=entriesAt(at)||[]; const entry=held.find(one=>one.name===given.name); const path=parts.length?`${parts.join('/')}/${given.name}`:given.name;
    const full=`${at}/${given.name}`;
    if(act==='delete') {
     if(!entry||entry.broken||entry.resolves&&entry.resolves!==full) return send(response,404,{detail:{code:'missing'}});
     if(entry.isFolder&&(entriesAt(full)||[]).length) return send(response,409,{detail:{code:'notEmpty'}});
     settings.files.set(at,held.filter(one=>one!==entry));
     if(entry.isFolder) settings.files.delete(full); else settings.fileBytes.delete(full);
     return send(response,200,{ok:true,path,kind:entry.isFolder?'folder':'file'});
    }
    // With `replace` (#1497) a file of that name is replaced; a folder or a link of that name stays `exists`.
    const replacing=act==='upload'&&url.searchParams.get('replace')==='true'&&!!entry&&!entry.isFolder&&!entry.broken&&(!entry.resolves||entry.resolves===full);
    if(entry&&!replacing) return send(response,409,{detail:{code:'exists'}});
    if(act==='folder') { settings.files.set(at,[...held,{name:given.name,isFolder:true}]); settings.files.set(full,[]); return send(response,200,{ok:true,path}); }
    const size=Number(request.headers['content-length']);
    if(!Number.isSafeInteger(size)) return send(response,411,{detail:{code:'length'}});
    if(size>25*1024*1024) return send(response,413,{detail:{code:'tooLarge',limit:25*1024*1024}});
    if(bytes.length!==size) return send(response,400,{detail:{code:'cut'}});
    // With `expect` (#1497), only while the file is still the one the writer read: its SHA-256, or `none` for no file.
    const expect=url.searchParams.get('expect');
    // Awaited once just before an upload's file is placed: a test lands another write there, as the Agent might.
    if(settings.beforeLibraryUpload) { const held=settings.beforeLibraryUpload; settings.beforeLibraryUpload=null; await held(); }
    if(expect!==null) {
     const now=entry||(entriesAt(at)||[]).some(one=>one.name===given.name)?createHash('sha256').update(settings.fileBytes.get(full)?.body??Buffer.alloc(0)).digest('hex'):'none';
     if(now!==expect) return send(response,409,{detail:{code:'changed'}});
    }
    settings.files.set(at,[...held.filter(one=>one!==entry),{name:given.name,size,mtime:Math.floor(Date.now()/1000)}]);
    settings.fileBytes.set(full,{body:Buffer.from(bytes)});
    return send(response,200,{ok:true,path,size});
   }
   // #2983: how far a profile's Skill locks got, as the plugin's route reads the Engine's own lock record
   // (gtmworks-plugin/skill_locks.py): every Skill whose lock the lock route ever wrote, locked or unlocked, and every lock
   // a test placed straight into `skillLocks` (a lock that landed). A Skill left out was never locked there.
   if(url.pathname==='/api/plugins/gtmworks/skill-locks'&&request.method==='GET') {
    const target=url.searchParams.get('target')??'';
    if(!/^(co|ag|cs)-[0-9a-f]{32}$/.test(target)) return send(response,422,{detail:'target must be a Company\'s or an Agent\'s profile, or a Company\'s shared space'});
    if(!settings.profiles.has(target)) return send(response,404,{detail:`Profile '${target}' does not exist.`});
    if(settings.skillLockRecordFail||settings.skillLockRecordFailOn.has(target)) return send(response,500,{detail:'The profile\'s lock record cannot be read: Expecting value'});
    const locks={};
    const own=key=>key.startsWith(`${target}:`)?key.slice(target.length+1):null;
    for(const [key,locked] of settings.skillLockRecords) if(own(key)) locks[own(key)]=locked;
    for(const key of settings.skillLocks) if(own(key)) locks[own(key)]=true;
    return send(response,200,{locks});
   }
   // #2983: a profile's own Skills on a name gtmworks reserves renamed, as the plugin's route does
   // (gtmworks-plugin/reserved.py): the Skill held under its own folder, or by its front matter's name, moves to
   // <name>-own (or -own-2 and on, never over a Skill already there), its text kept but that name, its lock record copied
   // to the new name unlocked, the reserved name's record kept, and its hub tracking dropped.
   if(url.pathname==='/api/plugins/gtmworks/reserved-skills'&&request.method==='POST') {
    const target=String(body?.target??'');
    const names=Array.isArray(body?.names)?body.names:[];
    if(!/^(co|ag|cs)-[0-9a-f]{32}$/.test(target)||!names.length||names.some(name=>!['company-knowledge','business-lines','task-drafts'].includes(name))) return send(response,422,{detail:'names must be names gtmworks reserves for its shared Skills'});
    if(!settings.profiles.has(target)) return send(response,404,{detail:`Profile '${target}' does not exist.`});
    if(settings.reservedRenameFail) return send(response,500,{detail:'Permission denied'});
    settings.reservedRenameCalls.push({target,names:[...names]});
    const own=settings.skills.get(target)||new Map();
    const frontName=content=>/^---\n[\s\S]*?^name:\s*(.+?)\s*$/m.exec(content)?.[1]??null;
    const renamed=[], unfinished=new Set();
    for(const name of new Set(names)) for(const [folder,content] of [...own]) {
     if(folder!==name&&frontName(content)!==name) continue;
     // A Skill the plugin could not move (a test names the reserved name) is put back as it was, and reported.
     if(settings.reservedRenameUnfinished.has(name)) { unfinished.add(name); continue; }
     let n=1, to=`${name}-own`;
     while(own.has(to)||[...own.values()].some(text=>frontName(text)===to)) to=`${name}-own-${++n}`;
     own.delete(folder);
     own.set(to,content.replace(/^name:[^\n]*$/m,`name: ${to}`));
     settings.skillLockRecords.set(`${target}:${to}`,false);
     settings.skillLocks.delete(`${target}:${to}`);
     settings.skillProvenance.delete(`${target}:${folder}`);
     settings.hubInstalled.get(target)?.delete(folder);
     renamed.push({from:name,to});
    }
    // #3126: each rename is kept on the profile's record until the worker says it logged it, and answered until then.
    const kept=settings.reservedJournal.get(target)||[];
    kept.push(...renamed);
    settings.reservedJournal.set(target,kept);
    if(settings.reservedRenameLoseOn.delete(target)) { request.socket.destroy(); return; }
    return send(response,200,{ok:true,renamed:kept.filter(row=>names.includes(row.from)),unfinished:[...unfinished]});
   }
   if(url.pathname==='/api/plugins/gtmworks/reserved-skills'&&request.method==='GET') {
    const target=url.searchParams.get('target')??'';
    if(!/^(co|ag|cs)-[0-9a-f]{32}$/.test(target)) return send(response,422,{detail:'target must be a Company\'s or an Agent\'s profile, or a Company\'s shared space'});
    if(!settings.profiles.has(target)) return send(response,404,{detail:`Profile '${target}' does not exist.`});
    return send(response,200,{ok:true,renamed:settings.reservedJournal.get(target)||[],unfinished:[]});
   }
   if(url.pathname==='/api/plugins/gtmworks/reserved-skills/logged'&&request.method==='POST') {
    const target=String(body?.target??'');
    if(!settings.profiles.has(target)) return send(response,404,{detail:`Profile '${target}' does not exist.`});
    if(settings.reservedLoggedFail) return send(response,500,{detail:'Permission denied'});
    const logged=Array.isArray(body?.renamed)?body.renamed:[];
    // The plugin's model takes 1 to 64 renames a call (dashboard/plugin_api.py Logged).
    if(!logged.length||logged.length>64) return send(response,422,{detail:'renamed must hold 1 to 64 renames'});
    settings.reservedLoggedCalls=(settings.reservedLoggedCalls??0)+1;
    const kept=settings.reservedJournal.get(target)||[];
    const left=kept.filter(row=>!logged.some(done=>done?.from===row.from&&done?.to===row.to));
    settings.reservedJournal.set(target,left);
    return send(response,200,{ok:true,logged:kept.length-left.length});
   }
   // #1259: a profile's hub Skills with whether each has an update and was changed where it is installed, and the update
   // of one of them, as the plugin's routes answer (gtmworks-plugin/hub.py).
   if(url.pathname==='/api/plugins/gtmworks/hub-skills'&&request.method==='GET') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    const target=url.searchParams.get('target')??'';
    if(!/^(co|ag|cs)-[0-9a-f]{32}$/.test(target)) return send(response,422,{detail:'target must be a Company\'s or an Agent\'s profile, or a Company\'s shared space'});
    if(!settings.profiles.has(target)) return send(response,404,{detail:`Profile '${target}' does not exist.`});
    const check=url.searchParams.get('check')!=='false';
    return send(response,200,{skills:[...(settings.hubInstalled.get(target)||new Map())].map(([name,held])=>{
     const now=settings.hubCatalogue.get(held.identifier);
     return {name,identifier:held.identifier,source:held.source,trust_level:held.trust_level,edited:held.edited,
      status:!check?'unchecked':!now||settings.hubSearchDown&&held.source!=='official'?'unavailable':now.version>held.version?'update_available':'up_to_date'};
    })});
   }
   if(url.pathname==='/api/plugins/gtmworks/hub-updates'&&request.method==='POST') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    const held=settings.hubInstalled.get(body?.target)?.get(body?.name);
    if(!held) return send(response,404,{detail:`Skill ${body?.name} is not a hub Skill of ${body?.target}`});
    return send(response,200,hubAction('update',body.name,()=>hubUpdate(body.target,body.name,body.force===true)));
   }
   // #1134: what the team tools carried out, as the plugin's own route answers (gtmworks-plugin/dashboard/plugin_api.py
   // /agent-acts): newest first, a session's own when it is named.
   if(url.pathname==='/api/plugins/gtmworks/agent-acts') {
    const named=url.searchParams.get('profile')||'default';
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(request.method!=='GET') return send(response,405,{detail:'Method Not Allowed'});
    const session=url.searchParams.get('session');
    const limit=Math.max(1,Math.min(Number(url.searchParams.get('limit'))||200,500));
    const after=url.searchParams.get('after');
    // #1568: an act an Agent's own save kept names the profile whose store holds it (`held`); the team tools' acts are the
    // main Agent's, read on any profile as before.
    const all=[...settings.settingActs].map((act,index)=>({...act,seq:act.seq??index+1})).filter(act=>(!act.held||act.held===named)&&(!session||act.session===session))
     .map(act=>{ const answered={...act}; delete answered.held; return answered; });
    // #1134: a reader behind the newest page asks with `after` and reads the acts in the order they were kept.
    if(after!==null) return send(response,200,{acts:all.filter(act=>act.seq>Number(after)).sort((one,other)=>one.seq-other.seq).slice(0,limit)});
    return send(response,200,{acts:all.sort((one,other)=>other.at-one.at||other.seq-one.seq).slice(0,limit)});
   }
   // #5939: what Agents changed outside, as the plugin's own route answers (plugin_api.py /outward-acts, outward.py `listed`).
   if(url.pathname==='/api/plugins/gtmworks/outward-acts') {
    const named=url.searchParams.get('profile')||'default', asked=(/** @type {string} */ name)=>url.searchParams.get(name);
    if(!pluginLoaded(settings,named)) return send(response,404,{detail:'Plugin not found'});
    if(settings.outwardActsFail) return send(response,500,{detail:'Internal Server Error'});
    if(!/^co-[0-9a-f]{32}$/.test(named)) return send(response,422,{detail:"the Company's main profile is named"});
    const limit=Math.max(1,Math.min(Number(asked('limit'))||50,200)), agents=asked('agents')?.split(',');
    const whose=settings.outwardActs.filter(act=>!agents||agents.includes(act.agent));
    const match=whose.filter(act=>(asked('since')===null||act.at>=Number(asked('since')))&&(asked('until')===null||act.at<Number(asked('until'))));
    // By when each was done, as the plugin's: a row written late stands at its own time.
    const newer=(/** @type {any} */ one,/** @type {any} */ other)=>other.at-one.at||other.seq-one.seq, from=settings.outwardActs.find(act=>act.seq===Number(asked('before')));
    const older=match.filter(act=>asked('before')===null||from&&newer(from,act)<0).sort(newer), acts=older.slice(0,limit);
    return send(response,200,{acts,count:match.length,total:whose.length,next:older.length>limit?acts[acts.length-1].seq:null});
   }
   if(url.pathname==='/api/files'&&request.method==='GET') {
    const path=(url.searchParams.get('path')||'').replace(/\/+$/,'');
    if(!path.startsWith('/opt/data/')) return send(response,403,{detail:'Path outside managed files root'});
    if(settings.filesUnreadable.has(path)) return send(response,500,{detail:'Could not read directory'});
    const entries=entriesAt(path);
    if(!entries) return send(response,404,{detail:'Path not found'});
    return send(response,200,{path:settings.resolved.get(path)??path,parent:null,root:'/opt/data',locked_root:'/opt/data',can_change_path:false,entries:entries.map(entry=>{
     const folder=entry.isFolder===true;
     const at=entry.broken?`${path}/${entry.name}`:entry.resolves??`${path}/${entry.name}`;
     return {name:entry.name,path:at,is_directory:folder,size:folder||entry.broken?null:entry.size??0,mtime:folder||entry.broken?null:entry.mtime??1763500000,
      mime_type:folder||entry.broken?null:mimeOf(entry.name),...(entry.broken?{broken_link:true}:{})};
    })});
   }
   // One file by the Engine's path its folder lists it under, or null with the answer already sent.
   const fileAt=(path,engine)=>{
    const cut=engine.lastIndexOf('/');
    const entry=(entriesAt(engine.slice(0,cut))||[]).find(item=>item.name===engine.slice(cut+1));
    if(!entry||entry.broken) { send(response,404,{detail:'File not found'}); return null; }
    if(entry.isFolder===true) { send(response,400,{detail:'Path points to a directory'}); return null; }
    return {entry,file:settings.fileBytes.get(engine)||{body:`the bytes of ${entry.name}`,type:mimeOf(entry.name)}};
   };
   // The sandbox's /work is the Engine's /opt/data/work; a path the sandbox does not hold is null.
   const inSandbox=path=>path.startsWith('/work/')&&!path.split('/').includes('..')?`/opt/data${path}`:null;
   // The Engine's one read that names its ssh workspace (#398): `/api/fs/list?path=` lists a folder the sandbox holds;
   // the 503 above answers while the sandbox is stopped (hermes_cli/web_routers/files.py 1012 through _fs_backend).
   if(url.pathname==='/api/fs/list'&&request.method==='GET') return send(response,200,{entries:[]});
   const attachment=(name,type,body)=>{
    response.writeHead(200,{'Content-Type':type,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(name)}`,'Content-Length':body.length});
    return response.end(request.method==='HEAD'?undefined:body);
   };
   if(url.pathname==='/api/files/download'&&request.method==='GET') {
    const path=url.searchParams.get('path')||'';
    if(!path.startsWith('/opt/data/')) return send(response,403,{detail:'Path outside managed files root'});
    // A board archive the Engine wrote for a person to save (#2162).
    const boardArchive=settings.boardArchives.get(path);
    if(boardArchive) { const name=path.slice(path.lastIndexOf('/')+1); return attachment(name,'application/gzip',Buffer.from(boardArchive)); }
    const found=fileAt(path,path); if(!found) return;
    // A `Range: bytes=0-<n>` is answered with that first part (206) and the whole size in Content-Range, as Starlette's
    // FileResponse does.
    const whole=Buffer.from(found.file.body); const range=/^bytes=0-(\d+)$/.exec(String(request.headers.range||''));
    if(!range) return attachment(found.entry.name,mimeOf(found.entry.name),whole);
    // An empty file has no first byte: the range cannot be satisfied (416), as Starlette answers it.
    if(!whole.length) { response.writeHead(416,{'Content-Range':'bytes */0'}); return response.end(); }
    const part=whole.subarray(0,Number(range[1])+1);
    response.writeHead(206,{'Content-Type':mimeOf(found.entry.name),'Content-Range':`bytes 0-${Math.max(part.length-1,0)}/${whole.length}`,'Content-Length':part.length});
    return response.end(part);
   }
   // A text file's first part (#195): `/api/fs/read-text` answers the bytes up to 512 KB decoded as UTF-8, the whole
   // size, the type, whether more follows and whether it reads as binary (hermes_cli/web_routers/files.py 1032-1079).
   if(url.pathname==='/api/fs/read-text'&&request.method==='GET') {
    const path=url.searchParams.get('path')||'';
    if(settings.fileReading) await settings.fileReading(path);
    const engine=inSandbox(path); if(!engine) return send(response,404,{detail:'File not found'});
    const found=fileAt(path,engine); if(!found) return;
    const data=Buffer.from(found.file.body);
    return send(response,200,{binary:data.includes(0),byteSize:data.length,language:'text',mimeType:found.file.type??mimeOf(found.entry.name),path:settings.resolved.get(path)??path,
     text:data.subarray(0,512*1024).toString('utf8'),truncated:data.length>512*1024});
   }
   if(url.pathname==='/api/fs/download'&&['GET','HEAD'].includes(request.method)) {
    const path=url.searchParams.get('path')||'';
    if(settings.fileReading) await settings.fileReading(path);
    const engine=inSandbox(path); if(!engine) return send(response,404,{detail:'File not found'});
    const found=fileAt(path,engine); if(!found) return;
    return attachment(found.entry.name,found.file.type??mimeOf(found.entry.name),Buffer.from(found.file.body));
   }
   // A session answers only under its own profile; a page holds at most 500 messages, from `offset`. `order=latest`
   // pages back from the newest, `offset` many skipped (#875). A compacted session returns its older words only when
   // asked for them (`include_compacted=true`, the probe's answer), else the read starts at the Engine's summary.
   // One recording as text (#160; hermes_cli/web_routers/audio.py 89-149): the body is a data URL and its MIME type,
   // the answer the transcript and the provider. Only its size and type are kept here, never the recording.
   if(url.pathname==='/api/audio/transcribe'&&request.method==='POST') {
    const profile=url.searchParams.get('profile')||'default';
    const dataUrl=typeof body?.data_url==='string'?body.data_url:'';
    settings.transcriptions.push({profile,mimeType:body?.mime_type,bytes:Math.max(0,dataUrl.length-(dataUrl.indexOf(',')+1))});
    if(settings.transcriptionHold) await settings.transcriptionHold();
    if(settings.transcriptionDelayMs) await new Promise(resolve=>setTimeout(resolve,settings.transcriptionDelayMs));
    if(settings.transcriptionStatus!==200) return send(response,settings.transcriptionStatus,{detail:settings.transcriptionDetail});
    return send(response,200,{ok:true,transcript:settings.transcriptionTranscript,provider:'local'});
   }
   // The Engine's own full-text search over a profile's sessions (#1551; hermes_cli/web_routers/sessions.py
   // search_sessions): each message whose words start with every word of `q` (the route's prefix match), the Engine's
   // >>> <<< marks around the matched word in its snippet, `limit` sessions at most. The first matching message names its
   // session, as the Engine's first hit does. A status in `sessionSearchStatus` answers instead (an Engine busy or
   // stopped); no `q` finds nothing.
   // gtmworks's plugin's search of named sessions (gtmworks-plugin/session_search.py) is the same, in those alone and in what
   // was said, each named as it was asked for.
   /** @param {boolean} forSearch @param {any} body @returns {[number,any]} */
   const searched=(forSearch,body)=>{
   if(forSearch&&(settings.pluginRouteGone||!pluginLoaded(settings,String(body?.profile??'')))) return [404,{detail:'Plugin not found'}];
   // With `chat` it answers the words said in the profile's Bot Chat too, a message each (#5082). `chatSearchGone`: a plugin from
   // before that, which wants a session named and takes no notice of `chat`. `chatSearchFails`: that part alone could not be read.
   const forChat=forSearch&&body?.chat===true;
   if(forSearch&&!(Array.isArray(body?.sessions)&&body.sessions.length)&&(!forChat||settings.chatSearchGone)) return [422,{detail:settings.chatSearchGone?[{type:'too_short',loc:['body','sessions']}]:'sessions'}];
   if(forSearch&&settings.sessionSearchFails.has(String(body?.profile??''))) return [503,{detail:'Search failed'}];
    if(settings.sessionSearchStatus) return [settings.sessionSearchStatus,{detail:'Search failed'}];
    const profile=(forSearch?body.profile:url.searchParams.get('profile'))||'default';
    const q=((forSearch?body.q:url.searchParams.get('q'))||'').trim();
    const limit=forSearch?Infinity:Math.max(1,Math.min(Number(url.searchParams.get('limit')||20),100));
    const words=q?[...new Set(q.toLowerCase().split(/\s+/).filter(Boolean))]:[];
    const wordAt=(text,word)=>{ const folded=text.toLowerCase(); for(let at=folded.indexOf(word);at>=0;at=folded.indexOf(word,at+1)) if(at===0||!/[\p{L}\p{N}]/u.test(folded[at-1])) return at; return -1; };
    const textOf=content=>typeof content==='string'?content:Array.isArray(content)?content.flatMap(part=>part?.type==='text'?[part.text]:[]).join(''):'';
    const snippetOf=text=>{
     const found=words.map(word=>wordAt(text,word)).filter(at=>at>=0).sort((a,b)=>a-b)[0];
     if(found===undefined) return '';
     // FTS5's own snippet keeps the text's line breaks (#5034).
     const start=Math.max(0,found-40); let body=text.slice(start,found+80).trim();
     for(const word of words) { const at=wordAt(body,word); if(at>=0) body=body.slice(0,at)+'>>>'+body.slice(at,at+word.length)+'<<<'+body.slice(at+word.length); }
     return (start>0?'...':'')+body;
    };
    // The index's columns (hermes_state_common.py messages_fts: content, tool_name, tool_calls): an assistant's tool
    // calls are indexed as stored, `json.dumps(tool_calls)` (hermes_state_messages.py), whose separators are ", " and
    // ": " and whose text outside ASCII is \uXXXX escapes, the arguments a JSON string inside it. A message matches when
    // its columns together hold every word (FTS5's implicit AND), and its snippet is cut from the column that holds the
    // most of them, the earlier column on a tie (`snippet(messages_fts, -1, …)` scores each column's best window by the
    // distinct phrases in it and keeps the first best).
    const dumps=value=>Array.isArray(value)?`[${value.map(dumps).join(', ')}]`
     :value&&typeof value==='object'?`{${Object.entries(value).map(([key,each])=>`${dumps(key)}: ${dumps(each)}`).join(', ')}}`
     :JSON.stringify(value).replace(/[\u0080-\uffff]/g,char=>`\\u${char.charCodeAt(0).toString(16).padStart(4,'0')}`);
    const columnsOf=message=>[textOf(message.content),message.tool_name??'',Array.isArray(message.tool_calls)&&message.tool_calls.length?dumps(message.tool_calls):''];
    const matched=message=>{ const columns=columnsOf(message);
     if(!words.every(word=>columns.some(text=>wordAt(text,word)>=0))) return undefined;
     const held=columns.map(text=>words.filter(word=>wordAt(text,word)>=0).length);
     return columns[held.indexOf(Math.max(...held))]; };
    const results=[];
    for(const [id,session] of settings.sessions) {
     if(session.profile!==profile||results.length>=limit||forSearch&&!body.sessions.includes(id)) continue;
     const messages=(Array.isArray(session.messages)?session.messages:[]).filter(message=>!forSearch||['user','assistant'].includes(message.role??'user'));
     const hit=words.length?messages.find(message=>matched(message)!==undefined):null;
     if(!hit) continue;
     const times=messages.map(message=>Number(message.timestamp)).filter(Number.isFinite);
     const first=messages.find(message=>message.role==='user'&&message.display_kind!=='hidden');
     const words0=textOf(first?.content).replace(/\s+/g,' ').trim();
     results.push({session_id:id,lineage_root:id,id,title:settings.sessionTitles.get(`${profile}:${id}`)??null,
      preview:words0.length>63?`${words0.slice(0,63)}...`:words0,snippet:snippetOf(matched(hit)),role:hit.role??'user',hit,
      last_active:Math.max(session.started_at??times[0]??0,...times),session_started:session.started_at??times[0]??0,
      archived:settings.archivedSessions.has(`${profile}:${id}`),profile});
    }
    // A person's row is found by the words after its opening, and a row the Engine wrote, or an Agent's with a call, by none.
    const opening=/^(?:(?:@file:[^\n]+\n)+\n)?(?:Message from [^:\n]{1,320}: ?|\[Cronjob "[^\n]{1,200}?" output —[^\]\n]{0,400}\]\s*)/u;
    const saidIn=message=>{ const text=textOf(message.content); return message.role==='assistant'?(message.tool_calls?.length?'':text):message.role==='user'&&opening.test(text)&&message.display_kind!=='hidden'?text.replace(opening,''):''; };
    const chatId=forChat&&!settings.chatSearchGone?settings.botChats.get(profile)?.id:undefined;
    const asRow=message=>shownRow(message.message_uid==null&&message.id==null?{...message,message_uid:uidOf(message)}:message);
    const said=(chatId?settings.sessions.get(walkTip(settings,chatId))?.messages??[]:[]).filter(message=>words.length&&words.every(word=>wordAt(saidIn(message),word)>=0)).slice(0,20)
     .map(message=>({snippet:snippetOf(saidIn(message)),message:asRow(message)}));
    return [200,forSearch?{hits:results.map(({session_id,snippet,role,hit})=>({session:session_id,snippet,role,...(hit.tool_calls?.length?{}:{message:asRow(hit)})})),...(forChat&&!settings.chatSearchGone?{said:settings.chatSearchFails?null:said}:{})}:{results:results.map(({hit:_hit,...result})=>result)}];
   };
   // The same of many profiles in one request (session_search.py `together`): each answered by itself, with its status.
   if(url.pathname==='/api/plugins/gtmworks/session-searches'&&request.method==='POST') {
    if(settings.pluginRouteGone) return send(response,404,{detail:'Plugin not found'});
    if(!Array.isArray(body?.profiles)||!body.profiles.length||body.profiles.length>100) return send(response,422,{detail:[{type:'too_short',loc:['body','profiles']}]});
    return send(response,200,{profiles:body.profiles.map((/** @type {any} */ one)=>{ const [status,read]=searched(true,{...one,q:body.q}); return {profile:one.profile,status,...(status===200?{read}:{})}; })});
   }
   const forSearch=url.pathname==='/api/plugins/gtmworks/session-search'&&request.method==='POST';
   if(url.pathname==='/api/sessions/search'&&request.method==='GET'||forSearch) {
    if(settings.sessionSearchHold) await settings.sessionSearchHold(String((forSearch?body?.profile:url.searchParams.get('profile'))??''));
    return send(response,...searched(forSearch,body));
   }
   // The list of a profile's sessions (#881; hermes_cli/web_routers/sessions.py get_sessions): newest activity first
   // with `order=recent`, `archived` exclude (the default), only or include, at most 100 a page from `offset`, with the
   // total. Each row is the session's id, its title, a preview of its first message (the first 63 characters, as the
   // Engine's _sql_preview_raw cuts it), its last activity and start in seconds, its message count and archived mark. A
   // profile the Engine does not know is 404.
   // gtmworks's plugin's read of a period's sessions for Usage (gtmworks-plugin/usage_outcomes.py sessions) is this same list,
   // archived ones included, cut to the period and to the columns Usage counts by.
   const forUsage=url.pathname==='/api/plugins/gtmworks/usage-sessions';
   if(forUsage&&(settings.pluginRouteGone||!pluginLoaded(settings,url.searchParams.get('profile')||'default'))) return send(response,404,{detail:'Plugin not found'});
   // And its read of the newest sessions for the sidebar and the worker (dashboard/plugin_api.py session_list): this same list
   // in one answer, or `unchanged` while it reads as it did when `mark` was given.
   const forLists=url.pathname==='/api/plugins/gtmworks/session-list';
   if(forLists&&(settings.pluginRouteGone||!pluginLoaded(settings,url.searchParams.get('profile')||'default'))) return send(response,404,{detail:'Plugin not found'});
   // Which of many profiles' lists read as they did (session_marks, #4510): each is asked of this fake's own list route.
   if(url.pathname==='/api/plugins/gtmworks/session-marks'&&request.method==='GET') {
    if(settings.pluginRouteGone||settings.marksGone) return send(response,404,{detail:'Not Found'});
    const asked=url.searchParams.getAll('seen').map(one=>one.split('~'));
    if(!asked.length||asked.length>100) return send(response,422,{detail:[{msg:'seen'}]});
    /** @type {string[]} */ const unchanged=[];
    for(const [name,mark] of asked) { const told=settings.listMarks.get(name); if(mark&&told?.mark===mark&&told.store===storeOf(settings,name)) unchanged.push(name); }
    return send(response,200,{unchanged});
   }
   // And its read of sessions by their ids (session_list's neighbour `sessions_named`): the same rows, whatever their place.
   const forNamed=url.pathname==='/api/plugins/gtmworks/sessions-named'&&request.method==='POST';
   if(forNamed&&(settings.pluginRouteGone||!pluginLoaded(settings,String(body?.profile??'')))) return send(response,404,{detail:'Plugin not found'});
   if(forNamed&&!(Array.isArray(body?.sessions)&&body.sessions.length&&body.sessions.length<=1000)) return send(response,422,{detail:'sessions'});
   if((url.pathname==='/api/sessions'||forUsage||forLists)&&request.method==='GET'||forNamed) {
    if(settings.sessionListStatus) return send(response,settings.sessionListStatus,{detail:'Session store is busy (disk I/O or lock). Retry; the list was not cleared.'});
    const profile=(forNamed?body.profile:url.searchParams.get('profile'))||'default';
    if(profile!=='default'&&!settings.profiles.has(profile)&&![...settings.sessions.values()].some(session=>session.profile===profile)&&!settings.runs.some(run=>run.profile===profile&&!settings.unknownProfiles.includes(profile))) return send(response,404,{detail:`Profile '${profile}' not found`});
    const limit=Number(url.searchParams.get('limit')??20); const offset=Number(url.searchParams.get('offset')??0); const archived=forUsage||forLists||forNamed?'include':url.searchParams.get('archived')??'exclude';
    if(!Number.isInteger(limit)||limit<0||limit>(forLists?1000:100)) return send(response,422,{detail:'limit'});
    if(!['exclude','only','include'].includes(archived)) return send(response,400,{detail:'archived must be one of: exclude, only, include'});
    // A Run on a session makes it, as the Engine stores a Run's turns in its session: one this fake holds no messages
    // for is listed from its Runs, the first one's input as its first words and their starts as its activity.
    // A sub-agent's session is not listed, as the probe's list of the Engine's did not (#3400).
    const held=new Map([...settings.sessions].filter(([,session])=>session.profile===profile&&session.source!=='subagent'));
    for(const run of settings.runs) if(run.session&&(run.profile||'default')===profile&&!held.has(run.session)) held.set(run.session,{profile,messages:[]});
    for(const [id,session] of held) if(!session.messages.length) {
     const ran=settings.runs.filter(run=>run.session===id);
     held.set(id,{...session,messages:ran.map(run=>({role:'user',content:inputText(run.input),timestamp:Number(run.created)||0}))});
    }
    const rows=[...held].map(([id,session])=>{
     const times=session.messages.map(message=>Number(message.timestamp)).filter(Number.isFinite);
     const started=session.started_at??times[0]??0;
     const first=session.messages.find(message=>message.role==='user'&&message.display_kind!=='hidden');
     const words=typeof first?.content==='string'?first.content.replace(/\s+/g,' ').trim():'';
     return {id,title:settings.sessionTitles.get(`${profile}:${id}`)??(typeof session.title==='string'?session.title:null),preview:words.length>63?`${words.slice(0,63)}...`:words,started_at:started,
      last_active:Math.max(started,...times),message_count:session.messages.length,archived:settings.archivedSessions.has(`${profile}:${id}`),pinned:false,
      // The pinned release's list rows carry every column of the session (hermes_state_portability.py _compact_session_cols),
      // its token counts, source and API calls among them (#1495, #3996).
      input_tokens:session.input_tokens??0,output_tokens:session.output_tokens??0,api_call_count:session.api_call_count??0,
      source:session.source??'tui',...(typeof session.created_source==='string'?{created_source:session.created_source}:{}),
      parent_session_id:session.parent_session_id??null,
      // Its model and whether the Engine could price it (#3369): `unknown` when it held no price for the model.
      model:session.model??null,cost_status:session.cost_status??'estimated',
      // The Engine's own branch mark, lifted out of model_config for a list row (#1694): present only on a branch.
      ...(session.branched_from?{_branched_from:session.branched_from}:{})};
    }).filter(row=>(archived==='include'||(archived==='only')===row.archived)&&!settings.listSkips.has(row.id));
    if(forUsage) {
     const since=Date.now()/1000-Number(url.searchParams.get('days'))*86400;
     return send(response,200,{whole:true,sessions:rows.filter(row=>row.started_at>=since).map(row=>Object.fromEntries(['source','created_source','title','model','input_tokens','output_tokens','cache_read_tokens','cache_write_tokens','cost_status','started_at'].map(name=>[name,/** @type {any} */(row)[name]??null])))});
    }
    if(forNamed) { const named=new Set(body.sessions); return send(response,200,{sessions:rows.filter(row=>named.has(row.id))}); }
    if(forLists||url.searchParams.get('order')==='recent') rows.sort((a,b)=>b.last_active-a.last_active||b.started_at-a.started_at||(a.id<b.id?1:-1));
    else rows.sort((a,b)=>b.started_at-a.started_at||(a.id<b.id?1:-1));
    if(forLists) {
     const mark=createHash('sha256').update(JSON.stringify([...held].map(([id,session])=>[id,session.messages.length]).concat(/** @type {any} */(rows)))).digest('hex').slice(0,32);
     settings.listMarks.set(profile,{mark,store:storeOf(settings,profile)});
     if(url.searchParams.get('mark')===mark) return send(response,200,{unchanged:true,mark});
     return send(response,200,{mark,total:rows.length,chat:rows.find(row=>row.title==='Bot Chat')??null,sessions:rows.slice(0,limit)});
    }
    return send(response,200,{sessions:rows.slice(offset,offset+limit),total:rows.length,limit,offset,storage:{}});
   }
   // Whole sessions imported from another export (#3921; hermes_cli/web_routers/sessions.py import_sessions_endpoint,
   // web_models.py SessionImport): the management listener's POST /api/sessions/import, body
   // {request_id, expected_revision, sessions, profile}. Existing ids are skipped, a session's title and messages are
   // restored, and an imported session titled Bot Chat is the profile's canonical Bot Chat (the Engine finds it by title).
   // Without request_id and expected_revision it answers 409, as _mutate_session_request does.
   if(url.pathname==='/api/sessions/import'&&request.method==='POST') {
    const sent=body??{};
    if(typeof sent.request_id!=='string'||!sent.request_id||!Number.isInteger(sent.expected_revision)||sent.expected_revision<0) return send(response,409,{detail:'mutation_identity_required'});
    const owner=typeof sent.profile==='string'&&sent.profile?sent.profile:'default';
    if(owner!=='default'&&!settings.profiles.has(owner)&&![...settings.sessions.values()].some(session=>session.profile===owner)) return send(response,404,{detail:`Profile '${owner}' not found`});
    if(!Array.isArray(sent.sessions)) return send(response,400,{detail:'Invalid session import payload'});
    const imported=[],skipped=[];
    for(const raw of sent.sessions) {
     if(!raw||typeof raw!=='object'||typeof raw.id!=='string'||!raw.id||!Array.isArray(raw.messages??[])) return send(response,400,{detail:{errors:[{error:'session id and messages are required'}]}});
     if(settings.sessions.has(raw.id)) { skipped.push(raw.id); continue; }
     const now=Math.floor(Date.now()/1000);
     const messages=(raw.messages??[]).map((message,index)=>{
      if(!message||typeof message!=='object'||typeof message.role!=='string'||!message.role) throw new Error('message role is required');
      return {...message,...(typeof message.timestamp==='number'?{}:{timestamp:now+index/1000})};
     });
     settings.sessions.set(raw.id,{profile:owner,messages,started_at:typeof raw.started_at==='number'?raw.started_at:now,
      source:typeof raw.source==='string'&&raw.source?raw.source:'import',...(typeof raw.model==='string'?{model:raw.model}:{})});
     if(typeof raw.title==='string'&&raw.title) settings.sessionTitles.set(`${owner}:${raw.id}`,raw.title);
     if(raw.title==='Bot Chat'&&!settings.botChats.has(owner)) settings.botChats.set(owner,{id:raw.id,title:'Bot Chat'});
     imported.push(raw.id);
    }
    return send(response,200,{ok:true,session_id:typeof sent.sessions[0]?.id==='string'?sent.sessions[0].id:'',revision:1,execution_generation:null,operation:'import',imported:imported.length,skipped:skipped.length,imported_ids:imported,skipped_ids:skipped,detached:0,errors:[]});
   }
   // A session as the Engine exports it (#1261; hermes_cli/web_routers/sessions.py export_session_endpoint): its fields
   // and every message, as one JSON document; a session the profile does not keep is 404.
   const sessionExport=url.pathname.match(/^\/api\/sessions\/([^/]+)\/export$/);
   if(sessionExport&&request.method==='GET') {
    if(settings.sessionExportStatus) return send(response,settings.sessionExportStatus,{detail:'Service unavailable'});
    const id=decodeURIComponent(sessionExport[1]); const found=settings.sessions.get(id); const owner=url.searchParams.get('profile')||'default';
    if(!found||found.profile!==owner) return send(response,404,{detail:'Session not found'});
    return send(response,200,{id,title:settings.sessionTitles.get(`${owner}:${id}`)??null,profile_name:owner,model:found.model??null,started_at:found.started_at??null,messages:found.messages});
   }
   // The pinned release's resolve_resume_session_id (hermes_state_messages.py, #3400): from a session, the newest child that
   // is no branch, no sub-agent's marked _delegate_from and no tool's, down to 32 deep, and the deepest that holds messages;
   // the session itself when none does. A sub-agent's child that lost its mark is walked into.
   // gtmworks's plugin reads with the same walk and one more condition (#3534, gtmworks-plugin/session_reads.py): a child
   // whose own row says a sub-agent made it is never taken, marked or not. `settings.pluginReadStrays` has the plugin's read
   // walk as the Engine's does, for the guard behind it.
   const resumeTip=(/** @type {string} */ from,/** @type {{subagents?:boolean}} */ options={})=>walkTip(settings,from,options);
   // gtmworks's plugin gives each sub-agent's row on the walk from a session that lost its _delegate_from mark its mark back
   // (#3558, gtmworks-plugin/session_reads.py restore_marks), and answers where the Engine's resume now lands; each ask is
   // kept (`sessionMarkAsks`). `pluginMarksGone`: a dashboard whose plugin serves no such route.
   if(url.pathname==='/api/plugins/gtmworks/session-marks'&&request.method==='POST') {
    const asked=typeof body?.session==='string'?body.session:''; const owner=typeof body?.profile==='string'?body.profile:'';
    (settings.sessionMarkAsks??=[]).push(asked);
    if(settings.pluginMarksGone) return send(response,404,{detail:'Not Found'});
    const named=settings.sessions.get(asked);
    if(!named||named.profile!==owner) return send(response,404,{detail:'Session not found'});
    const walked=[asked]; let current=asked;
    for(let depth=0;depth<32;depth++) {
     const child=[...settings.sessions].filter(([,row])=>row.parent_session_id===current&&!row.branched_from&&!row.delegate_from&&row.source!=='tool'&&row.source!=='subagent')
      .sort((a,b)=>(b[1].started_at??0)-(a[1].started_at??0))[0]?.[0];
     if(!child||walked.includes(child)) break;
     walked.push(child); current=child;
    }
    const marked=[];
    for(const [id,row] of settings.sessions) if(row.source==='subagent'&&!row.delegate_from&&walked.includes(row.parent_session_id)) { row.delegate_from=row.parent_session_id; marked.push(id); }
    return send(response,200,{ok:true,session_id:walkTip(settings,asked,{subagents:false}),marked});
   }
   // gtmworks's plugin says what each named session ended with (#4434, gtmworks-plugin/session_reads.py last_words): whether
   // the Agent's newest message, where the next Turn would be written, asks something nobody answered, and its opening
   // words. Each ask is kept (`sessionWordAsks`). `pluginWordsFail`: the store cannot be read.
   if(url.pathname==='/api/plugins/gtmworks/session-words'&&request.method==='POST') {
    const owner=typeof body?.profile==='string'?body.profile:''; const asked=Array.isArray(body?.sessions)?body.sessions:[];
    settings.sessionWordAsks.push({profile:owner,sessions:asked});
    if(settings.pluginRouteGone||!pluginLoaded(settings,owner)) return send(response,404,{detail:'Plugin not found'});
    if(settings.pluginWordsFail) return send(response,503,{detail:'Session store is busy (disk I/O or lock).'});
    const told={};
    for(const id of asked) {
     const named=settings.sessions.get(id); if(!named||named.profile!==owner) continue;
     const rows=settings.sessions.get(walkTip(settings,id,{subagents:false}))?.messages??[];
     const words=(/** @type {any} */ message)=>Array.isArray(message.content)?message.content.map((/** @type {any} */ part)=>part?.text??'').join(''):String(message.content??'');
     const at=rows.findLastIndex((/** @type {any} */ row)=>row?.role==='assistant'&&words(row)&&row.display_kind!=='hidden'&&!isSilence(words(row)));
     const live=at<0?undefined:shownRow(rows[at]).display_content;
     const last=at<0||rows[at].display_kind==='failed_turn'||live?.startsWith(restated)?'':spokenReply(words({content:live??rows[at].content}));
     const answered=rows.slice(at+1).some((/** @type {any} */ row)=>row?.role==='user'&&['','steer','skill_invocation'].includes(row.display_kind??'')&&row.display_metadata?.compaction_inflight_task_restatement!==true
      &&(!words(row).startsWith('[CONTEXT COMPACTION')||(said=>!!said&&!said.startsWith(restated))(words(row).split(summaryEnd)[1]?.trim())));
     // A failed Turn's boundary as the session's newest word, with no stop's mark, left the person's message with no answer (#5385).
     const unanswered=at>=0&&rows[at].display_kind==='failed_turn'&&rows[at].display_metadata?.interrupted!==true&&!answered&&!rows.slice(at+1).some((/** @type {any} */ row)=>row?.role==='assistant'&&words(row)&&row.display_kind!=='hidden');
     const spoken=last.replace(/^[ \t]*MEDIA:.*$/gm,'').trim(); const asks=/[?؟][\s"'”’»)*_]*$/.test(spoken)&&!answered;
     told[id]={asks,words:last.trim().slice(0,400),unanswered,question:!asks||rows[at].tool_calls?.length||rows[at].display_metadata?.interrupted===true?null:{words:spoken.split('\n').at(-1)?.split(/(?<=[.!?؟…])\s+(?![a-z])/).at(-1),
      message:Number.parseInt(createHash('sha1').update(String(rows[at].message_uid??rows[at].id)).digest('hex').slice(0,10),16),at:rows[at].timestamp}};
    }
    return send(response,200,{sessions:told});
   }
   // gtmworks's plugin says which of these sessions name a file of the Agent's (#4814, gtmworks-plugin/session_reads.py with_files;
   // which words name one is proven on its own Python, tests/library-reads.test.mjs).
   if(url.pathname==='/api/plugins/gtmworks/sessions-with-files'&&request.method==='POST') {
    const owner=typeof body?.profile==='string'?body.profile:''; const asked=Array.isArray(body?.sessions)?body.sessions:[];
    if(settings.pluginRouteGone||!pluginLoaded(settings,owner)) return send(response,404,{detail:'Plugin not found'});
    if(!asked.length||asked.length>200) return send(response,422,{detail:'at most 200 sessions are named'});
    return send(response,200,{sessions:asked.filter((/** @type {string} */ id)=>settings.sessions.get(id)?.profile===owner
     &&(settings.sessions.get(resumeTip(id,{subagents:false}))?.messages??[]).some((/** @type {any} */ row)=>row?.role==='assistant'&&namesFile(row.content)))});
   }
   // gtmworks's plugin says what each of these rows' messages is now (#4477, gtmworks-plugin/session_reads.py rows_now): its uid,
   // and the row that holds it once the Engine wrote the session's rows again (`dropped`), null once a cut took it. Each ask is
   // kept (`sessionRowAsks`). `pluginRowsGone`: a dashboard whose plugin serves no such route.
   if(url.pathname==='/api/plugins/gtmworks/session-rows'&&request.method==='GET') {
    const owner=url.searchParams.get('profile')||'default'; const asked=url.searchParams.get('session')??''; const rows=url.searchParams.getAll('row').map(Number);
    (settings.sessionRowAsks??=[]).push(rows);
    if(settings.pluginRouteGone||settings.pluginRowsGone||!pluginLoaded(settings,owner)) return send(response,404,{detail:'Not Found'});
    const named=settings.sessions.get(asked);
    if(!named||named.profile!==owner) return send(response,404,{detail:'Session not found'});
    const found=settings.sessions.get(walkTip(settings,asked,{subagents:false}))??named;
    return send(response,200,{rows:Object.fromEntries(rows.flatMap(row=>{
     const uid=[...found.messages,...found.dropped??[]].find(message=>message.id===row)?.message_uid;
     return uid?[[row,{uid,row:found.messages.findLast(message=>message.message_uid===uid)?.id??null}]]:[];
    }))});
   }
   const sessionMessages=url.pathname.match(/^\/api\/sessions\/([^/]+)\/messages$/);
   // The rows a session's files are listed from (#4482, gtmworks-plugin/session_reads.py files): every row of it here, the
   // newest `pluginFilesMost` an answer, older ones asked for with `skip`. Which rows the plugin tells is proven on its own
   // Python (tests/conversation-files-list.test.mjs). `pluginFilesGone`: a plugin from before it.
   if(url.pathname==='/api/plugins/gtmworks/session-files'&&request.method==='GET') {
    if(settings.pluginRouteGone||settings.pluginFilesGone) return send(response,404,{detail:'Not Found'});
    const asked=url.searchParams.get('session')??''; const named=settings.sessions.get(asked);
    if(!named||settings.chat?.unstored?.has(asked)||named.profile!==(url.searchParams.get('profile')||'default')) return send(response,404,{detail:'Session not found'});
    const id=resumeTip(asked,{subagents:false}); const found=settings.sessions.get(id)??named;
    const end=Math.max(0,found.messages.length-Number(url.searchParams.get('skip')??0)); let from=Math.max(0,end-(settings.pluginFilesMost??Infinity));
    // An answer is as long as the plugin's at most (session_reads.py FILE_ANSWER), and one row at least (#5444).
    for(let at=end-1,length=0;at>=from;at--) if((length+=Buffer.byteLength(JSON.stringify(found.messages[at])))>2*1024*1024&&at<end-1) { from=at+1; break; }
    if(settings.messagesFail(found.messages.length-end,end-from)) return send(response,500,{detail:'Internal Server Error'});
    return send(response,200,{session_id:id,profile:found.profile,messages:found.messages.slice(from,end).map(message=>({...message,
     ...(message.message_uid==null&&message.id==null?{message_uid:uidOf(message)}:{}),
     ...(Array.isArray(message.content)?{content:message.content.map((/** @type {any} */ part)=>part?.type==='text'?part.text:'\n[image]').join('')}:{})})).map(shownRow),more:from>0});
   }
   // One message by its number or its row, of the same rows (#4414, gtmworks-plugin/session_reads.py find). `pluginFindGone`: a
   // plugin from before it.
   const pluginFind=url.pathname==='/api/plugins/gtmworks/session-message';
   if(pluginFind&&settings.pluginFindGone) return send(response,404,{detail:'Not Found'});
   const pluginMessages=pluginFind||url.pathname==='/api/plugins/gtmworks/session-messages';
   // A profile's Bot Chat with its name and newest page (#4510, gtmworks-plugin/teamchat.py): the page is the messages route's
   // own answer. `botChatGone`: a plugin from before it.
   if(url.pathname==='/api/plugins/gtmworks/bot-chat'&&request.method==='GET') {
    const profile=url.searchParams.get('profile')??''; settings.botChatReads.push(profile);
    if(settings.botChatGone) return send(response,404,{detail:'Not Found'});
    if(profile!=='default'&&!settings.profiles.has(profile)) return send(response,404,{detail:`Profile '${profile}' does not exist.`});
    const session=settings.botChats.get(profile)?.id??null; const limit=Number(url.searchParams.get('limit')??0);
    // Closed with this read on its way, as a spec's end closes it, the fake has nobody left to answer: the read is let go (#4567).
    const read=async()=>{
     const answer=await fetch(`http://${request.headers.host}/api/plugins/gtmworks/session-messages?${new URLSearchParams({profile,session:session??'',limit:String(limit),offset:'0',include_compacted:'true'})}`,{headers:{authorization:request.headers.authorization??''}});
     return {ok:answer.ok,status:answer.status,body:await answer.json()};
    };
    const page=session&&limit?await read().catch(error=>{ if(request.socket.destroyed) return null; throw error; }):null;
    if(request.socket.destroyed) return;
    if(page&&!page.ok) return send(response,page.status,page.body);
    return send(response,200,{name:settings.botMarks.get(profile)?.['hermes-bots']?.title??null,session,page:page?page.body:null});
   }
   // The whole call a private Conversation's Permission request asks about, while it is open (#5144).
   if(url.pathname==='/api/plugins/gtmworks/asked-call'&&request.method==='GET') return void setTimeout(()=>send(response,200,{call:settings.askedCalls.get(url.searchParams.get('request')??'')??null}),settings.askedCallDelay);
   // The profile's Bot Chat messages whose Turn waits for a person (#5081, gtmworks-plugin/waiting.py). `waitingGone`: a plugin
   // from before it.
   if(url.pathname==='/api/plugins/gtmworks/waiting'&&request.method==='GET') {
    const profile=url.searchParams.get('profile')??'';
    if(settings.waitingGone) return send(response,404,{detail:'Not Found'});
    if(!settings.profiles.has(profile)) return send(response,404,{detail:`Profile '${profile}' does not exist.`});
    return send(response,200,{waiting:settings.runs.filter(run=>run.botChat&&run.profile===profile&&!run.stopped&&!run.cancelled&&!run.liveDone).flatMap(run=>[...run.asked.filter(each=>each.live&&!each.settled).map(each=>each.prompt_id),
     ...run.approvals.filter(each=>each.live&&!each.settled).map(each=>each.request_id)].map(prompt=>({prompt,delivery:run.deliveryId})))});
   }
   if((sessionMessages||pluginMessages)&&request.method==='GET') {
    if(pluginMessages) settings.pluginMessageReads=(settings.pluginMessageReads??0)+1;
    // A dashboard whose profile has no gtmworks plugin loaded (or an earlier one) serves no such route (#3534 review).
    if(pluginMessages&&settings.pluginRouteGone) return send(response,404,{detail:'Not Found'});
    const asked=pluginMessages?url.searchParams.get('session')??'':decodeURIComponent(sessionMessages[1]); const named=settings.sessions.get(asked);
    // A session the Engine made and has not stored yet is not found (#1921, tests/fake-hermes-socket/sessions.mjs storeLater).
    if(!named||settings.chat?.unstored?.has(asked)||named.profile!==(url.searchParams.get('profile')||'default')) return send(response,404,{detail:'Session not found'});
    // The read lands where a resume would (#3400): the session's deepest child holding messages; the plugin's never in a
    // sub-agent's (#3534).
    const id=resumeTip(asked,{subagents:!pluginMessages||!!settings.pluginReadStrays}); const found=settings.sessions.get(id)??named;
    const limit=pluginFind?Infinity:Math.min(Number(url.searchParams.get('limit')??500),500); const offset=Number(url.searchParams.get('offset')??0);
    if(settings.messagesFail(offset,limit)) return send(response,500,{detail:'Internal Server Error'});
    let messages=found.messages;
    if(!pluginFind&&url.searchParams.get('include_compacted')!=='true') {
     const summary=messages.findIndex(message=>message.role==='user'&&String(message.content).startsWith('[CONTEXT COMPACTION'));
     messages=summary>=0?messages.slice(summary):messages.filter(message=>!message.compacted);
    }
    const latest=pluginMessages||url.searchParams.get('order')==='latest';
    const end=latest?Math.max(0,messages.length-offset):0;
    let page=latest?messages.slice(Math.max(0,end-limit),end):messages.slice(offset,offset+limit);
    // Every stored row has its own id, as the Engine's rows do (`message_uid`, docs/engine-probes/conversation-read.md): a
    // row a test stored without one is given one the first time it is read, the same on every read after (#3301).
    page=page.map(message=>message&&typeof message==='object'&&message.message_uid==null&&message.id==null?{...message,message_uid:uidOf(message)}:message);
    // `inline_images=false` writes a message's parts as one text, each image an `[image]` line (#880,
    // tui_gateway/session_history.py _coerce_message_text with image_urls=False); the default inlines them.
    if(url.searchParams.get('inline_images')==='false') page=page.map(message=>Array.isArray(message.content)?{...message,content:message.content.map(part=>part?.type==='text'?part.text:['image_url','input_image','image'].includes(part?.type)?'\n[image]':`\n[${part?.type}]`).join('')}:message);
    page=page.map(shownRow);
    // Each bridge call's labels, by its id (#1329; hermes_cli/web_routers/sessions.py _with_tool_call_labels): only
    // tool_call, tool_search and tool_describe are labelled in a read.
    // A row a test stored with its labels keeps them.
    page=page.map(message=>{
     if(message.tool_call_labels) return message;
     const labels=Object.fromEntries((Array.isArray(message.tool_calls)?message.tool_calls:[]).flatMap(call=>{
      const name=call?.function?.name; if(!['tool_call','tool_search','tool_describe'].includes(name)||!call.id) return [];
      let args={}; try { args=JSON.parse(call.function.arguments||'{}'); } catch { args={}; }
      const given=labelsOf(settings.chat?.tools??new Map(),name,args&&typeof args==='object'?args:{});
      return given.length?[[call.id,given]]:[];
     }));
     return Object.keys(labels).length?{...message,tool_call_labels:labels}:message;
    });
    if(pluginFind) {
     const asked=(/** @type {string} */ name)=>url.searchParams.has(name)?Number(url.searchParams.get(name)):null;
     const row=asked('row'); const number=asked('message'); const below=asked('below')??0;
     if((row===null)===(number===null)||below>49) return send(response,422,{detail:'a profile, a stored session and one message are named'});
     const named=(/** @type {any} */ message)=>row!==null?message.id===row:[number-Number.parseInt(createHash('sha1').update(String(message.message_uid??message.id)).digest('hex').slice(0,10),16)].every(under=>under>=0&&under<=below);
     return send(response,200,{session_id:id,profile:found.profile,found:page.map((message,at)=>({offset:page.length-1-at,message})).filter(each=>named(each.message)).reverse()});
    }
    const answer=()=>send(response,200,{session_id:id,profile:found.profile,messages:page,pagination:{limit,offset,order:latest?'latest':'oldest',returned:page.length}});
    if(!pluginMessages||url.searchParams.get('include_compacted')==='true'||!settings.chat) return answer();
    // The holder's read of the rows a session holds now (tests/fake-hermes-socket/sessions.mjs beforeRows).
    const state=settings.chat; const holding=state.beforeRows; state.beforeRows=null;
    if(!holding) { state.rowsAnswered++; return answer(); }
    const socket=[...state.live.values()].find((/** @type {any} */ chat)=>chat.stored===id)?.socket;
    void Promise.resolve(holding(socket,()=>send(response,500,{detail:'Internal Server Error'}))).then(done=>{ if(done==='answered') return; state.rowsAnswered++; answer(); });
    return;
   }
   // The Engine's own logs, system stats, hooks, diagnostic actions and delegation routing (#3707 closing slice), as the
   // pinned Engine's routes answer them: /api/logs filters lines by level; doctor, security audit and prompt size spawn
   // an action tailed at /api/actions/<name>/status; delegation routing lists the backends the Engine registered.
   if(url.pathname==='/api/logs'&&request.method==='GET') {
    const named=url.searchParams.get('profile')||'default';
    if(named!=='default'&&!settings.profiles.has(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    const file=url.searchParams.get('file')||'agent';
    if(!settings.logFiles.has(file)) return send(response,400,{detail:`Unknown log file: ${file}`});
    const level=(url.searchParams.get('level')||'').toUpperCase();
    const lines=settings.logFiles.get(file).filter(line=>!level||level==='ALL'||(level==='ERROR'?/\bERROR\b/.test(line):/\b(ERROR|WARNING|WARN)\b/.test(line)));
    return send(response,200,{file,lines:lines.slice(-Math.min(Number(url.searchParams.get('lines')||100),500))});
   }
   if(url.pathname==='/api/system/stats'&&request.method==='GET') return send(response,200,structuredClone(settings.systemStats));
   if(url.pathname==='/api/ops/hooks'&&request.method==='GET') {
    const named=url.searchParams.get('profile')||'default';
    if(named!=='default'&&!settings.profiles.has(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    return send(response,200,{hooks:settings.hooks.map(hook=>({event:hook.event,command:hook.command,matcher:hook.matcher??null,timeout:hook.timeout??null,allowed:hook.allowed===true,approved_at:hook.approved_at??null,executable:hook.executable===true})),valid_events:['pre_tool_call','post_tool_call','pre_llm_call','post_llm_call']});
   }
   const opsAction=url.pathname.match(/^\/api\/ops\/(doctor|security-audit|prompt-size)$/);
   if(opsAction&&request.method==='POST') {
    const name=opsAction[1];
    const action={pid:++hubPid,exit_code:0,lines:settings.opsActions.get(name)??[`${name}: ok`]};
    settings.hubActions.set(name,action);
    return send(response,200,{ok:true,pid:action.pid,name});
   }
   if(url.pathname==='/api/delegation/routing'&&request.method==='GET') {
    const named=url.searchParams.get('profile')||'default';
    if(named!=='default'&&!settings.profiles.has(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    return send(response,200,structuredClone(settings.delegationRouting));
   }
   // A profile's usage over the last `days` (#347): the sums of its sessions started since then, null with none, as
   // the pinned release's SQL sums are. #3369: the estimated and actual cost the pinned release answers, in total, per
   // local day and per model (by_model carries the estimate only); a session may name its own `estimated_cost` and
   // `actual_cost`, else the estimate is the pinned release's sample price and no actual cost is reported. A session
   // whose `cost_status` is `unknown` counts as $0, as the release's COALESCE(SUM(...), 0) does. The release also merges
   // auxiliary usage into by_model, which this fake does not keep.
   if(url.pathname==='/api/analytics/usage'&&request.method==='GET') {
    const since=Date.now()/1000-Number(url.searchParams.get('days')??30)*86400; const profile=url.searchParams.get('profile')||'default';
    const counted=[...settings.sessions.values()].filter(found=>found.profile===profile&&(found.started_at??Date.now()/1000)>since);
    const sum=(/** @type {'input_tokens'|'output_tokens'} */ key)=>counted.length?counted.reduce((total,found)=>total+Number(found[key]??0),0):null;
    const callsOf=(/** @type {any} */ found)=>Number.isSafeInteger(found.api_call_count)&&found.api_call_count>=0?found.api_call_count:0;
    const costOf=(/** @type {any} */ found)=>found.cost_status==='unknown'?0:typeof found.estimated_cost==='number'?found.estimated_cost:Math.round((Number(found.input_tokens??0)+Number(found.output_tokens??0))/1000*0.62*100)/100;
    const actualOf=(/** @type {any} */ found)=>Number(found.actual_cost??0);
    const byModel=[...counted.reduce((grouped,found)=>{
     if(typeof found.model!=='string'||!found.model) return grouped;
     const row=grouped.get(found.model)||{model:found.model,input_tokens:0,output_tokens:0,estimated_cost:0,sessions:0,api_calls:0};
     row.input_tokens+=Number(found.input_tokens??0); row.output_tokens+=Number(found.output_tokens??0); row.estimated_cost+=costOf(found); row.sessions+=1; row.api_calls+=callsOf(found);
     return grouped.set(found.model,row);
    },new Map()).values()].map(row=>({...row,estimated_cost:Math.round(row.estimated_cost*100)/100}))
     .sort((a,b)=>(b.input_tokens+b.output_tokens)-(a.input_tokens+a.output_tokens));
    const daily=[...counted.reduce((grouped,found)=>{
     const day=new Date((found.started_at??Date.now()/1000)*1000).toISOString().slice(0,10);
     const row=grouped.get(day)||{day,input_tokens:0,output_tokens:0,estimated_cost:0,actual_cost:0,sessions:0,api_calls:0};
     row.input_tokens+=Number(found.input_tokens??0); row.output_tokens+=Number(found.output_tokens??0); row.estimated_cost+=costOf(found); row.actual_cost+=actualOf(found); row.sessions+=1; row.api_calls+=callsOf(found);
     return grouped.set(day,row);
    },new Map()).values()].map(row=>({...row,estimated_cost:Math.round(row.estimated_cost*100)/100,actual_cost:Math.round(row.actual_cost*100)/100})).sort((a,b)=>a.day.localeCompare(b.day));
    const estimated=Math.round(counted.reduce((total,found)=>total+costOf(found),0)*100)/100;
    const actual=Math.round(counted.reduce((total,found)=>total+actualOf(found),0)*100)/100;
    const totalCalls=counted.reduce((total,found)=>total+callsOf(found),0);
    // The top Skills and tools (agent/insights.py _compute_tool_breakdown, _compute_skill_breakdown): tool calls from each
    // assistant message's tool_calls, Skills from skill_view and skill_manage calls naming their Skill.
    const tools=new Map(); const skills=new Map();
    for(const found of counted) for(const message of found.messages??[]) {
     if(message?.role!=='assistant'||!Array.isArray(message.tool_calls)) continue;
     for(const call of message.tool_calls) {
      const name=call?.function?.name; if(typeof name!=='string'||!name) continue;
      tools.set(name,(tools.get(name)??0)+1);
      if(name==='skill_view'||name==='skill_manage') {
       let args={}; try { args=JSON.parse(call.function.arguments||'{}'); } catch { args={}; }
       const skill=typeof args?.name==='string'?args.name.trim():''; if(!skill) continue;
       const row=skills.get(skill)??{skill,view_count:0,manage_count:0,last_used_at:null}; row[name==='skill_view'?'view_count':'manage_count']+=1;
       if(typeof message.timestamp==='number'&&Number.isFinite(message.timestamp)&&(row.last_used_at===null||message.timestamp>row.last_used_at)) row.last_used_at=message.timestamp;
       skills.set(skill,row);
      }
     }
    }
    const toolTotal=[...tools.values()].reduce((sum,count)=>sum+count,0);
    const toolRows=[...tools].map(([tool,count])=>({tool,count,percentage:toolTotal?count/toolTotal*100:0})).sort((a,b)=>b.count-a.count||a.tool.localeCompare(b.tool));
    const skillRows=[...skills.values()].map(row=>{ const total_count=row.view_count+row.manage_count; return {...row,total_count,percentage:0}; })
     .sort((a,b)=>b.total_count-a.total_count||a.skill.localeCompare(b.skill));
    const skillActions=skillRows.reduce((sum,row)=>sum+row.total_count,0);
    for(const row of skillRows) row.percentage=skillActions?row.total_count/skillActions*100:0;
    return send(response,200,{daily,by_model:byModel,by_task:[],totals:{total_input:sum('input_tokens'),total_output:sum('output_tokens'),total_estimated_cost:estimated,total_actual_cost:actual,total_sessions:counted.length,total_api_calls:counted.length?totalCalls:null},period_days:Number(url.searchParams.get('days')??30),
     skills:{summary:{total_skill_loads:skillRows.reduce((sum,row)=>sum+row.view_count,0),total_skill_edits:skillRows.reduce((sum,row)=>sum+row.manage_count,0),total_skill_actions:skillActions,distinct_skills_used:skillRows.length},top_skills:skillRows},tools:toolRows});
   }
   const sessionDetail=url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
   if(sessionDetail&&request.method==='GET') {
    const id=decodeURIComponent(sessionDetail[1]); const asked=url.searchParams.get('profile')||'default';
    // A Run on a session makes it (#881), as on the list.
    const ran=settings.runs.find(run=>run.session===id&&(run.profile||'default')===asked);
    const found=settings.sessions.get(id)??(ran&&{profile:asked,messages:[]});
    if(!found||found.profile!==asked) return send(response,404,{detail:'Session not found'});
    // A session the Engine's socket made reads `source: tui` with its model (#1462, line 7.1).
    return send(response,200,{id,profile:found.profile,started_at:found.started_at??Date.now()/1000,message_count:found.messages.length,input_tokens:found.input_tokens??0,output_tokens:found.output_tokens??0,...(found.cache_read_tokens!==undefined?{cache_read_tokens:found.cache_read_tokens}:{}),...(found.cache_write_tokens!==undefined?{cache_write_tokens:found.cache_write_tokens}:{}),parent_session_id:found.parent_session_id??null,...(found.branched_from?{_branched_from:found.branched_from}:{}),...(found.source?{source:found.source}:{}),...(found.model!==undefined?{model:found.model}:{}),
     // What a pick on the session left there, as JSON (agent_factory.py _persist_live_session_runtime, #5604).
     ...(found.provider||found.effort?{model_config:JSON.stringify({model:found.model,...(found.provider?{provider:found.provider}:{}),...(found.effort?{reasoning_config:found.effort==='none'?{enabled:false}:{enabled:true,effort:found.effort}}:{})})}:{})});
   }
   // A profile list that answers with this status instead (an Engine busy or going away).
   // The Abouts and the projects of the profiles named, each in one answer (#4510, gtmworks-plugin/roster.py); a profile the
   // Engine does not have is left out. `rosterGone`: a plugin from before it.
   const roster=/^\/api\/plugins\/gtmworks\/(abouts|projects)$/.exec(url.pathname)?.[1];
   if(roster&&request.method==='GET') {
    const asked=url.searchParams.getAll('profile'); settings.rosterReads.push({what:roster,profiles:asked});
    if(settings.rosterGone) return send(response,404,{detail:'Not Found'});
    if(!asked.length||asked.length>100) return send(response,422,{detail:[{msg:'profile'}]});
    const held=asked.filter(name=>name==='default'||settings.profiles.has(name));
    return send(response,200,{[roster]:Object.fromEntries(held.map(name=>{ const store=settings.chat.projects.get(name);
     return [name,roster==='abouts'?settings.profiles.get(name)?.description??'':{projects:(store?.list??[]).map((/** @type {any} */ one)=>({...one})),active_id:store?.active??null}]; }))});
   }
   if(url.pathname==='/api/profiles'&&request.method==='GET'&&settings.profilesListStatus) return send(response,settings.profilesListStatus,{detail:'Service unavailable'});
   if(url.pathname==='/api/profiles'&&request.method==='GET') return send(response,200,{profiles:[{name:'default',path:'/opt/data',is_default:true,model:'default-model',provider:'auto',display_name:null,description:'',description_auto:true,bot_title:null},...[...settings.profiles].map(([name,profile])=>({name,path:`/opt/data/profiles/${name}`,is_default:false,model:profile.model,provider:profile.provider,display_name:profile.display_name??null,description:profile.description??'',description_auto:profile.description_auto!==false,bot_title:profile.bot_title??null}))]});
   if(url.pathname==='/api/profiles'&&request.method==='POST') {
    if(body?.name==='default'||settings.profiles.has(body?.name)) return send(response,400,{detail:`A profile named '${body.name}' already exists. Choose another name.`});
    settings.profiles.set(body.name,{soul:body.soul||'',provider:settings.seedModel?.provider||'auto',model:settings.seedModel?.model||'',key:null,config:{},credentials:{},display_name:null,description:typeof body.description==='string'?body.description:'',description_auto:true,bot_title:null});
    const seeded=body.no_skills||!settings.skillSeedFails;
    settings.builtInSkills.set(body.name,new Set(!seeded?[]:body.no_skills?['hermes-agent']:['hermes-agent','sdlc-review']));
    return send(response,200,{ok:true,name:body.name,path:`/opt/data/profiles/${body.name}`,model_set:false,model_error:'No provider given',soul_set:Boolean(body.soul),warnings:seeded?[]:[settings.skillSeedFails]});
   }
   // A profile exported to a path on the Engine's disk (#3998; hermes_cli/web_routers/profiles.py export_profile_endpoint).
   const profileExport=url.pathname.match(/^\/api\/profiles\/([^/]+)\/export$/);
   if(profileExport&&request.method==='POST') {
   const name=decodeURIComponent(profileExport[1]);
   const held=settings.profiles.get(name);
   if(!held) return send(response,404,{detail:`Profile '${name}' does not exist.`});
   const output=typeof body?.output==='string'&&body.output?body.output:`/opt/data/profile-exports/${name}-${Date.now()}.tar.gz`;
   if(!output.startsWith('/opt/data/')||output.split('/').includes('..')) return send(response,400,{detail:'output path is not safe'});
   const files=new Map();
   if((held.soul??'')!=='') files.set('SOUL.md',held.soul??'');
   if(held.config&&Object.keys(held.config).length) files.set('config.yaml',dump(held.config,{noRefs:true}));
   const meta={};
   if(held.display_name) meta.display_name=held.display_name;
   if(held.description) meta.description=held.description;
   if(held.description_auto!==undefined) meta.description_auto=held.description_auto;
   if(held.bot_title) meta.ui_meta={'hermes-bots':{title:held.bot_title}};
   if(Object.keys(meta).length) files.set('profile.yaml',dump(meta,{noRefs:true}));
   for(const [path,data] of settings.profileFiles.get(name)??[]) files.set(path,data);
   const archive=buildTarGz(name,files);
   settings.boardArchives.set(output,archive);
   const cut=output.lastIndexOf('/');
   for(let at=output.slice(0,cut);at.length>'/opt/data'.length;at=at.slice(0,at.lastIndexOf('/'))) {
    const parent=at.slice(0,at.lastIndexOf('/')), folder=at.slice(at.lastIndexOf('/')+1);
    const entries=settings.files.get(parent)??[];
    if(!entries.some(entry=>entry.name===folder)) settings.files.set(parent,[...entries,{name:folder,isFolder:true}]);
    if(!settings.files.has(at)) settings.files.set(at,[]);
   }
   settings.files.set(output.slice(0,cut),[...(settings.files.get(output.slice(0,cut))??[]).filter(entry=>entry.name!==output.slice(cut+1)),{name:output.slice(cut+1),size:archive.length}]);
   return send(response,200,{ok:true,archive:output});
   }
   // A profile imported from a tar.gz on the Engine's disk (#3998; profiles.py import_profile_endpoint).
   if(url.pathname==='/api/profiles/import'&&request.method==='POST') {
   const archivePath=typeof body?.archive==='string'?body.archive:'';
   const stored=settings.boardArchives.get(archivePath)??settings.fileBytes.get(archivePath)?.body;
   if(!stored) return send(response,404,{detail:`Archive not found: ${archivePath}`});
   let parsed,root;
   try { parsed=parseTarGz(stored,{maxTotal:512*1024*1024,maxFile:512*1024*1024,maxEntries:20000}); root=archiveRoot(parsed); }
   catch(error) { return send(response,400,{detail:`Bad profile archive: ${/** @type {Error} */(error).message}`}); }
   if(!root) return send(response,400,{detail:'Profile archive must contain exactly one top-level directory.'});
   const requested=typeof body?.name==='string'&&body.name.trim()?body.name.trim():root;
   if(requested==='default'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(requested)) return send(response,400,{detail:`Invalid profile name '${requested}'`});
   if(settings.profiles.has(requested)) return send(response,400,{detail:`A profile named '${requested}' already exists. Choose another name.`});
   const files=new Map();
   for(const [path,data] of parsed.files) if(path.startsWith(`${root}/`)) files.set(path.slice(root.length+1),data);
   const soulBytes=files.get('SOUL.md'); const soul=soulBytes?Buffer.from(/** @type {Uint8Array} */(soulBytes)).toString('utf8'):'';
   let config={}; const configBytes=files.get('config.yaml');
   if(configBytes) try { config=load(Buffer.from(/** @type {Uint8Array} */(configBytes)).toString('utf8'))??{}; } catch { config={}; }
   let meta={}; const metaBytes=files.get('profile.yaml');
   if(metaBytes) try { meta=load(Buffer.from(/** @type {Uint8Array} */(metaBytes)).toString('utf8'))??{}; } catch { meta={}; }
   // The archive's own model, or none: an import is never seeded from the launch profile (profiles.py import_profile).
   const {model:carried,...ownConfig}=/** @type {any} */(config);
   settings.profiles.set(requested,{soul,provider:carried?.provider??'',model:carried?.default??'',key:null,config:ownConfig,credentials:{},
    display_name:typeof meta?.display_name==='string'?meta.display_name:null,description:typeof meta?.description==='string'?meta.description:'',
    description_auto:meta?.description_auto!==false,bot_title:null,env:{}});
   settings.profileFiles.set(requested,new Map([...files].map(([path,data])=>[path,typeof data==='string'?data:new Uint8Array(data)])));
   return send(response,200,{ok:true,name:requested,path:`/opt/data/profiles/${requested}`,desktop:null});
   }
   // As delete_profile_endpoint answers (hermes_cli/web_routers/profiles.py 984-1002).
   const removing=url.pathname.match(/^\/api\/profiles\/([^/]+)$/);
   if(removing&&request.method==='DELETE') {
    const name=decodeURIComponent(removing[1]);
    if(name==='default'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)) return send(response,400,{detail:name==='default'?'Cannot delete the default profile (~/.hermes).':`Invalid profile name '${name}'`});
    if(!settings.profiles.has(name)) return send(response,404,{detail:`Profile '${name}' does not exist.`});
    settings.profiles.delete(name); settings.unknownProfiles.push(name);
    // The profile's sessions go with its home (#881): its state.db is in it.
    for(const [id,session] of settings.sessions) if(session.profile===name) settings.sessions.delete(id);
    const path=`/opt/data/profiles/${name}`;
    return send(response,200,settings.settlementPending?{ok:true,path,identity_settled:false,settlement_pending:true,retry_command:`hermes profile delete ${name}`}:{ok:true,path});
   }
   const profilePath=url.pathname.match(/^\/api\/profiles\/([^/]+)\/(soul|model|description)$/);
   const profile=profilePath&&settings.profiles.get(decodeURIComponent(profilePath[1]));
   if(profilePath&&!profile) return send(response,404,{detail:'Profile not found'});
   if(profilePath?.[2]==='soul'&&request.method==='GET') return send(response,200,{content:profile.soul,exists:true});
   if(profilePath?.[2]==='soul'&&request.method==='PUT') { if(typeof body?.content!=='string') return send(response,422,{detail:'content'}); profile.soul=body.content; return send(response,200,{ok:true}); }
   // A person wrote the description (hermes_cli/web_routers/profiles.py 1042-1053): trimmed, stored, never auto again.
   if(profilePath?.[2]==='description'&&request.method==='PUT') {
    if(typeof body?.description!=='string') return send(response,422,{detail:'description'});
    profile.description=body.description.trim();
    profile.description_auto=false;
    return send(response,200,{ok:true,description:profile.description,description_auto:false});
   }
   if(profilePath?.[2]==='model'&&request.method==='PUT') {
    const answer=()=>{
     if(settings.failStep==='model') return send(response,500,{detail:'Internal Server Error'});
     // _write_profile_model checks a pick against the profile's own keys (profiles.py 124-150); modelNeedsKey turns it on.
     const keyed=settings.envRows.find(row=>row.primary&&row.provider===body?.provider);
     if(settings.modelNeedsKey&&keyed&&!profile.env?.[keyed.env]) return send(response,400,{detail:`No credentials for ${body.provider} in this profile`});
     Object.assign(profile,{provider:body.provider,model:body.model});
     return send(response,200,{ok:true,provider:body.provider,model:body.model});
    };
    // A slow Engine (#661): the model write answers only after modelWriteDelay ms.
    if(settings.modelWriteDelay>0) { setTimeout(answer,settings.modelWriteDelay); return; }
    return answer();
   }
   // The real value of one env var (hermes_cli/web_routers/config_env.py reveal_env_var): 404 when the profile's .env
   // holds none.
   if(url.pathname==='/api/env/reveal'&&request.method==='POST') {
    const named=body?.profile||url.searchParams.get('profile')||'default';
    const env=named==='default'?settings.defaultEnv:settings.profiles.get(named)?.env||{};
    const value=env?.[body?.key];
    // The Engine's own limit (hermes_cli/web_routers/config_env.py reveal_env_var): five reveals per 30 seconds for
    // the whole process, a 429 past them, before the variable is looked for. Kept only where a test asks (`revealLimit`).
    if(settings.revealLimit) {
     const now=Date.now();
     settings.revealTimes=settings.revealTimes.filter(at=>at>now-30000);
     if(settings.revealTimes.length>=5) return send(response,429,{detail:'Too many reveal requests. Try again shortly.'});
     settings.revealTimes.push(now);
    }
    settings.reveals.push({profile:named,key:body?.key});
    if(settings.revealFail.has(body?.key)) return send(response,500,{detail:'Internal Server Error'});
    return value===undefined?send(response,404,{detail:`${body?.key} not found in .env`}):send(response,200,{key:body.key,value});
   }
   if(url.pathname==='/api/env') {
    const named=url.searchParams.get('profile')||'default';
    const target=settings.profiles.get(named);
    const envOf=()=>named==='default'?settings.defaultEnv:(target.env||={});
    if(request.method==='GET') {
     if(settings.envReadFail.has(named)) return send(response,500,{detail:'Internal Server Error'});
     if(named!=='default'&&!target) return send(response,404,{detail:`Profile '${named}' does not exist.`});
     const env=envOf();
     // The Engine's own preview of a set value, which gtmworks must never pass on.
     const preview=value=>value?`${value.slice(0,4)}...${value.slice(-4)}`:null;
     const rows=Object.fromEntries(settings.envRows.map(row=>[row.env,{is_set:Boolean(env[row.env]),redacted_value:preview(env[row.env]),description:row.description??'',url:row.url??null,category:row.category,is_password:row.password,tools:row.tools??[],advanced:row.advanced??false,channel_managed:row.channel??false,provider:row.provider,provider_label:row.label,provider_profiles:[],provider_primary:row.primary,custom:false}]));
     for(const [name,value] of Object.entries(env)) if(!rows[name]) rows[name]={is_set:true,redacted_value:preview(value),description:'',url:null,category:'custom',is_password:true,tools:[],advanced:false,channel_managed:false,provider:'',provider_label:'',provider_profiles:[],provider_primary:false,custom:true};
     return send(response,200,rows);
    }
    if(settings.envDropped.has(named)) { request.socket.destroy(); return; }
    if(request.method==='PUT') {
     if(settings.envHang.has(named)) return;
     if(settings.failStep==='env'||settings.envFail.has(named)||[...settings.envWriteFail].some(suffix=>String(body?.key).endsWith(suffix))||(named!=='default'&&!target)) return send(response,500,{detail:'Internal Server Error'});
     if(typeof body?.value==='string'&&(body.value.includes('...')||body.value.includes('***'))) return send(response,400,{detail:'Refusing to save a redacted credential preview'});
     if(body?.key==='API_SERVER_KEY'&&target) target.key=body.value;
     else envOf()[body?.key]=body?.value;
     return send(response,200,{ok:true,key:body?.key,config_updates:[]});
    }
    if(request.method==='DELETE') {
     if(settings.envFail.has(named)||[...settings.envDeleteFail].some(suffix=>String(body?.key).endsWith(suffix))) return send(response,500,{detail:'Internal Server Error'});
     if(!target) return send(response,404,{detail:`Profile '${named}' does not exist.`});
     const env=envOf();
     if(!env[body?.key]) return send(response,404,{detail:`${body?.key} not found in .env`});
     delete env[body.key];
     return send(response,200,{ok:true,key:body.key,removed:true,pool_pruned:0,providers:[],config_scrubbed:[],found:true});
    }
   }
   const scoped=url.searchParams.get('profile')||'default';
   const home=profileOf(scoped);
   // Audio (#162): the list of voices only ElevenLabs offers, unlocked by the profile's own key, and one spoken sample
   // with the profile's saved tts.* settings (hermes_cli/web_routers/audio.py 223-352). The sound is base64 inside the
   // JSON answer, so it can pass the driver's 4 MB cap (speakLarge); a provider that cannot speak answers 400 with its own
   // words, as the shipped image does with no speech package installed.
   if(url.pathname==='/api/audio/elevenlabs/voices'&&request.method==='GET') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const env=(scoped==='default'?settings.defaultEnv:settings.profiles.get(scoped)?.env)||{};
    if(!env.ELEVENLABS_API_KEY) return send(response,200,{available:false,voices:[]});
    return send(response,200,settings.elevenLabsVoices);
   }
   // GPT-Live (#1496; hermes_cli/web_routers/audio.py voice-live, tools/voice_live.py), as the probe recorded it
   // (docs/engine-probes/conversation-socket.md, section 10): the status follows `voice.voice_chat_mode` and is available
   // once the profile holds an OpenAI key; a session needs the key, and each one the Engine would open with OpenAI is
   // kept in `liveSessions` (its profile only), so a test sees whether anything would have reached OpenAI.
   if(url.pathname==='/api/audio/voice-live/status'&&request.method==='GET') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const env=(scoped==='default'?settings.defaultEnv:home.env)||{};
    const mode=String(home.config?.voice?.voice_chat_mode||'chained').replaceAll('_','-')==='gpt-live'?'gpt-live':'chained';
    const available=Boolean(env.OPENAI_API_KEY||env.VOICE_TOOLS_OPENAI_KEY);
    return send(response,200,{ok:true,mode,available,reason:available?null:'no OpenAI API key (set OPENAI_API_KEY or voice.gpt_live.api_key)',model:'gpt-live-1',voice:'marin'});
   }
   if(url.pathname==='/api/audio/voice-live/session'&&request.method==='POST') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const env=(scoped==='default'?settings.defaultEnv:home.env)||{};
    if(typeof body?.sdp!=='string'||!body.sdp.trim()) return send(response,400,{detail:'An SDP offer is required'});
    if(!(env.OPENAI_API_KEY||env.VOICE_TOOLS_OPENAI_KEY)) return send(response,503,{detail:'GPT-Live needs an OpenAI API key (OPENAI_API_KEY or voice.gpt_live.api_key)'});
    settings.liveOpening?.();
    settings.liveSessions.push({profile:scoped,history:Array.isArray(body.history)?body.history.length:0});
    return send(response,200,{ok:true,session:{id:`sess_${settings.liveSessions.length}`},transport:{type:'webrtc',sdp:'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n'}});
   }
   if(url.pathname==='/api/audio/speak'&&request.method==='POST') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    if(typeof body?.text!=='string'||!body.text.trim()) return send(response,400,{detail:'Text is required'});
    if(settings.speakRefusal) return send(response,400,{detail:settings.speakRefusal});
    // The free Microsoft voices (#4758): an English-only one gives no sound at all for words with no Latin letter.
    const tts=effectiveConfig(home.config)?.tts, voice=tts?.edge?.voice??'en-US-AriaNeural';
    if((tts?.provider??'edge').toLowerCase()==='edge'&&/^en-(?!.*Multilingual)/.test(voice)&&!/\p{Script=Latin}/u.test(body.text)) return send(response,400,{detail:'TTS generation failed (edge): No audio was received. Please verify that your parameters are correct.'});
    if(settings.speakLarge) return send(response,200,{ok:true,data_url:`data:audio/mpeg;base64,${'A'.repeat(4*1024*1024+16)}`,mime_type:'audio/mpeg',provider:'edge'});
    return send(response,200,{ok:true,data_url:settings.speakDataUrl,mime_type:'audio/mpeg',provider:(home.config?.tts?.provider)||'edge'});
   }
   // The Engine's toolsets of a profile (#2514; hermes_cli/web_routers/tools.py get_toolsets): every configurable toolset
   // with its label, its description, whether the profile has it on and its tools, as a plain list; a toolset the profile's
   // Apps add reads as `mcp-<server>` (appToolsets), which gtmworks leaves to its Apps group.
   if(url.pathname==='/api/tools/toolsets'&&request.method==='GET') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    if(settings.toolsetsFail.has(scoped)) return send(response,500,{detail:'Internal Server Error'});
    const on=enabledToolsets(home.config);
    return send(response,200,[...configurable.map(name=>({name,label:`${name[0].toUpperCase()}${name.slice(1).replaceAll('_',' ')}`,description:`The ${name.replaceAll('_',' ')} toolset.`,
     enabled:on.includes(name),available:on.includes(name),configured:true,tools:[`${name}_tool`]})),...appToolsets(home.config).map(entry=>({...entry,label:entry.name,description:'',available:true,configured:true,tools:[]}))]);
   }
   // Mixture of Agents (#3707; GET/PUT /api/model/moa, docs/engine-probes/models.md M4): the profile's presets, the
   // Engine's own default preset until one is saved; a preset whose aggregator or an adviser lacks its provider or model is
   // refused (422), and a save keeps the profile's privacy filter.
   if(url.pathname==='/api/model/moa') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const engineDefault={default_preset:'default',active_preset:'',privacy_filter:'',presets:{default:{enabled:true,
     reference_models:[{provider:'openai-codex',model:'gpt-5.5',enabled:true},{provider:'openrouter',model:'deepseek/deepseek-v4-pro',enabled:true}],
     aggregator:{provider:'openrouter',model:'anthropic/claude-opus-4.8'},reference_temperature:null,aggregator_temperature:null,reference_timeout:null,
     degraded_reference_policy:'loud',fanout:'user_turn'}}};
    const held=()=>{ const moa=home.config?.moa; return moa&&typeof moa==='object'?{...engineDefault,...structuredClone(moa)}:structuredClone(engineDefault); };
    if(request.method==='GET') return send(response,200,held());
    if(request.method==='PUT') {
     for(const [name,preset] of Object.entries(body?.presets??{})) {
      const slot=one=>typeof one?.provider==='string'&&one.provider&&typeof one?.model==='string'&&one.model;
      if(!slot(preset?.aggregator)) return send(response,422,{detail:`Invalid MoA config: preset '${name}' aggregator: provider and model are required`});
      if(!Array.isArray(preset?.reference_models)||!preset.reference_models.every(slot)) return send(response,422,{detail:`Invalid MoA config: preset '${name}' reference model: provider and model are required`});
     }
     const saved={default_preset:body?.default_preset??'default',active_preset:body?.active_preset??'',presets:body?.presets??{},privacy_filter:held().privacy_filter};
     if(!settings.staleConfig) { home.config={...home.config,moa:saved}; if(scoped==='default') settings.defaultConfig=home.config; }
     return send(response,200,{ok:true,...saved});
    }
    return send(response,405,{detail:'Method Not Allowed'});
   }
   // The Engine's image backend picker (#1131): the rows a profile can use now, the one it uses, and the pick that writes
   // the row's own id into its config. `status` is the Engine's readiness, so a row without its key or sign-in is listed
   // but never offered by gtmworks.
   // The video backend picker (#3707) answers the same way for the video toolset.
   const media=/^\/api\/tools\/toolsets\/(image_gen|video_gen)\/(config|provider)$/.exec(url.pathname);
   if(media) {
    const [,toolset,step]=media;
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const env=(scoped==='default'?settings.defaultEnv:home.env)||{};
    const listed=toolset==='image_gen'?settings.imageBackends:settings.videoBackends;
    const rows=listed.map(row=>{
     const ready=row.signIn?Boolean(home.credentials?.[row.signIn]||settings.defaultCredentials[row.signIn]):Boolean(env[row.env??'']);
     return {name:row.name,badge:'',tag:'',env_vars:row.env?[{key:row.env,prompt:row.env,url:null,default:null,is_set:Boolean(env[row.env])}]:[],
      post_setup:row.post_setup??null,requires_nous_auth:Boolean(row.nous),managed_nous_feature:row.nous?toolset:null,is_active:providerOfRow(home,toolset,row),
      status:ready?'ready':row.signIn?'needs_auth':'needs_keys'};
    });
    if(step==='config'&&request.method==='GET')
     return send(response,200,{name:toolset,has_category:true,providers:rows,active_provider:rows.find(row=>row.is_active)?.name??null});
    if(step==='provider'&&request.method==='PUT') {
     const row=listed.find(found=>found.name===body?.provider);
     if(!row) return send(response,400,{detail:`Unknown provider ${JSON.stringify(body?.provider)} for toolset '${toolset}'`});
     if(!settings.staleConfig) {
      home.config={...home.config,[toolset]:{...(home.config[toolset]||{}),provider:row.id}};
      if(scoped==='default') settings.defaultConfig=home.config;
     }
     return send(response,200,{ok:true,name:toolset,provider:row.name});
    }
    return send(response,405,{detail:'Method Not Allowed'});
   }
   // The Engine's web backend picker (#3707): the rows, each search backend's key and capabilities, the backend a search
   // resolves to now, and the pick that writes a row's backend as the profile's search backend.
   if(url.pathname==='/api/tools/toolsets/web/config'||url.pathname==='/api/tools/toolsets/web/provider') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const env=(scoped==='default'?settings.defaultEnv:home.env)||{};
    const status=row=>row.keyless?'ready':row.nous?'needs_auth':row.setup?'needs_setup':env[row.env??'']?'ready':'needs_keys';
    const rows=settings.webBackends.map(row=>({name:row.name,badge:'',tag:'',env_vars:row.env?[{key:row.env,prompt:row.env,url:null,default:null,is_set:Boolean(env[row.env])}]:[],
     post_setup:row.setup?'ddgs':null,requires_nous_auth:Boolean(row.nous),managed_nous_feature:row.nous?'web':null,is_active:false,status:status(row),
     web_backend:row.backend,capabilities:row.capabilities}));
    const web=home.config?.web||{};
    if(url.pathname.endsWith('/config')&&request.method==='GET') {
     const search=web.search_backend||web.backend||settings.searchDefault;
     return send(response,200,{name:'web',has_category:true,providers:rows,active_provider:null,active_search_backend:search,
      active_extract_backend:web.extract_backend||web.backend||settings.searchDefault,search_via_nous:search==='nous',extract_via_nous:false});
    }
    if(url.pathname.endsWith('/provider')&&request.method==='PUT') {
     const row=settings.webBackends.find(found=>found.name===body?.provider);
     if(!row) return send(response,400,{detail:`Unknown provider ${JSON.stringify(body?.provider)} for toolset 'web'`});
     if(body?.capability!=null&&!row.capabilities.includes(body.capability)) return send(response,400,{detail:`${row.name} does not support ${body.capability}`});
     if(!settings.staleConfig) {
      const key=body?.capability?`${body.capability}_backend`:'backend';
      home.config={...home.config,web:{...web,[key]:row.nous?'nous':row.backend}};
      if(scoped==='default') settings.defaultConfig=home.config;
     }
     return send(response,200,{ok:true,name:'web',provider:row.name,...(body?.capability?{capability:body.capability}:{})});
    }
    return send(response,405,{detail:'Method Not Allowed'});
   }
   // The Engine's defaults take no profile and its schema is built from them (web_routers/config_env.py 95-110).
   if(url.pathname==='/api/config/defaults'&&request.method==='GET') return send(response,200,settings.configDefaults);
   if(url.pathname==='/api/config/schema'&&request.method==='GET') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    return send(response,200,settings.configSchema);
   }
   if(url.pathname==='/api/config'&&['GET','PUT'].includes(request.method)) {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    if(request.method==='GET') {
     settings.configReads.push(scoped);
     // The n-th read of a profile's config answers 200 with a body that is no JSON, once (#1037).
     if(settings.configGarbleAt.has(scoped)) { const left=settings.configGarbleAt.get(scoped)-1; if(left>0) settings.configGarbleAt.set(scoped,left); else { settings.configGarbleAt.delete(scoped); response.writeHead(200,{'content-type':'application/json'}); return response.end('{not json'); } }
     // As get_config answers: saved values over the Engine's defaults, the managed configuration over both, per leaf
     // (hermes_cli/config.py load_config, docs/engine-probes/settings-schema.md W3), or the saved values alone with
     // include_defaults=false; a dict-form model is flattened and its context length surfaced (web_server_config.py 587-599).
     const merged=url.searchParams.get('include_defaults')==='false'?structuredClone(home.config):effectiveConfig(home.config);
     const model=merged?.model;
     if(model&&typeof model==='object') merged.model=model.default??model.name??'';
     merged.model_context_length=model&&typeof model==='object'&&Number.isInteger(model.context_length)?model.context_length:0;
     return send(response,200,merged);
    }
    if(settings.failStep==='config'||settings.configWriteFail.has(scoped)||!body?.config||typeof body.config!=='object') return send(response,500,{detail:'Internal server error'});
    const written=()=>{
     // A stale Hermes answers the write and keeps the old config.
     if(!settings.staleConfig&&!settings.staleConfigOf.has(scoped)) {
      home.config=merge(home.config,body.config);
      // #1056: the managed configuration pins `plugins.disabled`, so the Engine drops it from every save
      // (_strip_managed_keys_for_save). `plugins.enabled` is the profile's own list (#4564).
      if(settings.bundledPlugin&&home.config?.plugins&&typeof home.config.plugins==='object') {
       const kept={...home.config.plugins}; delete kept.disabled;
       if(Object.keys(kept).length) home.config.plugins=kept; else delete home.config.plugins;
      }
     }
     if(scoped==='default') settings.defaultConfig=home.config;
     return send(response,200,{ok:true});
    };
    // `configWriting` may hold a write: it is made, and answered, once the promise it returns settles.
    const writing=settings.configWriting?.(scoped);
    if(writing instanceof Promise) { void writing.then(written); return; }
    return written();
   }
   // Learning (hermes_cli/web_routers/status.py 746-800, agent/learning_graph.py): the graph lists a profile's skills and
 // its memory entries side by side, and one node's text is read on its own. A skill's name resolves to its SKILL.md
 // here too, so what keeps a skill out of memory is the contract's own guard, not this fake.
 if(url.pathname==='/api/learning/graph'&&request.method==='GET') {
   const named=url.searchParams.get('profile')||'default';
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   // A skill node says `createdBy:"agent"` for what the profile's background review wrote (#180: settings.learnedSkills),
   // `"learn"` for what it wrote while it worked (#2537: settings.workedSkills), and `"user"` for the rest.
   const learned=settings.learnedSkills.get(named)||new Set(); const worked=settings.workedSkills.get(named)||new Set();
   const cards=memoryCards(named); const skillNames=[...new Set([...(settings.skills.get(named)||new Map()).keys(),...learned,...worked])];
   return send(response,200,{
   nodes:[...skillNames.map(name=>({id:name,label:name,kind:'skill',timestamp:settings.learnedAt.get(`${named}:${name}`)??null,category:null,useCount:3,state:'active',createdBy:learned.has(name)?'agent':worked.has(name)?'learn':'user',pinned:false})),
    ...cards.map(card=>({id:card.id,label:memoryTitle(card.text),kind:'memory',memorySource:card.source,timestamp:settings.learnedAt.get(`${named}:memory:${card.source}:${card.index}`)??null,category:'memory',useCount:0,state:'active',createdBy:'memory',pinned:false}))],
   edges:[],clusters:[],
   memory:cards.map(card=>({source:card.source,title:memoryTitle(card.text),body:card.text,fingerprint:card.id.split(':')[3]})),
   stats:{memory_nodes:cards.length,memory_skill_edges:0,learned_skills:skillNames.length}});
 }
 if(url.pathname==='/api/learning/node'&&request.method==='GET') {
   const named=url.searchParams.get('profile')||'default';
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const id=url.searchParams.get('id')||'';
   const card=memoryCards(named).find(found=>found.id===id);
   if(card) return send(response,200,{ok:true,kind:'memory',id,label:memoryTitle(card.text),content:card.text});
   const skill=settings.skills.get(named)?.get(id);
   return skill?send(response,200,{ok:true,kind:'skill',id,label:id,content:skill}):send(response,404,{detail:'not found'});
 }
 // A note rewritten or removed by its id (status.py 780-795, agent/learning_mutations.py edit_node/delete_node): an id
 // whose entry changed under the reader is stale, an empty note is refused, and a note over its file's limit too.
 if(url.pathname==='/api/learning/node'&&['PUT','DELETE'].includes(request.method)) {
   const named=url.searchParams.get('profile')||'default';
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const id=body?.id;
   if(typeof id!=='string'||!/^memory:(memory|profile):\d{1,9}(:[0-9a-f]{12})?$/.test(id)) return send(response,400,{detail:`bad memory node id: ${id}`});
   const source=id.split(':')[1]; const files=settings.memory.get(named)||{memory:[],profile:[]};
   const card=memoryCards(named).find(found=>found.id===id);
   const at=card?files[source].indexOf(card.text):-1;
   if(!card||at<0) return send(response,400,{detail:'memory node id is stale — refresh the graph'});
   const name=source==='memory'?'MEMORY.md':'USER.md';
   if(request.method==='DELETE') {
   files[source].splice(at,1); settings.memory.set(named,files);
   return send(response,200,{ok:true,message:`deleted memory from ${name}`});
   }
   if(typeof body?.content!=='string'||!body.content.trim()) return send(response,400,{detail:'empty memory — use delete to remove it'});
   const replacement=body.content.trim();
   const next=[...files[source].slice(0,at),replacement,...files[source].slice(at+1)];
   const limit=source==='memory'?2200:1375;
   if(next.join('\n§\n').length>limit) return send(response,400,{detail:'Replacement would put memory at '+(next.join('\n§\n').length)+'/'+limit+' chars. Shorten the new content.'});
   files[source]=next; settings.memory.set(named,files);
   return send(response,200,{ok:true,message:`updated memory in ${name}`});
 }

 // A reset deletes that profile's MEMORY.md and USER.md only, and is refused without a profile while the backend serves
 // several (ops.py 535-553, _common.py destructive_profile).
 // The long-term memory providers (#3707, docs/engine-probes/memory-learning.md M2; hermes_cli/web_routers/ops.py 498-532,
 // memory_providers.py 547-614).
 const providerRows=named=>{
   const active=String(profileOf(named)?.config?.memory?.provider??'');
   const retaindb=settings.memoryKeysSet.has('retaindb')?'ready':'needs_config';
   return {active,providers:[
   {name:'byterover',description:'ByteRover — persistent knowledge tree with tiered retrieval via the brv CLI.',available:false,configured:true,status:'unavailable',setup:{}},
   {name:'retaindb',description:'RetainDB — cloud memory API with hybrid search and 7 memory types.',available:retaindb==='ready',configured:retaindb==='ready',status:retaindb,setup:{}}]};
 };
 const providerFields=(named,name)=>{
   const held=settings.memoryProviderValues.get(named)?.[name]??{};
   if(name==='byterover') return [{key:'api_key',label:'Api Key',kind:'secret',description:'ByteRover API key (optional, for cloud sync)',placeholder:'',required:false,value:'',is_set:settings.memoryKeysSet.has(name),options:[],url:'https://app.byterover.dev',when:null,minimum:null,maximum:null,step:null},
   {key:'auto_extract',label:'Auto Extract',kind:'select',description:'Automatically curate completed turns and compression/memory hooks',placeholder:'',required:false,value:String(held.auto_extract??'true'),is_set:'auto_extract' in held,options:[{value:'true',label:'true',description:''},{value:'false',label:'false',description:''}],url:'',when:null,minimum:null,maximum:null,step:null}];
   return [{key:'api_key',label:'Api Key',kind:'secret',description:'RetainDB API key',placeholder:'',required:true,value:'',is_set:settings.memoryKeysSet.has(name),options:[],url:'https://retaindb.com',when:null,minimum:null,maximum:null,step:null},
   {key:'base_url',label:'Base Url',kind:'text',description:'API endpoint',placeholder:'',required:false,value:String(held.base_url??'https://api.retaindb.com'),is_set:'base_url' in held,options:[],url:'',when:null,minimum:null,maximum:null,step:null},
   {key:'project',label:'Project',kind:'text',description:"Project identifier (optional — uses 'default' project if not set)",placeholder:'',required:false,value:String(held.project??''),is_set:'project' in held,options:[],url:'',when:null,minimum:null,maximum:null,step:null}];
 };
 const providerReady=(named,name)=>{
   const row=providerRows(named).providers.find(found=>found.name===name);
   if(!row) return `Unknown memory provider '${name}'.`;
   return row.status==='ready'?null:`Memory provider '${name}' is not ready (${row.status.replace('_',' ')}). Configure it in the dashboard first.`;
 };
 const useProvider=(named,name)=>{ const held=profileOf(named); held.config={...held.config,memory:{...held.config?.memory,provider:name}}; };
 if(url.pathname==='/api/memory'&&request.method==='GET') {
   const named=url.searchParams.get('profile')||'default';
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   return send(response,200,{...providerRows(named),builtin_files:{memory:0,user:0}});
 }
 if(url.pathname==='/api/memory/provider'&&request.method==='PUT') {
   const named=url.searchParams.get('profile')||'default';
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const name=['','built-in','builtin'].includes(String(body?.provider??''))?'':String(body?.provider);
   const notReady=name?providerReady(named,name):null;
   if(notReady) return send(response,400,{detail:notReady});
   useProvider(named,name);
   return send(response,200,{ok:true,active:name});
 }
 const providerPath=/^\/api\/memory\/providers\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/config$/.exec(url.pathname);
 if(providerPath&&['GET','PUT'].includes(request.method)) {
   const named=url.searchParams.get('profile')||'default'; const name=providerPath[1];
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   if(!['byterover','retaindb'].includes(name)) return send(response,request.method==='GET'?200:404,request.method==='GET'?{name,label:name,fields:[],setup:{}}:{detail:`Unknown memory provider '${name}'.`});
   if(request.method==='GET') return send(response,200,{name,label:name.replace(/^./,first=>first.toUpperCase()),fields:providerFields(named,name),setup:{}});
   const values=body?.values&&typeof body.values==='object'?body.values:{};
   settings.memoryProviderValues.set(named,{...settings.memoryProviderValues.get(named),[name]:{...settings.memoryProviderValues.get(named)?.[name],...values}});
   const notReady=providerReady(named,name);
   if(notReady) return send(response,400,{detail:notReady});
   useProvider(named,name);
   return send(response,200,{ok:true,active:name});
 }
 // The curator (docs/engine-probes/memory-learning.md M3; hermes_cli/web_routers/status.py 698-743): any value pauses
 // as the Engine's bool() reads it, and a run names its profile or is refused.
 const curatorOf=named=>{ if(!settings.curator.has(named)) settings.curator.set(named,{paused:false,last_run_at:null,runs:0}); return /** @type {{paused:boolean,last_run_at:string|null,runs:number}} */(settings.curator.get(named)); };
 if(url.pathname==='/api/curator'&&request.method==='GET') {
   const named=url.searchParams.get('profile')||'default';
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const held=curatorOf(named);
   return send(response,200,{enabled:true,paused:held.paused,interval_hours:168,last_run_at:held.last_run_at,min_idle_hours:2.0,stale_after_days:14,archive_after_days:30});
 }
 if(url.pathname==='/api/curator/paused'&&request.method==='PUT') {
   const named=url.searchParams.get('profile')||'default';
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const held=curatorOf(named); held.paused=Boolean(body?.paused);
   return send(response,200,{ok:true,paused:held.paused});
 }
 if(url.pathname==='/api/curator/run'&&request.method==='POST') {
   const named=url.searchParams.get('profile');
   if(!named) return send(response,400,{detail:'POST /api/curator/run requires an explicit profile: this backend serves several profiles, so an unnamed target would act on the wrong profile\'s data.'});
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const held=curatorOf(named); held.runs+=1; held.last_run_at=new Date().toISOString();
   return send(response,200,{ok:true,pid:4200+held.runs,name:'curator-run'});
 }
 if(url.pathname==='/api/memory/reset'&&request.method==='POST') {
   const named=url.searchParams.get('profile');
   if(!named) return send(response,400,{detail:'POST /api/memory/reset requires an explicit profile: this backend serves several profiles'});
   if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
   const target=body?.target??'all';
   if(!['all','memory','user'].includes(target)) return send(response,400,{detail:'target must be all, memory, or user'});
   const files=settings.memory.get(named)||{memory:[],profile:[]}; const deleted=[];
   if(['all','memory'].includes(target)&&files.memory.length) { files.memory=[]; deleted.push('MEMORY.md'); }
   if(['all','user'].includes(target)&&files.profile.length) { files.profile=[]; deleted.push('USER.md'); }
   settings.memory.set(named,files);
   return send(response,200,{ok:true,deleted});
 }
 const builtInOn=(/** @type {string} */ name)=>[...(settings.builtInSkills.get(name)??['hermes-agent'])];
 // The skills hub (#1259; hermes_cli/web_routers/skills.py hub_router, docs/engine-probes/skills-hub.md): search across
 // the sources, the official catalogue, a Skill's preview and scan before any install, and an install, an uninstall or
 // an update of every hub Skill of the profile, each started as a background action read from /api/actions.
   const hubPath=url.pathname.match(/^\/api\/skills\/hub\/(search|official|preview|scan|install|uninstall|update|sources)$/);
   if(hubPath) {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const meta=(/** @type {string} */ identifier,/** @type {any} */ one)=>({name:one.name,description:one.description,source:one.source,identifier,trust_level:one.trust_level,repo:null,tags:one.tags||[]});
    const installedHere=()=>Object.fromEntries([...(settings.hubInstalled.get(scoped)||new Map())].map(([name,held])=>[held.identifier,{name,trust_level:held.trust_level,scan_verdict:'safe'}]));
    if(hubPath[1]==='search') {
     const asked=(url.searchParams.get('q')||'').trim().toLowerCase();
     const results=settings.hubSearchDown||!asked?[]:[...settings.hubCatalogue].filter(([,one])=>[one.name,one.description,...(one.tags||[])].join(' ').toLowerCase().includes(asked)).map(([identifier,one])=>meta(identifier,one));
     return send(response,200,{results,source_counts:{},timed_out:[],installed:installedHere()});
    }
    if(hubPath[1]==='official') return send(response,200,{skills:[...settings.hubCatalogue].filter(([,one])=>one.source==='official').map(([identifier,one])=>({...meta(identifier,one),category:'general',installed:identifier in installedHere()}))});
    if(hubPath[1]==='sources') return send(response,200,{sources:[{id:'official',label:'Official (Nous)',searchable:true}],index_available:false,featured:[],installed:installedHere()});
    if(hubPath[1]==='preview'||hubPath[1]==='scan') {
     const identifier=url.searchParams.get('identifier')||'';
     const one=settings.hubCatalogue.get(identifier);
     if(!one) return send(response,404,{detail:`Skill not found: ${identifier}`});
     if(hubPath[1]==='preview') return send(response,200,{...meta(identifier,one),skill_md:one.text,files:['SKILL.md',...(one.files||[])].sort()});
     return send(response,200,{name:one.name,identifier,source:one.source,trust_level:one.trust_level,verdict:one.verdict,summary:'',policy:one.policy,policy_reason:'',findings:one.findings||[],severity_counts:{},tier1:null});
    }
    if(request.method!=='POST') return send(response,405,{detail:'Method Not Allowed'});
    if(hubPath[1]==='install') {
     const identifier=String(body?.identifier||'');
     return send(response,200,hubAction('install',identifier,()=>{
      const own=identifier.replace(/^NousResearch\/hermes-agent\/skills\//,'');
      if(settings.builtInFailsOnce.delete(own)) return 1;
      if(settings.builtInSkills.get('default')?.has(own)) { settings.builtInSkills.set(scoped,new Set([...builtInOn(scoped),own])); return 0; }
      const one=settings.hubCatalogue.get(identifier);
      if(!one||one.policy==='block') return 1;
      const installed=settings.hubInstalled.get(scoped)||new Map(); settings.hubInstalled.set(scoped,installed);
      if(installed.has(one.name)) return 0;
      installed.set(one.name,{identifier,source:one.source,trust_level:one.trust_level,version:one.version,edited:false});
      if(!settings.skills.has(scoped)) settings.skills.set(scoped,new Map());
      settings.skills.get(scoped)?.set(one.name,one.text); settings.skillProvenance.set(`${scoped}:${one.name}`,'hub');
      return 0;
     }));
    }
    if(hubPath[1]==='uninstall') {
     const name=String(body?.name||'');
     return send(response,200,hubAction('uninstall',name,()=>{
      const installed=settings.hubInstalled.get(scoped);
      if(!installed?.has(name)) return 1;
      installed.delete(name); settings.skills.get(scoped)?.delete(name); settings.skillProvenance.delete(`${scoped}:${name}`);
      return 0;
     }));
    }
    // The Engine's own update takes every hub Skill of the profile that has one, under one name for every profile.
    for(const name of [...(settings.hubInstalled.get(scoped)||new Map()).keys()]) hubUpdate(scoped,name,false);
    const all={pid:++hubPid,exit_code:0,lines:['']}; settings.hubActions.set('skills-update',all);
    return send(response,200,{ok:true,pid:all.pid,name:'skills-update'});
   }
   const actionPath=url.pathname.match(/^\/api\/actions\/([^/]+)\/status$/);
   if(actionPath&&request.method==='GET') {
    const action=settings.hubActions.get(decodeURIComponent(actionPath[1]));
    if(!action) return send(response,404,{detail:`Unknown action: ${actionPath[1]}`});
    return send(response,200,{name:actionPath[1],running:false,exit_code:action.exit_code,pid:action.pid,lines:action.lines});
   }
 // Skills (hermes_cli/web_routers/skills.py): a profile sees its own and those of each folder its
   // skills.external_dirs names (a profile's folder is its home's `skills`), and keeps its own locks.
   const skillsPath=url.pathname.match(/^\/api\/skills(?:\/(content|lock|toggle))?$/);
   if(skillsPath) {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const owners=skillFolders(scoped);
    const listed=[
     ...builtInOn(scoped).filter(name=>name==='hermes-agent'||!settings.skills.get(scoped)?.has(name)).map(name=>({name,owner:scoped,provenance:'bundled',description:'',category:null})),
     ...owners.flatMap((owner,at)=>[...(settings.skills.get(owner)||new Map())].filter(([name])=>name!=='hermes-agent').map(([name,content])=>({
      name,owner,content,provenance:at?'external':settings.skillProvenance.get(`${scoped}:${name}`)||'agent',...skillHeader(content)})))];
    const name=skillsPath[1]==='content'&&request.method==='GET'?url.searchParams.get('name'):body?.name;
    const found=listed.find(skill=>skill.name===name);
    const missing=()=>send(response,404,{detail:`Skill '${name}' not found.`});
    if(!skillsPath[1]&&request.method==='GET') return send(response,200,listed.map(skill=>({name:skill.name,description:skill.description,category:skill.category,locked:settings.skillLocks.has(`${scoped}:${skill.name}`),enabled:skill.name==='hermes-agent'||!settings.skillsOff.has(`${scoped}:${skill.name}`),usage:0,provenance:skill.provenance})));
    // A switch is the profile's own (skills.disabled), on any name, listed or not. The essential skill answers ok but
    // stays on, as the Engine drops it from the disabled list (#180).
    if(skillsPath[1]==='toggle'&&request.method==='PUT') { if(name!=='hermes-agent') settings.skillsOff[body.enabled?'delete':'add'](`${scoped}:${name}`); return send(response,200,{ok:true,name,enabled:body.enabled}); }
    if(request.method!=='GET'&&(!skillsPath[1]||skillsPath[1]==='content')&&settings.skillTextRefusals.has(name)) {
     const refused=settings.skillTextRefusals.get(name);
     return send(response,400,typeof refused==='string'?{detail:refused}:refused);
    }
    if(!skillsPath[1]&&request.method==='POST') {
     if(found) return send(response,400,{detail:`A skill named '${name}' already exists.`});
     if(!settings.skills.has(scoped)) settings.skills.set(scoped,new Map());
     settings.skills.get(scoped).set(name,body.content);
     return send(response,200,{success:true,message:`Skill '${name}' created.`});
    }
    if(!found) return missing();
    if(skillsPath[1]==='content'&&request.method==='GET') return send(response,200,{name,content:settings.skills.get(found.owner)?.get(name)??`---\nname: ${name}\ndescription: A Skill the Engine ships.\n---\n`,path:`/opt/data/profiles/${found.owner}/skills/${name}/SKILL.md`});
    if(skillsPath[1]==='content'&&request.method==='PUT') { if(settings.skillWriteFail.has(name)) return send(response,500,{detail:'No space left on device'}); settings.skills.get(found.owner).set(name,body.content); if(settings.skillWriteLost.has(name)) return send(response,502,{detail:'Bad gateway'}); return send(response,200,{success:true,message:`Skill '${name}' updated.`}); }
    // The lock's sidecar can be unwritable (#1027): the write is refused and the flag stays as it was.
    if(skillsPath[1]==='lock'&&request.method==='PUT') { if(settings.skillLockFail||settings.skillLockFailOn.has(scoped)) return send(response,500,{detail:'Could not lock it: skills/.usage.json is not writable.'}); settings.skillLocks[body.locked?'add':'delete'](`${scoped}:${name}`); settings.skillLockRecords.set(`${scoped}:${name}`,body.locked===true); return send(response,200,{ok:true,name,locked:body.locked}); }
   }
   // The model providers a profile is signed in to (hermes_cli/web_routers/models.py, get_model_options): a profile with
   // no credential of its own uses the root profile's, and its current provider without one is listed unauthenticated.
   if(url.pathname==='/api/model/options'&&request.method==='GET') {
    if(settings.modelOptionsFail) return send(response,503,{detail:'busy'});
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const own=settings.profiles.get(scoped)||{provider:'auto',model:''};
    const signedIn=['openai-codex','anthropic'].filter(id=>home.credentials[id]||settings.defaultCredentials[id]);
    const providers=signedIn.map(slug=>({slug,name:slug,is_current:slug===own.provider,models:[...new Set([...settings.subscriptionModels[slug]||[],...own.provider===slug&&own.model?[own.model]:[]])],source:'authenticated'}));
    const env=(scoped==='default'?settings.defaultEnv:settings.profiles.get(scoped).env)||{};
    for(const row of settings.envRows.filter(row=>row.primary&&env[row.env]&&!signedIn.includes(row.provider)))
     providers.push({slug:row.provider,name:row.label,is_current:row.provider===own.provider,models:settings.providerModels[row.provider]||[],source:'env'});
    if(own.provider!=='auto'&&!signedIn.includes(own.provider)) providers.push({slug:own.provider,name:own.provider,is_current:true,authenticated:false,models:own.model?[own.model]:[],source:'configured-current'});
    // What each model takes (inventory.py _apply_capabilities), where a test says it (`modelCapabilities`, by the model's id, #5604).
    for(const row of providers) { const said=row.models.filter((/** @type {string} */ name)=>settings.modelCapabilities[name]); if(said.length) row.capabilities=Object.fromEntries(said.map((/** @type {string} */ name)=>[name,settings.modelCapabilities[name]])); }
    // A provider whose every account is benched says when it is back (inventory.py _apply_limits, #2705).
    const benched={...settings.providerLimits,...settings.profileLimits.get(scoped)};
    const cooled=settings.profileCooldowns.get(scoped)??{};
    for(const row of providers) {
     if(row.authenticated===false) continue;
     if(Object.hasOwn(benched,row.slug)) row.limit={scope:'account',...(benched[row.slug]?{resets_at:benched[row.slug]}:{})};
     else if(cooled[row.slug]&&Object.keys(cooled[row.slug]).length) row.limit={scope:'models',models:cooled[row.slug]};
     if(settings.providerUsage[row.slug]) row.usage=structuredClone(settings.providerUsage[row.slug]);
    }
    return send(response,200,{providers,model:own.model,provider:own.provider});
   }
   // Apps (hermes_cli/web_routers/mcp.py): the catalogue with what this profile installed, an install, a probe with the
   // stored sign-in, an OAuth sign-in through a flow, and removal. A flow is asked for with its Agent's profile.
   const flowPath=url.pathname.match(/^\/api\/mcp\/oauth\/flows\/([^/]+)$/);
   if(flowPath) {
    // A flow is its Agent's own since v1.1.0: asked for without that Agent's profile, or with another's, it is not there.
    const kept=settings.appFlows.get(decodeURIComponent(flowPath[1]));
    const flow=kept?.profile===(url.searchParams.get('profile')||'default')?kept:undefined;
    if(request.method==='DELETE') { if(!flow) return send(response,200,{ok:true,status:'expired'}); if(flow.status!=='approved') flow.status='error'; return send(response,200,{ok:true,status:flow.status}); }
    if(!flow) return send(response,404,{detail:'OAuth flow not found or expired'});
    return send(response,200,{flow_id:flowPath[1],server_name:flow.server,status:flow.status==='callback_received'?'authorization_required':flow.status,authorization_url:null,error:flow.status==='error'?'Secret detail from /opt/data':null,tools:[]});
   }
   const servers=home?.config?.mcp_servers||{};
   const keepServers=next=>{ home.config={...home.config,mcp_servers:next}; if(scoped==='default') settings.defaultConfig=home.config; };
   // v1.1.0 has no catalogue of its own any more (hermes_cli/web_routers/mcp.py): the list is empty for every profile and an
   // install is refused.
   if(url.pathname==='/api/mcp/catalog'&&request.method==='GET') return send(response,200,{entries:[],diagnostics:[]});
   if(url.pathname==='/api/mcp/catalog/install'&&request.method==='POST') return send(response,410,{detail:'The MCP catalog was removed. Add the server with `hermes mcp add <name> --url <url> [--auth oauth]` or POST /api/mcp/servers.'});
   // The dashboard's own server routes (hermes_cli/web_routers/mcp.py): add a remote server by address, replace the whole
   // map for a filter removal, and a summary shaped like _mcp_server_summary.
   if(url.pathname==='/api/mcp/servers'&&['POST','PUT'].includes(request.method)) {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    if(request.method==='PUT') {
     if(!body?.servers||typeof body.servers!=='object'||Array.isArray(body.servers)) return send(response,400,{detail:'servers'});
     keepServers(body.servers); return send(response,200,{ok:true});
    }
    const name=(body?.name||'').trim();
    // hermes_cli/web_server_mcp.py _normalize_mcp_server_create: exactly one of an address or a command (stdio), and a
    // stdio server takes no HTTP sign-in.
    if(!name||Boolean((body?.url||'').trim())===Boolean((body?.command||'').trim())) return send(response,400,{detail:'Provide exactly one of URL or command'});
    if(settings.serverCreateFail.has(`${scoped}:${name}`)) { settings.serverCreateFail.delete(`${scoped}:${name}`); return send(response,500,{detail:'Internal Server Error'}); }
    if(settings.serverCreateDrop.has(`${scoped}:${name}`)) { settings.serverCreateDrop.delete(`${scoped}:${name}`); request.socket.destroy(); return; }
    if(Object.hasOwn(servers,name)) return send(response,409,{detail:`Server '${name}' already exists`});
    const auth=(body.auth||'none').toLowerCase();
    if(!['none','oauth','header'].includes(auth)) return send(response,400,{detail:'Unsupported auth mode'});
    if(body.command) {
     if(auth!=='none'||body.bearer_token!==undefined) return send(response,400,{detail:'HTTP authentication is not supported for stdio MCP servers'});
     keepServers({...servers,[name]:{command:body.command,...(Array.isArray(body.args)&&body.args.length?{args:[...body.args]}:{}),...(body.env&&typeof body.env==='object'&&Object.keys(body.env).length?{env:{...body.env}}:{})}});
     // The entry is saved and the answer is lost on the way back (#1037).
     if(settings.serverCreateLost.has(`${scoped}:${name}`)) { settings.serverCreateLost.delete(`${scoped}:${name}`); request.socket.destroy(); return; }
     return send(response,200,{name,transport:'stdio',url:null,command:body.command,args:body.args||[],auth:null,enabled:true,tools:null,source:'config',plugin:null});
    }
    if(auth==='header'&&!body.bearer_token) return send(response,400,{detail:'Bearer token is required'});
    // A token is saved in the profile's own .env under the name Hermes derives, and the header refers to it (hermes_cli/mcp_config.py
    // _save_bearer_auth_token, _env_key_for_server); the remove route below leaves it there, as Hermes does (#2850).
    const tokenKey=`MCP_${name.toUpperCase().replace(/[^A-Z0-9]/g,'_')}_API_KEY`;
    const cfg={url:body.url,...(auth==='oauth'?{auth:'oauth'}:{}),...(auth==='header'?{headers:{Authorization:`Bearer \${${tokenKey}}`}}:{})};
    if(auth==='header') {
     settings.serverTokens.set(`${scoped}:${name}`,String(body.bearer_token));
     if(scoped==='default') settings.defaultEnv[tokenKey]=String(body.bearer_token); else if(home) (home.env||={})[tokenKey]=String(body.bearer_token);
    }
    keepServers({...servers,[name]:cfg});
    return send(response,200,{name,transport:'http',url:body.url,auth:auth==='none'?null:auth,enabled:true,tools:null,source:'config',plugin:null});
   }
   const server=url.pathname.match(/^\/api\/mcp\/servers\/([^/]+)(?:\/(test|auth|enabled))?$/);
   if(server) {
    const name=decodeURIComponent(server[1]);
    if(!home||!servers[name]) return send(response,404,{detail:`Server '${name}' not found`});
    if(server[2]==='enabled'&&request.method==='PUT') { keepServers({...servers,[name]:{...servers[name],enabled:Boolean(body?.enabled)}}); return send(response,200,{ok:true,name,enabled:Boolean(body?.enabled)}); }
    if(!server[2]&&request.method==='DELETE') { if(settings.serverDeleteFail.has(`${scoped}:${name}`)) { settings.serverDeleteFail.delete(`${scoped}:${name}`); return send(response,500,{detail:'Internal Server Error'}); } const rest={...servers}; delete rest[name]; keepServers(rest); return send(response,200,{ok:true}); }
    if(server[2]==='test'&&request.method==='POST') {
     // A Test's own staged server (`<key>_probe_<8 hex>`, #1448) answers what a test set for `<key>_probe`, whichever
     // Test staged it; every other server answers what was set for its own name.
     const named=name.replace(/_probe_[a-f0-9]{8}$/,'_probe');
     if(Object.hasOwn(settings.appVerdicts,named)) return send(response,200,settings.appVerdicts[named]);
     if(typeof settings.appErrors[named]==='string') return send(response,200,{ok:false,error:settings.appErrors[named],tools:[]});
     if(settings.appsUnreachable.has(named)) return send(response,200,{ok:false,error:'Connection failed: /opt/data/mcp-tokens secret detail',tools:[]});
     if(servers[name].auth==='oauth'&&!settings.appTokens.has(`${scoped}:${name}`)) return send(response,200,{ok:false,error:'OAuth authentication required — no token found.',tools:[]});
     if(servers[name].auth==='header'&&!settings.serverTokens.has(`${scoped}:${name}`)) return send(response,200,{ok:false,error:'Bearer token required.',tools:[]});
     return send(response,200,{ok:true,tools:(settings.appTools[named]||[`get_${named}`,`delete_${named}`]).map(tool=>({name:tool,description:''})),prompts:0,resources:0});
    }
    if(server[2]==='auth'&&request.method==='POST') return beginAppSignIn(settings,{name,scoped,entry:servers[name],host:request.headers.host,apart:false,send:(status,answer)=>send(response,status,answer)});
   }
   // The dashboard's other pages an Owner changes things on (#871, spec #866), small: Channels (messaging.py 974-1033: a
   // platform's switch and its keys), MCP's list (mcp.py 94), Plugins (dashboard_ui.py 111, 202: an install from Hermes's
   // catalogue), Webhooks (ops.py 158-194: the platform switched on, then a route), the Models page's main model
   // (models.py 90, 376), a file read whole as a data URL (files.py 673), and a diagnostics dump (status.py 857), which
   // here prints the profile's env as it is: the stand-in for any answer of the Engine's that would hold its key.
   if(url.pathname==='/api/messaging/platforms'&&request.method==='GET') return send(response,200,{platforms:['telegram','whatsapp','slack'].map(id=>({id,enabled:settings.platforms.get(id)?.enabled===true,configured:Object.keys(settings.platforms.get(id)?.env??{}).length>0}))});
   const platform=url.pathname.match(/^\/api\/messaging\/platforms\/([^/]+)$/);
   if(platform&&request.method==='PUT') {
    const id=decodeURIComponent(platform[1]);
    if(!['telegram','whatsapp','slack'].includes(id)) return send(response,404,{detail:`Unknown platform '${id}'`});
    settings.platforms.set(id,{enabled:body?.enabled===true,env:{...settings.platforms.get(id)?.env,...body?.env}});
    return send(response,200,{ok:true,platform:id,enabled:body?.enabled===true});
   }
   if(url.pathname==='/api/mcp/servers'&&request.method==='GET') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    return send(response,200,{servers:Object.entries(servers).map(([name,cfg])=>({name,transport:cfg.command?'stdio':'http',url:cfg.url??null,enabled:cfg.enabled!==false}))});
   }
   if(url.pathname==='/api/dashboard/plugins'&&request.method==='GET') return send(response,200,[...settings.plugins].map(name=>({name,enabled:true})));
   if(url.pathname==='/api/dashboard/agent-plugins/install'&&request.method==='POST') {
    if(!body?.identifier) return send(response,400,{detail:'Provide an identifier or a catalog_name.'});
    settings.plugins.add(body.identifier);
    return send(response,200,{ok:true,name:body.identifier});
   }
   // An Agent's plugins (#4564): tests/fake-hermes-plugins.mjs.
   if(answerPlugins(settings,{path:url.pathname,profile:url.searchParams.get('profile')||'default',method:request.method,body,send:(status,answer)=>send(response,status,answer)})) return;
   // Webhooks (#3707, #4203): tests/fake-hermes-webhooks.mjs.
   // Pauses (#5938): tests/fake-hermes-pauses.mjs.
   if(answerPauses(settings,{url,method:request.method,body,loaded:name=>pluginLoaded(settings,name),send:(status,answer)=>send(response,status,answer)})) return;
   if(answerWebhooks(settings,{url,method:request.method,body,loaded:name=>pluginLoaded(settings,name),send:(status,answer)=>send(response,status,answer)})) return;
   if(url.pathname==='/api/model/set'&&request.method==='POST') {
    if(body?.scope!=='main') return send(response,400,{detail:"scope must be 'main' or 'auxiliary'"});
    settings.mainModel={provider:body.provider,model:body.model};
    return send(response,200,{ok:true,...settings.mainModel});
   }
   if(url.pathname==='/api/model/info'&&request.method==='GET') return send(response,200,settings.mainModel);
   if(url.pathname==='/api/files/read'&&request.method==='GET') {
    const path=url.searchParams.get('path')||'';
    if(!path.startsWith('/opt/data/')) return send(response,403,{detail:'Path outside managed files root'});
    // A fire's output document (cron/scheduler_prompt.py): its prompt, then its answer, each framed by its length.
    const fire=path.match(/\/cron\/output\/([0-9a-f]+)\/([0-9_-]+)\.md$/);
    if(fire) {
     const run=[...settings.sessions].find(([session,held])=>session.startsWith(`cron_${fire[1]}_`)&&held.pruned&&!held.undocumented&&fireStem(held)===fire[2])?.[1];
     if(!run) return send(response,404,{detail:'File not found'});
     const answer=run.messages.findLast(message=>message.role==='assistant')?.content||'(No response generated)';
     const body=Buffer.from(`# Cron Job: x\n\n**Prompt Characters:** 6\n## Prompt\n\nSay it\n\n**Response Characters:** ${[...answer].length}\n## Response\n\n${answer}\n`);
     return send(response,200,{name:`${fire[2]}.md`,path,size:body.length,mime_type:'text/markdown',data_url:`data:text/markdown;base64,${body.toString('base64')}`});
    }
    const found=fileAt(path,path); if(!found) return;
    const type=found.file.type??mimeOf(found.entry.name); const bytes=Buffer.from(found.file.body);
    return send(response,200,{name:found.entry.name,path,size:bytes.length,mime_type:type,data_url:`data:${type};base64,${bytes.toString('base64')}`});
   }
   if(url.pathname==='/api/ops/dump'&&request.method==='POST') {
    const env={...settings.defaultEnv,API_SERVER_KEY:settings.key};
    return send(response,200,{ok:true,output:Object.entries(env).map(([name,value])=>`${name}=${value}`).join('\n')});
   }
   // Model sign-in (hermes_cli/web_routers/oauth.py): ChatGPT through a device code, Claude from the command line only.
   const cancel=url.pathname.match(/^\/api\/providers\/oauth\/sessions\/([^/]+)$/);
   if(cancel&&request.method==='DELETE') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const found=settings.signInSessions.get(cancel[1]);
    if(!found) return send(response,200,{ok:false,message:'session not found'});
    if(found.profile!==scoped) return send(response,400,{detail:'OAuth session profile mismatch'});
    found.status='cancelled'; settings.signInSessions.delete(cancel[1]); return send(response,200,{ok:true,session_id:cancel[1]});
   }
   // The credential pool (hermes_cli/web_routers/ops.py 351-377): a profile with no entries of its own for a provider
   // reads the root's (read_credential_pool), and load_pool seeds the profile's ANTHROPIC_API_KEY after the manual rows
   // (agent/credential_pool.py _normalize_pool_priorities). Each entry carries a token preview gtmworks must never pass on.
   if(url.pathname==='/api/credentials/pool'&&request.method==='GET') {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    if(settings.poolFail) return send(response,500,{detail:'Internal Server Error'});
    // A read that names its profile (the accounts list, #618) failing alone, while the sign-in status still reads.
    if(settings.poolNamedFail&&url.searchParams.has('profile')) return send(response,500,{detail:'Internal Server Error'});
    // One profile's pool failing alone (#2997): the shared space's, which holds the Company's keys, while the root's answers.
    if(settings.poolFailAt.has(scoped)) return send(response,500,{detail:'Internal Server Error'});
    const pool=poolOf(settings,scoped);
    return send(response,200,{providers:Object.entries(pool).filter(([,entries])=>entries.length).map(([provider,entries])=>({provider,
     entries:entries.map((entry,at)=>({index:at+1,id:entry.id,label:entry.label,auth_type:entry.auth_type,source:entry.source,priority:entry.priority,last_status:entry.last_status??null,request_count:0,token_preview:`...${entry.access_token.slice(-4)}`,has_refresh:entry.auth_type==='oauth'}))}))});
   }
   // The Owner's order of a provider's root accounts and their switches (scripts/engine-pool-order.sh): the rows it
   // names first, in its order, each kept off or on; the rest after, on. The root is named, as the patch's route asks.
   const poolOrder=url.pathname.match(/^\/api\/credentials\/pool\/([^/]+)\/order$/);
   if(poolOrder&&request.method==='PUT') {
    if(!url.searchParams.get('profile')) return send(response,400,{detail:'profile is required on a multi-profile host'});
    const listed=body?.entries;
    if(!Array.isArray(listed)||!listed.every(entry=>typeof entry?.id==='string'&&typeof entry.off==='boolean')) return send(response,400,{detail:'entries must list each pool entry id once'});
    const rows=settings.defaultPool[poolOrder[1]]||[];
    for(const row of rows) { const at=listed.findIndex(entry=>entry.id===row.id); if(at<0) { delete row.place; delete row.off; } else { row.place=at; row.off=listed[at].off; } }
    rows.sort((a,b)=>(a.place??64)-(b.place??64));
    return send(response,200,{ok:true,provider:poolOrder[1],entries:rows.map(row=>({id:row.id,off:row.off===true}))});
   }
   if(url.pathname==='/api/credentials/pool/switches'&&request.method==='GET') return send(response,200,{switches:settings.switches.slice(-100)});
   // One pool entry leaves by its 1-based index (ops.py 438-488); the singleton's row takes the singleton with it. A
   // root not named is refused on an Engine serving several profiles (destructive_profile), as every Company's does.
   const poolEntry=url.pathname.match(/^\/api\/credentials\/pool\/([^/]+)\/(\d+)$/);
   if(poolEntry&&request.method==='DELETE') {
    if(!url.searchParams.get('profile')) return send(response,400,{detail:'profile is required on a multi-profile host'});
    if(scoped!=='default') return send(response,404,{detail:'No pool entry at that index'});
    const rows=settings.defaultPool[poolEntry[1]]||[];
    const at=Number(poolEntry[2])-1;
    if(at<0||at>=rows.length) return send(response,404,{detail:'No pool entry at that index'});
    const [removed]=rows.splice(at,1);
    if(removed.source==='device_code'||removed.source==='hermes_pkce') delete settings.defaultCredentials[poolEntry[1]];
    return send(response,200,{ok:true,provider:poolEntry[1],count:rows.length,cleaned:[],hints:[]});
   }
   const oauth=url.pathname.match(/^\/api\/providers\/oauth(?:\/([^/]+))?(?:\/(start|poll)(?:\/([^/]+))?)?$/);
   if(oauth) {
    if(!home) return send(response,404,{detail:`Profile '${scoped}' does not exist.`});
    const [,provider,step,session]=oauth;
    // As in the pinned release (hermes_cli/auth.py read_credential_pool, _load_provider_state), a profile with no
    // credential of its own for a provider reads the default (root) profile's, and its status says logged in.
    const credentialFor=id=>home.credentials[id]||(scoped!=='default'?settings.defaultCredentials[id]:undefined);
    // Claude's status reads the sign-in file, then the profile's ANTHROPIC_API_KEY, which it reports as logged in with
    // source env_var; it never reads the credential pool (hermes_cli/web_server_oauth.py 43-73, _anthropic_oauth_status).
    const envKey=((scoped==='default'?settings.defaultEnv:settings.profiles.get(scoped)?.env)||{}).ANTHROPIC_API_KEY;
    const anthropicStatus=()=>credentialFor('anthropic')?{logged_in:true,source:'hermes_pkce',token_preview:credentialFor('anthropic').slice(-6)}
     :envKey?{logged_in:true,source:'env_var',source_label:'ANTHROPIC_API_KEY',token_preview:envKey.slice(-6)}:{logged_in:false,source:null,token_preview:null};
    if(!provider&&request.method==='GET') return send(response,200,{providers:[
     {id:'openai-codex',name:'ChatGPT or Codex Subscription',flow:'device_code',status:{logged_in:Boolean(credentialFor('openai-codex')),token_preview:credentialFor('openai-codex')?.slice(-6)||null}},
     {id:'anthropic',name:'Anthropic Account',flow:'external',cli_command:'hermes auth add anthropic',status:anthropicStatus()}]});
    if(!['openai-codex','anthropic'].includes(provider)) return send(response,400,{detail:`Unknown provider ${provider}`});
    if(step==='start'&&request.method==='POST') {
     if(provider==='anthropic') return send(response,400,{detail:'anthropic uses an external CLI; run `hermes auth add anthropic` manually'});
     const id=randomUUID().replaceAll('-','');
     settings.signInSessions.set(id,{provider,profile:scoped,status:'pending'});
     return send(response,200,{session_id:id,flow:'device_code',user_code:'ABCD-1234',verification_url:'https://auth.provider.test/codex/device',expires_in:900,poll_interval:5});
    }
    if(step==='poll'&&request.method==='GET') {
     const found=settings.signInSessions.get(session);
     if(!found) return send(response,404,{detail:'Session not found or expired'});
     if(found.profile!==scoped) return send(response,400,{detail:'OAuth session profile mismatch'});
     return send(response,200,{session_id:session,status:found.status,error_message:found.status==='error'?'secret detail':null});
    }
    // clear_provider_auth clears the scoped profile's own store only, and nothing there is a 409 (oauth.py 774-815).
    if(!step&&request.method==='DELETE') {
     // A Claude status read from a key is refused before anything is cleared (oauth.py 659-672, 775-785); otherwise the
     // sign-in file and the provider's whole pool section in the scoped store go (clear_provider_auth).
     if(provider==='anthropic'&&anthropicStatus().source==='env_var') return send(response,400,{detail:'Anthropic Account cannot be disconnected automatically. Remove the API key from Settings → Keys instead.'});
     // The provider's kept state goes too, and with it the word that its first sign-in was refused (`lostSignIns`).
     if(scoped==='default'&&(settings.defaultPool[provider]?.length||settings.lostSignIns.has(provider))) { settings.lostSignIns.delete(provider); delete settings.defaultPool[provider]; delete home.credentials[provider]; return send(response,200,{ok:true,provider}); }
     if(!home.credentials[provider]) return send(response,409,{detail:`No stored credentials were removed for ${provider==='anthropic'?'Anthropic Account':'ChatGPT or Codex Subscription'}.`});
     delete home.credentials[provider]; return send(response,200,{ok:true,provider});
    }
   }
   // A profile's Routines (#31, hermes_cli/web_routers/cron.py 735-806): every route takes ?profile=, and a job's own
   // routes act on whichever profile holds it, the hint only preferred, as the pinned release does.
   if(url.pathname==='/api/cron/jobs'&&request.method==='GET') {
    const named=url.searchParams.get('profile')||'all';
    if(named!=='all'&&!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    return send(response,200,named==='all'?[...settings.cron].flatMap(([name,jobs])=>jobs.map(job=>annotated(job,name))):cronStore(named).map(job=>annotated(job,named)));
   }
   if(url.pathname==='/api/cron/jobs'&&request.method==='POST') {
    const named=url.searchParams.get('profile')||'default';
    if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    if(typeof body?.schedule!=='string') return send(response,422,{detail:'schedule'});
    if(!String(body.prompt||'').trim()) return send(response,400,{detail:'A prompt, skill or script is required.'});
    let job; try { job=cronJob({name:body.name,prompt:body.prompt,schedule:body.schedule,timezone:body.timezone,paused:body.paused===true,catchUp:body.catch_up??null,deliver:settings.cronDropDeliver?'local':typeof body.deliver==='string'&&body.deliver.trim()?body.deliver.trim():'local'}); } catch(failure) { return send(response,400,{detail:failure.message}); }
    cronStore(named).push(job);
    // A create whose answer is lost after the job was made (loseCronCreates of them): the connection closes unanswered.
    if(settings.loseCronCreates>0) { settings.loseCronCreates--; request.socket.destroy(); return; }
    return send(response,200,annotated(job,named));
   }
   // Where a job may deliver (#3707, web_routers/cron.py get_cron_delivery_targets): the connected platforms, then one Bot
   // Chat per profile.
   if(url.pathname==='/api/cron/delivery-targets'&&request.method==='GET') {
    const named=url.searchParams.get('profile');
    if(named&&!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    return send(response,200,{targets:[...settings.cronTargets,...[...settings.profiles.keys()].map(name=>({id:`bot-chat:${name}`,name:`Bot Chat (${name})`,home_target_set:true,home_env_var:null}))]});
   }
   // The blueprints (#3707, web_routers/cron.py list_cron_blueprints and instantiate_blueprint; cron/blueprint_catalog.py):
   // three of the built-ins, filled as fill_blueprint does.
   if(url.pathname==='/api/cron/blueprints'&&request.method==='GET') {
    const named=url.searchParams.get('profile');
    if(named&&!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    return send(response,200,{blueprints:cronBlueprints.map(({prompt,...entry})=>({...entry,tags:[],source:'builtin',plugin:null,scheduleHuman:entry.schedule,command:`/blueprint ${entry.key}`,appUrl:`hermes://blueprint/${entry.key}`}))});
   }
   if(url.pathname==='/api/cron/blueprints/instantiate'&&request.method==='POST') {
    const named=url.searchParams.get('profile')||'default';
    if(!profileOf(named)) return send(response,404,{detail:`Profile '${named}' does not exist.`});
    const blueprint=cronBlueprints.find(each=>each.key===body?.blueprint);
    if(!blueprint) return send(response,404,{detail:`Unknown blueprint: ${body?.blueprint}`});
    const filled=fillBlueprint(blueprint,body?.values??{});
    if(filled.error) return send(response,422,{detail:filled.error});
    let job; try { job=cronJob({name:blueprint.title,prompt:filled.prompt,schedule:filled.schedule,deliver:filled.deliver}); } catch(failure) { return send(response,400,{detail:failure.message}); }
    cronStore(named).push(job);
    return send(response,200,annotated(job,named));
   }
   const cronPath=url.pathname.match(/^\/api\/cron\/jobs\/([^/]+)(?:\/(pause|resume|trigger|cancel|runs))?$/);
   if(cronPath) {
    const owner=cronOwner(decodeURIComponent(cronPath[1]),url.searchParams.get('profile'));
    if(!owner) return send(response,404,{detail:'Job not found'});
    const jobs=cronStore(owner); const job=jobs.find(found=>found.id===decodeURIComponent(cronPath[1]));
    if(!cronPath[2]&&request.method==='GET') return send(response,200,annotated(job,owner));
    if(cronPath[2]==='runs'&&request.method==='GET') {
     // A run history answered 200 in a shape it never has (`cronRunsMalformed`, #1356).
     if(settings.cronRunsMalformed) return send(response,200,{runs:'unreadable'});
     const limit=Math.max(1,Math.min(Number(url.searchParams.get('limit')??20),100));
     const runs=cronRuns(owner,job.id).slice(0,Math.min(limit,settings.cronRunsAtMost));
     return send(response,200,{runs,limit});
    }
    if(!cronPath[2]&&request.method==='DELETE') { jobs.splice(jobs.indexOf(job),1); return send(response,200,{ok:true}); }
    if(!cronPath[2]&&request.method==='PUT') {
     const updates=body?.updates; if(!updates||typeof updates!=='object') return send(response,422,{detail:'updates'});
     let parsedSchedule=null;
     if('schedule' in updates) { try { parsedSchedule=parseCron(updates.schedule); } catch(failure) { return send(response,400,{detail:failure.message}); } if(!parsedSchedule) return send(response,400,{detail:`Invalid schedule '${updates.schedule}'`}); }
     // A finished job takes no new time (cron/jobs.py _reject_terminal_activation).
     if(parsedSchedule&&job.state==='completed') return send(response,400,{detail:'Cannot activate a completed job; use `cron resume --run-now` or `--at` for a one-shot'});
     // How it runs beyond its schedule (#3707, cron/jobs.py _UPDATE_FIELD_NORMALIZERS, validate_schedule_knobs and
     // web_routers/cron.py _validate_dashboard_cron_context_from), each checked before anything is written.
     const efforts=['none','minimal','low','medium','high','xhigh','max','ultra'];
     const kind=(parsedSchedule??job.schedule)?.kind;
     if('reasoning_effort' in updates&&updates.reasoning_effort!==null&&!efforts.includes(String(updates.reasoning_effort).toLowerCase())) return send(response,400,{detail:`Unknown reasoning effort '${updates.reasoning_effort}'`});
     if('grace_minutes' in updates&&updates.grace_minutes!==null) {
      if(!Number.isInteger(updates.grace_minutes)||updates.grace_minutes<0||updates.grace_minutes>1440) return send(response,400,{detail:'grace_minutes must be a whole number of minutes from 0 to 1440'});
      if(kind!=='cron') return send(response,400,{detail:`grace_minutes only applies to cron schedules (a fixed wall clock that can be missed); this job's schedule kind is '${kind}'.`});
     }
     if('catch_up' in updates&&updates.catch_up!==null&&typeof updates.catch_up!=='boolean') return send(response,400,{detail:'catch_up must be true, false, or null (use the default).'});
     if('enabled_toolsets' in updates&&updates.enabled_toolsets!==null&&!Array.isArray(updates.enabled_toolsets)) return send(response,400,{detail:'enabled_toolsets must be a list of toolset names (or [] for none).'});
     if('context_from' in updates&&(updates.context_from??[]).some(other=>!cronStore(owner).some(each=>each.id===other))) return send(response,400,{detail:'context_from names a job this profile does not have'});
     if('repeat' in updates&&updates.repeat!=='forever'&&updates.repeat!==null&&!(Number.isInteger(updates.repeat)&&updates.repeat>0)) return send(response,400,{detail:'repeat must be a positive whole number or forever'});
     if(parsedSchedule) {
      // A schedule that flips between one-time and repeating takes the repeat that kind has (_rederive_repeat_for_schedule_change).
      if(!('repeat' in updates)&&parsedSchedule.kind!==job.schedule?.kind) {
       if(parsedSchedule.kind==='once'&&job.repeat?.times==null) job.repeat={...job.repeat,times:1};
       else if(parsedSchedule.kind!=='once'&&job.schedule?.kind==='once'&&job.repeat?.times===1) job.repeat={...job.repeat,times:null};
      }
      job.schedule=parsedSchedule; job.schedule_display=parsedSchedule.display;
      if(job.state!=='paused') job.next_run_at=parsedSchedule.kind==='once'?parsedSchedule.run_at:nextRun();
     }
     // A job's own model, provider and Skills (#1258, docs/engine-probes/routines.md): any is kept as written, none is
     // checked; a blank model or provider is none, and a job left with no text and no Skill is refused.
     const skills=Array.isArray(updates.skills)?updates.skills.map(String):job.skills;
     const prompt=typeof updates.prompt==='string'?updates.prompt:job.prompt;
     if(('prompt' in updates||'skills' in updates)&&!String(prompt).trim()&&!skills.length) return send(response,400,{detail:'agent cron jobs require a prompt, skill, or script'});
     const was={...job};
     for(const key of ['name','prompt','timezone']) if(typeof updates[key]==='string') job[key]=updates[key];
     for(const key of ['model','provider']) if(key in updates) job[key]=typeof updates[key]==='string'&&updates[key].trim()?updates[key].trim():null;
     if('skills' in updates) { job.skills=skills; job.skill=skills[0]??null; }
     if('repeat' in updates) job.repeat={times:updates.repeat==='forever'?null:updates.repeat,completed:job.repeat?.completed??0};
     for(const key of ['grace_minutes','catch_up','context_from']) if(key in updates) job[key]=updates[key];
     if('reasoning_effort' in updates) job.reasoning_effort=updates.reasoning_effort===null||!String(updates.reasoning_effort).trim()?null:String(updates.reasoning_effort).toLowerCase();
     if('enabled_toolsets' in updates) job.enabled_toolsets=updates.enabled_toolsets===null?null:updates.enabled_toolsets.map(String).map(each=>each.trim()).filter(Boolean);
     for(const key of ['failure_deliver','monitor_url']) if(key in updates) job[key]=typeof updates[key]==='string'&&updates[key].trim()?updates[key].trim():null;
     for(const key of settings.cronDrops) if(key in updates) { job[key]=was[key]; if(key==='skills') job.skill=was.skill; }
     // An edit whose answer is lost after the job was changed (loseCronEdits of them): the connection closes unanswered.
     if(settings.loseCronEdits>0) { settings.loseCronEdits--; request.socket.destroy(); return; }
     // Where the job sends its result (_normalize_dashboard_cron_updates): an empty one is `local`.
     if('deliver' in updates) job.deliver=typeof updates.deliver==='string'&&updates.deliver.trim()?updates.deliver.trim():'local';
     return send(response,200,annotated(job,owner));
    }
    if(request.method==='POST'&&cronPath[2]==='pause') { Object.assign(job,{enabled:false,state:'paused',paused_at:new Date().toISOString(),next_run_at:null}); return send(response,200,annotated(job,owner)); }
    if(request.method==='POST'&&cronPath[2]==='resume') { Object.assign(job,{enabled:true,state:'scheduled',paused_at:null,paused_reason:null,next_run_at:nextRun()}); return send(response,200,annotated(job,owner)); }
    // Stops the run that is going (web_routers/cron.py _cancel_cron_job_sync): its session ends `cancelled`, the schedule
    // stays; nothing going answers `cancelled: false`.
    if(request.method==='POST'&&cronPath[2]==='cancel') {
     const live=[...settings.sessions].find(([id,found])=>found.active&&id.startsWith(`cron_${job.id}_`))?.[1];
     if(live) Object.assign(live,{active:false,ended_at:Math.max(Date.now()/1000,live.started_at+0.01),endedAs:'cancelled'});
     return send(response,200,{success:true,cancelled:Boolean(live),job_id:job.id});
    }
    // A paused job run now is resumed and claimed at once (_trigger_cron_job_sync's force).
    if(request.method==='POST'&&cronPath[2]==='trigger') {
     if(settings.silentCronTriggers>0) { settings.silentCronTriggers--; return; }
     if([...settings.sessions].some(([id,found])=>found.active&&id.startsWith(`cron_${job.id}_`))) return send(response,409,{detail:'Job is already running or was claimed by another scheduler'});
     const started=Date.now()/1000;
     // What the run used (#1258): the job's own model, else its profile's; and the Skills it loaded ahead of the prompt.
     settings.cronRunsUsed.push({id:job.id,profile:owner,prompt:job.prompt,model:job.model||settings.profiles.get(owner)?.model||null,provider:job.model?job.provider:settings.profiles.get(owner)?.provider??null,skills:[...(job.skills??[])]});
     const session={profile:owner,started_at:started,ended_at:started+0.01,active:settings.cronRunTakes>0,messages:[{role:'user',content:job.prompt,timestamp:started}]};
     settings.sessions.set(`cron_${job.id}_${Math.round(started*1000)}`,session);
     const lose=settings.loseCronTriggers>0; if(lose) settings.loseCronTriggers--;
     let ended=false; let timer;
     const end=()=>{
      if(ended) return;
      ended=true; settings.cronHeld.delete(end); clearTimeout(timer);
      if(session.endedAs==='cancelled') { if(!response.destroyed) send(response,200,annotated(job,owner)); return; }
      Object.assign(session,{active:false,ended_at:Math.max(Date.now()/1000,started+0.01),endedAs:settings.cronOutcome==='ok'?'completed':'failed'});
      // The one tool it used before it answered (#1825): a run opens with its Steps, as a chat reply's does.
      const call=`call_${Math.round(started*1000)}`;
      session.messages.push(
       {role:'assistant',content:'',tool_calls:[{id:call,type:'function',function:{name:'web_search',arguments:'{"query":"weekly leads"}'}}],finish_reason:'tool_calls',timestamp:started+1},
       {role:'tool',tool_call_id:call,content:'{"success":true,"results":[]}',timestamp:started+1.5});
      if(settings.cronOutcome==='ok') session.messages.push({role:'assistant',content:typeof settings.cronReply==='function'?settings.cronReply(job):settings.cronReply,timestamp:started+2});
      Object.assign(job,{enabled:true,state:'scheduled',paused_at:null,last_run_at:new Date(session.ended_at*1000).toISOString(),last_status:settings.cronOutcome,last_error:settings.cronOutcome==='error'?'The model did not answer.':null,next_run_at:job.next_run_at||nextRun()});
      toBotChat(job,owner);
      // The run goes on whether or not the caller still waits for its answer (run_in_threadpool).
      if(lose) request.socket.destroy(); else if(!response.destroyed) send(response,200,annotated(job,owner));
     };
     if(settings.cronRunTakes>0) { settings.cronHeld.add(end); timer=setTimeout(end,settings.cronRunTakes); return; }
     return end();
    }
   }
   // The Kanban board's routes (plugins/kanban/dashboard/plugin_api.py, mounted at /api/plugins/kanban): the boards
   // themselves (#2162) and, under ?board=, one board's workflow, Tasks, comments, files and dispatcher. The default
   // board when no board is named; an unknown or archived one is the Engine's 404. POST /boards/{slug}/switch is not
   // served: gtmworks never switches the Engine's current board, and a call here would fail the test that reads it.
   if(url.pathname==='/api/plugins/kanban/boards'&&request.method==='GET') return send(response,200,{boards:settings.kanban.list(url.searchParams.get('include_archived')==='true'),current:'default'});
   if(url.pathname==='/api/plugins/kanban/boards'&&request.method==='POST') {
    const made=settings.kanban.makeBoard(body??{});
    if(made.code!==200) return send(response,made.code,{detail:made.detail});
    return send(response,200,{board:made.board,current:'default'});
   }
   if(url.pathname==='/api/plugins/kanban/boards/import'&&request.method==='POST') {
    const path=typeof body?.archive==='string'?body.archive:'';
    const bytes=settings.boardArchives.get(path);
    if(!bytes) return send(response,404,{detail:`archive not found: ${path}`});
    const read=settings.kanban.importBoard(Buffer.from(bytes).toString('utf8'),typeof body?.slug==='string'&&body.slug?body.slug:null);
    if(read.code!==200) return send(response,read.code,{detail:read.detail});
    return send(response,200,{board:read.board,requested_board:read.requested_board,renamed:read.renamed,name:read.name,warnings:read.warnings,counts:{},current:'default'});
   }
   const boardExport=url.pathname.match(/^\/api\/plugins\/kanban\/boards\/([^/]+)\/export$/);
   if(boardExport&&request.method==='POST') {
    const slug=decodeURIComponent(boardExport[1]);
    const made=settings.kanban.exportBoard(slug);
    if(made.code!==200) return send(response,made.code,{detail:made.detail});
    const output=typeof body?.output==='string'&&body.output?body.output:`/opt/data/kanban/board-exports/${slug}-${Date.now()}.tar.gz`;
    settings.boardArchives.set(output,made.archive);
    return send(response,200,{board:slug,archive:output,size:made.archive.length,counts:made.counts});
   }
   const boardOne=url.pathname.match(/^\/api\/plugins\/kanban\/boards\/([^/]+)$/);
   if(boardOne&&request.method==='PATCH') {
    const renamed=settings.kanban.editBoard(decodeURIComponent(boardOne[1]),body??{});
    if(renamed.code!==200) return send(response,renamed.code,{detail:renamed.detail});
    return send(response,200,{board:renamed.board});
   }
   if(boardOne&&request.method==='DELETE') {
    const removed=settings.kanban.removeBoard(decodeURIComponent(boardOne[1]),url.searchParams.get('delete')==='true');
    if(removed.code!==200) return send(response,removed.code,{detail:removed.detail});
    return send(response,200,{result:removed.result,current:'default'});
   }
   // The board page's own defaults (get_config) and the Projects a board can be scoped to (list_kanban_projects), #4908.
   if(url.pathname==='/api/plugins/kanban/config'&&request.method==='GET') return send(response,200,settings.kanban.config);
   if(url.pathname==='/api/plugins/kanban/projects'&&request.method==='GET') return send(response,200,{projects:settings.kanban.projects});
   // The orchestration settings (#2163; get_orchestration_settings and set_orchestration_settings): the explicit names,
   // the two switches and what an unset name resolves to, and a write of only the fields it sends.
   if(url.pathname==='/api/plugins/kanban/orchestration') {
    const o=settings.kanban.orchestration;
    const exists=name=>name==='default'||settings.profiles.has(name);
    const resolved=name=>name&&exists(name)?name:o.active_profile||'default';
    const answer=()=>({orchestrator_profile:o.orchestrator_profile||'',default_assignee:o.default_assignee||'',
     auto_decompose:o.auto_decompose!==false,auto_promote_children:o.auto_promote_children!==false,
     resolved_orchestrator_profile:resolved(o.orchestrator_profile||''),resolved_default_assignee:resolved(o.default_assignee||''),active_profile:o.active_profile||'default'});
    if(request.method==='GET') return send(response,200,answer());
    if(request.method==='PUT') {
     for(const [key,value] of Object.entries(body&&typeof body==='object'?body:{})) {
      if(key==='orchestrator_profile'||key==='default_assignee') {
       const name=typeof value==='string'?value.trim():null;
       if(name===null||name&&!exists(name)) return send(response,400,{detail:`profile '${String(value)}' does not exist`});
       o[key]=name;
      } else if(key==='auto_decompose'||key==='auto_promote_children') {
       if(typeof value!=='boolean') return send(response,422,{detail:`${key} must be a boolean`});
       o[key]=value;
      }
     }
     settings.kanban.orchestrationWrites.push(body);
     return send(response,200,answer());
    }
   }
   // The profiles with their descriptions the orchestrator reads (#2163; list_profile_roster, update_profile_description and
   // auto_describe_profile): the root profile first, then each profile the Engine holds, the description written as a person
   // wrote it with description_auto false, and the Engine's own describer with description_auto true.
   if(url.pathname==='/api/plugins/kanban/profiles'&&request.method==='GET') {
    return send(response,200,{profiles:[{name:'default',is_default:true,model:'',provider:'',description:settings.kanban.defaultProfile.description,
     description_auto:settings.kanban.defaultProfile.description_auto!==false,skill_count:0},
     ...[...settings.profiles].map(([name,profile])=>({name,is_default:false,model:profile.model||'',provider:profile.provider||'',description:profile.description||'',
      description_auto:profile.description_auto!==false,skill_count:0}))]});
   }
   const kanbanProfile=url.pathname.match(/^\/api\/plugins\/kanban\/profiles\/([^/]+)(\/describe-auto)?$/);
   if(kanbanProfile) {
    const name=decodeURIComponent(kanbanProfile[1]);
    const profile=name==='default'?settings.kanban.defaultProfile:settings.profiles.get(name);
    if(!profile) return send(response,404,{detail:`profile '${name}' not found`});
    if(kanbanProfile[2]&&request.method==='POST') {
     const overwrite=body?.overwrite===true;
     if(profile.description&&profile.description_auto===false&&!overwrite)
      return send(response,200,{ok:false,profile:name,reason:'profile already has a user-authored description (use --overwrite to replace)',description:null});
     profile.description=`Auto-described ${name}`; profile.description_auto=true;
     return send(response,200,{ok:true,profile:name,reason:'described',description:profile.description});
    }
    if(request.method==='PATCH') {
     profile.description=typeof body?.description==='string'?body.description.trim():'';
     profile.description_auto=false;
     return send(response,200,{ok:true,profile:name,description:profile.description});
    }
   }
   // A one-use ticket for a socket upgrade, 30 seconds (dashboard_auth/routes.py api_auth_ws_ticket), which the board's
   // event socket takes as `?ticket=` (#840).
   if(url.pathname==='/api/auth/ws-ticket'&&request.method==='POST') {
    const ticket=randomUUID().replaceAll('-','');
    settings.socketTickets.set(ticket,Date.now()+30000);
    return send(response,200,{ticket,ttl_seconds:30});
   }
   const state=settings.kanban.on(url.searchParams.get('board')||'default');
   if(!state) return send(response,404,{detail:`board ${url.searchParams.get('board')} does not exist`});
   // Many Tasks of a board read whole in one answer (#4510, gtmworks-plugin/cards.py), one the board does not hold left out.
   if(url.pathname==='/api/plugins/gtmworks/cards'&&request.method==='GET') {
    if(settings.cardsGone) return send(response,404,{detail:'Not Found'});
    const asked=url.searchParams.getAll('task');
    if(!asked.length||asked.length>200) return send(response,422,{detail:[{msg:'task'}]});
    // What came of a done one is told only to who asks for so many letters of it (#5243).
    const words=Number(url.searchParams.get('words')??0); if(!(words>=0&&words<=4001)) return send(response,422,{detail:[{msg:'words'}]});
    const came=(/** @type {any} */ task)=>{ if(!words||task.status!=='done') return {}; const result=(task.result??'').trim(); return {result:result.slice(0,words),latest_summary:result?'':(task.latest_summary??'').trim().slice(0,words)}; };
    return send(response,200,{cards:Object.fromEntries(asked.flatMap(id=>{ const whole=state.detail(id); if(!whole) return [];
     return [[id,{task:{id:whole.task.id,title:whole.task.title,status:whole.task.status,assignee:whole.task.assignee??null,completed_at:whole.task.completed_at??null,...came(whole.task)},links:whole.links,link_tasks:whole.link_tasks,events:whole.events,
      runs:whole.runs.map((/** @type {any} */ run)=>Object.fromEntries(['id','profile','status','outcome','started_at','ended_at'].map(name=>[name,run[name]])))}]]; }))});
   }
   // The Tasks of a board an Agent's file may be on (#4814, gtmworks-plugin/cards.py with_files).
   if(url.pathname==='/api/plugins/gtmworks/cards-with-files'&&request.method==='GET') return send(response,200,{cards:state.tasks.map((/** @type {any} */ task)=>task.id).filter((/** @type {string} */ id)=>{
    const whole=state.detail(id);
    return whole.runs.some((/** @type {any} */ run)=>namesFile(run.summary))||whole.comments.some((/** @type {any} */ comment)=>namesFile(comment.body))
     ||whole.events.some((/** @type {any} */ event)=>['completed','review_requested'].includes(event.kind)&&event.payload?.artifacts)||whole.attachments.some((/** @type {any} */ file)=>/^(ag|co)-/.test(file.uploaded_by??''));
   })});
   if(url.pathname==='/api/plugins/kanban/workflow'&&request.method==='GET') return send(response,200,state.workflow);
   // list_active_workers: each open Run of a `running` Task (the fake's Runs carry no worker process to ask for).
   if(url.pathname==='/api/plugins/kanban/workers/active'&&request.method==='GET') {
    const workers=state.runs.flatMap((/** @type {any} */ run)=>{ const task=state.tasks.find((/** @type {any} */ found)=>found.id===run.task_id&&found.status==='running'); return task&&run.ended_at==null?[{run_id:run.id,task_id:task.id,task_status:task.status,task_assignee:task.assignee,profile:run.profile,started_at:run.started_at}]:[]; });
    return send(response,200,{workers,count:workers.length});
   }
   // A test's own: an answer with the archive that is no board, as one gtmworks cannot read.
   if(url.pathname==='/api/plugins/kanban/board'&&settings.kanban.archiveUnread&&url.searchParams.get('include_archived')==='true') return send(response,200,{});
   if(url.pathname==='/api/plugins/kanban/board'&&request.method==='GET') return send(response,200,state.board({archived:url.searchParams.get('include_archived')==='true'}));
   // A Card made (create_task: an empty title is a 400) and its Agent changed (update_task's assign_task: "" clears it,
   // and a Card running under a claim is refused 409), and one dispatcher tick asked for now (#836).
   if(url.pathname==='/api/plugins/kanban/tasks'&&request.method==='POST') {
    if(typeof body?.title!=='string'||!body.title.trim()) return send(response,400,{detail:'title is required'});
    const task=state.create(body);
    return send(response,200,{task,...settings.kanban.noDispatcher&&task.status==='ready'&&task.assignee?{warning:settings.kanban.noDispatcher}:{}});
   }
   // The bulk act (bulk_update, #2160): the same patch for every id, one result each.
   if(url.pathname==='/api/plugins/kanban/tasks/bulk'&&request.method==='POST') {
    const ids=Array.isArray(body?.ids)?body.ids.filter((/** @type {unknown} */ id)=>typeof id==='string'&&id):[];
    if(!ids.length) return send(response,400,{detail:'ids is required'});
    return send(response,200,{results:state.bulk({...body,ids})});
   }
   const kanbanTask=url.pathname.match(/^\/api\/plugins\/kanban\/tasks\/([^/]+)$/);
   // One Card whole (get_task, #835): the task, its comments, events, links and Runs.
   if(kanbanTask&&request.method==='GET') { const detail=state.detail(decodeURIComponent(kanbanTask[1]));
    return detail?send(response,200,detail):send(response,404,{detail:`task ${decodeURIComponent(kanbanTask[1])} not found`}); }
   if(kanbanTask&&request.method==='PATCH') {
    const task=state.tasks.find(found=>found.id===decodeURIComponent(kanbanTask[1]));
    if(!task) return send(response,404,{detail:`task ${kanbanTask[1]} not found`});
    state.patches.push({id:task.id,body});
    if(typeof body?.assignee==='string') {
     if(task.claim_lock&&task.status==='running') return send(response,409,{detail:`cannot reassign ${task.id}: currently running (claimed). Wait for completion or reclaim the stale lock first.`});
     if(task.assignee!==(body.assignee||null)) Object.assign(task,{consecutive_failures:0,last_failure_error:null});
     task.assignee=body.assignee||null;
     state.event(task.id,'assigned',{assignee:task.assignee});
    }
    // The status (#838, #842), then the title and body (#837; update_task's order); a refused move is the Engine's 400 or 409.
    if(typeof body?.status==='string') { const refused=state.status(task.id,body.status,body); if(refused) return send(response,refused.code,{detail:refused.detail}); }
    if(typeof body?.title==='string'||typeof body?.body==='string') {
     if(typeof body.title==='string'&&!body.title.trim()) return send(response,400,{detail:'title cannot be empty'});
     if(typeof body.title==='string') task.title=body.title.trim();
     if(typeof body.body==='string') task.body=body.body;
     state.event(task.id,'edited',null);
    }
    // An answer lost on the way (#842): the Engine made the change and the caller never hears it.
    if(state.loseAnswer?.(task.id,body)) return response.destroy();
    return send(response,200,{task});
   }
   // A Task deleted for good (delete_task, #2161): `{deleted:true, task_id}`, or 404 `task <id> not found`.
   if(kanbanTask&&request.method==='DELETE') { const id=decodeURIComponent(kanbanTask[1]);
    return state.delete(id)?send(response,200,{deleted:true,task_id:id}):send(response,404,{detail:`task ${id} not found`}); }
   if(url.pathname==='/api/plugins/kanban/links'&&request.method==='POST') { const [code,answer]=state.addLink(String(body?.parent_id??''),String(body?.child_id??'')); return send(response,code,answer); }
   if(url.pathname==='/api/plugins/kanban/links'&&request.method==='DELETE') {
    const [parent,child]=[url.searchParams.get('parent_id'),url.searchParams.get('child_id')];
    if(!parent||!child) return send(response,422,{detail:'parent_id and child_id are required'});
    return send(response,200,state.removeLink(parent,child));
   }
   // A comment under the author the caller names (add_comment: an empty body is a 400, the author `dashboard` when none)
   // and the Engine's stop for a Card's open Run (reclaim_task_endpoint: 409 when it has none), #838.
   const kanbanComment=url.pathname.match(/^\/api\/plugins\/kanban\/tasks\/([^/]+)\/comments$/);
   if(kanbanComment&&request.method==='POST') {
    const id=decodeURIComponent(kanbanComment[1]);
    if(typeof body?.body!=='string'||!body.body.trim()) return send(response,400,{detail:'body is required'});
    if(!state.tasks.some(found=>found.id===id)) return send(response,404,{detail:`task ${id} not found`});
    // A test sets `refuseComments` to see what a caller does when the line under a person's name is not taken (#2160).
    if(state.refuseComments) return send(response,503,{detail:'comments are off'});
    state.comment(id,typeof body.author==='string'&&body.author?body.author:'hermes',body.body);
    return send(response,200,{ok:true});
   }
   const kanbanReclaim=url.pathname.match(/^\/api\/plugins\/kanban\/tasks\/([^/]+)\/reclaim$/);
   if(kanbanReclaim&&request.method==='POST') {
    const id=decodeURIComponent(kanbanReclaim[1]);
    if(!state.reclaim(id,typeof body?.reason==='string'?body.reason:null)) return send(response,409,{detail:`cannot reclaim ${id}: not in a claimable state (not running, or unknown id)`});
    state.afterReclaim?.(id);
    return send(response,200,{ok:true,task_id:id});
   }
   if(url.pathname==='/api/plugins/kanban/dispatch'&&request.method==='POST') return send(response,200,state.dispatch());
   // A Card's files (#843; plugin_api.py list_task_attachments, upload_task_attachment, download_attachment): the upload is
   // a multipart form with `file` and `uploaded_by`, refused past the Engine's cap with a 413 naming it in MB.
   const cardFiles=url.pathname.match(/^\/api\/plugins\/kanban\/tasks\/([^/]+)\/attachments$/);
   if(cardFiles) {
    const id=decodeURIComponent(cardFiles[1]);
    if(!state.tasks.some(task=>task.id===id)) return send(response,404,{detail:`task ${id} not found`});
    if(request.method==='GET') return send(response,200,{attachments:state.attachments.filter(row=>row.task_id===id).map(({body:_,...row})=>row)});
    if(request.method==='POST') {
     void new Response(bytes,{headers:{'content-type':String(request.headers['content-type']||'')}}).formData().then(async form=>{
      const file=form.get('file');
      if(!file||typeof file==='string') return send(response,422,{detail:'file is required'});
      const data=new Uint8Array(await file.arrayBuffer());
      if(data.byteLength>state.attachmentLimit) return send(response,413,{detail:`attachment exceeds ${state.attachmentLimit/(1024*1024)} MB limit`});
      const by=form.get('uploaded_by');
      const {body:_,...row}=state.attach(id,{filename:file.name,body:data,content_type:file.type||null,uploaded_by:typeof by==='string'&&by?by:'hermes'});
      return send(response,200,{attachment:row});
     },()=>send(response,400,{detail:'There was an error parsing the body'}));
     return;
    }
   }
   const cardFile=url.pathname.match(/^\/api\/plugins\/kanban\/attachments\/(\d+)$/);
   if(cardFile&&request.method==='GET') {
    const row=state.attachments.find(found=>found.id===Number(cardFile[1]));
    if(!row) return send(response,404,{detail:'attachment not found'});
    response.writeHead(200,{'Content-Type':row.content_type||'application/octet-stream','Content-Disposition':`attachment; filename*=utf-8''${encodeURIComponent(row.filename)}`,'Content-Length':row.body.byteLength});
    return response.end(Buffer.from(row.body));
   }
   send(response,404,{detail:'Not Found'});
   });
 };
 // `sessionDelay` holds a session's read that long (#766), and Infinity never answers it, as a busy Engine does.
 const management=createServer((request,response)=>{
   disorderly?.answer(request,response);
   if(dashboardAnswer(settings,request,response)) return;
   // What the management listener was asked (#782), as `requests` keeps the API listener's.
   // A request the batch route made of this listener itself (#2478) is no call to the Engine: it is not held by `managedDelay`
   // or the pauses, and is recorded apart; `managedFail` still fails the path it names, as that profile's read failing.
   if(request.headers['x-fake-batched']==='1') {
   settings.batchedReads.push(request.url||'');
   noteRoute(routes,request.method||'GET',request.url||'');
   const failed=settings.managedFail?.(request.method||'GET',request.url||'',request.headers);
   if(failed) return send(response,failed,{detail:'Internal Server Error'});
   // `batchedStall` names a route that never answers, as a stalled one: the batch route gives up on it (below).
   if(settings.batchedStall?.(request.url||'')) return;
   // `batchedDelay` holds a route of the batch it names that many milliseconds, while the others land.
   const later=settings.batchedDelay?.(request.url||'');
   if(later) { setTimeout(()=>manage(request,response),later); return; }
   return manage(request,response);
   }
   settings.managed.push({method:request.method,path:request.url});
   // A Task's delete for good (#2161) is asked only by the delete route of an Administrator or a Manager: a spec of that route says so
   // with `taskDeletesAllowed`, and its delete is then no route the run's teardown fails on (tests/engine-routes.mjs).
   if(!(settings.taskDeletesAllowed&&request.method==='DELETE'&&/^\/api\/plugins\/kanban\/tasks\/[^/?]+(\?|$)/.test(request.url||''))) noteRoute(routes,request.method||'GET',request.url||'');
   // `managedFail` answers a request it names with that status (#782): one profile's read failing while the rest answer.
   // Its headers tell apart two callers of one path, the lane's own worker and the spec's own process (#1593).
   const failing=settings.managedFail?.(request.method||'GET',request.url||'',request.headers);
   if(failing) return send(response,failing,{detail:'Internal Server Error'});
   // `managedDelay` holds a request it names that many milliseconds (#791): one part of a screen slow while the rest answer.
   // A promise holds it until the test settles it (#971): held for as long as the test needs, never for a fixed time a
   // loaded machine can stretch past the caller's own deadline.
   const held=settings.managedDelay?.(request.method||'GET',request.url||'');
   if(typeof held==='object'&&held) { Promise.resolve(held).then(()=>manage(request,response),()=>manage(request,response)); return; }
   if(held) { setTimeout(()=>manage(request,response),held); return; }
   if(settings.appTestPause&&request.method==='POST'&&/^\/api\/mcp\/servers\/[^/]+\/test(\?|$)/.test(request.url||'')) {
   const probe={cancelled:false};
   for(const other of settings.appTestsOpen) { other.cancelled=true; probe.cancelled=true; }
   settings.appTestsOpen.add(probe); settings.appTestsAtOnce=Math.max(settings.appTestsAtOnce,settings.appTestsOpen.size);
   const ended=()=>{ settings.appTestsOpen.delete(probe); if(probe.cancelled) send(response,500,{detail:'Internal Server Error'}); else manage(request,response); };
   const pause=settings.appTestPause;
   if(typeof pause==='number') setTimeout(ended,pause); else Promise.resolve(pause).then(ended,ended);
   return;
   }
   if(settings.sessionDelay>0&&request.method==='GET'&&/^\/api\/(sessions\/[^/]+\/messages|plugins\/gtmworks\/session-messages?)(\?|$)/.test(request.url||'')) { if(Number.isFinite(settings.sessionDelay)) setTimeout(()=>manage(request,response),settings.sessionDelay); return; }
   // `memoryDelay` holds a memory read that long (#769), Infinity for ever; `memoryAtOnce` is the most memory reads it held at once.
   if(settings.memoryDelay>0&&request.method==='GET'&&/^\/api\/learning\/(graph|node)(\?|$)/.test(request.url||'')) {
   settings.memoryInFlight++; settings.memoryAtOnce=Math.max(settings.memoryAtOnce,settings.memoryInFlight);
   response.on('close',()=>{ settings.memoryInFlight--; });
   if(Number.isFinite(settings.memoryDelay)) setTimeout(()=>manage(request,response),settings.memoryDelay); return;
   }
   manage(request,response);
 });
 // The management listener's JSON-RPC socket (#712; tui_gateway/ws.py, methods_display.py), opened with the session
 // token as `?token=` (web_server_chat.py): newline-free JSON frames, the gateway.ready event first, and the display
 // methods the Screen uses, each naming its profile. A profile the Engine does not have is refused with 4064 before
 // the method runs; a display failure is 5300 with the Engine's English reason.
 const sockets=new WebSocketServer({noServer:true});
 // The chat on the same socket (#1462): a private Conversation's sessions, Turns and the Engine's requests.
 const chat=chatSocket(settings,{
   skillsOf:profile=>[...new Set(skillFolders(profile).flatMap(owner=>[...(settings.skills.get(owner)||new Map()).keys()]))],
   // A Skill's file and its description, as the catalogue and a Skill's run read them (#1490).
   skillContent:(profile,name)=>skillFolders(profile).map(owner=>settings.skills.get(owner)?.get(name)).find(content=>typeof content==='string')??'',
   skillDescription:(profile,name)=>/^description:\s*(.+)$/m.exec(skillFolders(profile).map(owner=>settings.skills.get(owner)?.get(name)).find(content=>typeof content==='string')??'')?.[1]?.trim()||'Skill',
   // A held Skill write approved in a chat (/skills approve, #1502): the profile's own Skill from then on (line 17.29).
   addSkill:(profile,name,content)=>{ if(!settings.skills.has(profile)) settings.skills.set(profile,new Map()); settings.skills.get(profile).set(name,content); },
   // Each profile's Bot Chat, by whose id a command run on one finds its profile (#4476).
   botChats:()=>settings.botChats,
   modelOf:profile=>profile==='default'?'default-model':profileOf(profile)?.model||'',
   hasProfile:profile=>profile==='default'||settings.profiles.has(profile),
   // A file a turn's file tool reads and writes, by the work sandbox's path (/work/<profile>/…), which the Engine's file
   // routes read at its read-only mount (/opt/data/work, as `files` holds it).
   readFile:at=>{ const held=settings.fileBytes.get(at.replace(/^\/work\//,'/opt/data/work/')); return !held?null:typeof held.body==='string'?held.body:Buffer.from(held.body).toString('utf8'); },
   writeFile:(wanted,text)=>{
   const path=wanted.replace(/^\/work\//,'/opt/data/work/');
   const cut=path.lastIndexOf('/'), name=path.slice(cut+1);
   for(let at=path.slice(0,cut);at.lastIndexOf('/')>0;at=at.slice(0,at.lastIndexOf('/'))) {
    const parent=at.slice(0,at.lastIndexOf('/')), folder=at.slice(at.lastIndexOf('/')+1);
    const held=settings.files.get(parent)??[];
    if(!held.some(entry=>entry.name===folder)) settings.files.set(parent,[...held,{name:folder,isFolder:true}]);
    if(!settings.files.has(at)) settings.files.set(at,[]);
   }
   const bytes=Buffer.from(text,'utf8');
   settings.files.set(path.slice(0,cut),[...(settings.files.get(path.slice(0,cut))??[]).filter(entry=>entry.name!==name),{name,size:bytes.length}]);
   settings.fileBytes.set(path,{body:new Uint8Array(bytes)});
   },
   // The plugin's make tool on a Turn (#1485), gated by the Owner mark on the stored session id as on a Run, where the
   // main Agent's profile has the plugin, loaded or bundled (`pluginToolOffered`).
   // The whiteboard tools (#5051) and the question left for a person (#5559), on every Agent's profile, for the person whose message this Turn answers.
   pluginTool:(name,args,{profile,stored,asked})=>isWhiteboardTool(name)?whiteboardTool(name,args??{},{address:settings.appAddress,key:settings.key,profile,turn:`${stored}:${asked?.id}`,by:askedBy({sessions:[stored],row:asked?.id,uid:asked?.message_uid,began:asked?.timestamp??0})}):name==='gtmworks_question'?questionTool(args??{},{address:settings.appAddress,key:settings.key,profile,turn:`${stored}:${asked?.id}`,by:{...askedBy({sessions:[stored],row:asked?.id,uid:asked?.message_uid,began:asked?.timestamp??0}),...(outsideAssistantOf(asked?.content)?{assistant:true}:{})}}):name==='gtmworks_make_agent'&&pluginToolOffered(settings,profile)?makeAgentAnswer(profile,stored,args??{},Date.now()/1000):name==='gtmworks_manage_webhook'&&pluginToolOffered(settings,profile)?webhookAnswer(profile,stored,args??{}):undefined,
 });
 settings.chat=chat.state;
 // The plugin's watch route (#2081): attaches to the profile's own Bot Chat as a viewer, sends the state it attached with
 // and, for a turn already running, the frames before it, then the chat's frames as they come; a call is refused.
 const teamChatWatch=(/** @type {import('ws').WebSocket} */ ws,/** @type {string} */ profile)=>{
   const refuse=(/** @type {string} */ reason)=>ws.close(4004,reason);
   if(!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(profile)) return refuse('profile');
   const bot=settings.botChats.get(profile);
   if(!bot||profile!=='default'&&!settings.profiles.has(profile)) return refuse('no_chat');
   settings.teamWatches.push({profile,chat:bot.id,at:Date.now(),socket:ws});
   let snapshot=null;
   chat.call(ws,'session.resume',{session_id:bot.id,omit_messages:true},result=>{ snapshot=result; return true; },()=>true);
   if(!snapshot) return refuse('no_chat');
   const earlier=snapshot.running&&!settings.chat.watch.trimmed(bot.id)?settings.chat.watch.frames(bot.id).filter(event=>event.seq<=snapshot.last_sequence&&[undefined,snapshot.execution_generation].includes(event.execution_generation)):[];
   ws.send(JSON.stringify({method:'event',params:{type:'watch.attached',payload:{running:snapshot.running,execution_generation:snapshot.execution_generation,last_sequence:snapshot.last_sequence,replay_epoch:snapshot.replay_epoch,prompts:snapshot.prompts,replayed:snapshot.running&&!settings.chat.watch.trimmed(bot.id),session:bot.id}}}));
   // The route sends them after the state, each on its own: `teamReplayDelay` (ms) holds them back, as a slow stream does.
   const replay=()=>{ for(const event of earlier) ws.send(JSON.stringify({method:'event',params:event})); };
   if(settings.teamReplayDelay) setTimeout(replay,settings.teamReplayDelay); else replay();
   ws.on('message',raw=>{
   let call; try { call=JSON.parse(String(raw)); } catch { return; }
   if(!call||typeof call!=='object'||Array.isArray(call)) return;
   // The route names these methods: the Stop (#2082), `interrupt` with the Turn's execution generation, run as the Engine's
   // `session.interrupt`; and the answers (#2083), `clarify` and `approve` with the prompt's id and its Turn's generation, run as
   // the session's `clarify.respond` and `approval.respond`; each on the profile's own Bot Chat, whatever session a caller
   // names. Every other is refused.
   (call.method==='control'?settings.teamControls:call.method==='subagents'||call.method==='stop_subagent'?settings.teamSubagentCalls:settings.teamCalls).push({profile,method:call.method,params:call.params});
   const named={interrupt:'session.interrupt',clarify:'clarify.respond',approve:'approval.respond',connection:'connection.respond'}[/** @type {'interrupt'} */(call.method)];
   // A command or a Skill (#4476), by its name and its words alone: the Engine's `command.dispatch` on the same chat. An
   // Engine whose plugin is of an earlier release has no such method (`noTeamCommands`).
   if(call.method==='command'&&!settings.noTeamCommands) {
    const {name,arg='',...more}=call.params??{};
    const wrong=Object.keys(more).length?'params':typeof name!=='string'||!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(name)?'name':typeof arg!=='string'?'arg':null;
    if(wrong) { ws.send(JSON.stringify({id:call.id,error:{code:4004,message:wrong}})); return; }
    (settings.teamCallGate??Promise.resolve()).then(()=>setTimeout(()=>chat.call(ws,'command.dispatch',{session_id:bot.id,name,arg},
     result=>{ ws.send(JSON.stringify({id:call.id,result})); return true; },(code,message)=>{ ws.send(JSON.stringify({id:call.id,error:{code,message}})); return true; }),settings.teamCallDelay??0));
    return;
   }
   // The goal and the loop of the chat (#5069), read or acted on by one of six acts, as the plugin takes them.
   if(call.method==='control'&&!settings.noTeamControl&&!settings.noTeamCommands) {
    const params=call.params??{}; const {action,created_at:seen,...more}=params;
    const wrong=Object.keys(more).length?'params':Object.hasOwn(params,'action')&&!['goal.pause','goal.resume','goal.clear','loop.pause','loop.resume','loop.stop'].includes(action)?'action':null;
    if(wrong) { ws.send(JSON.stringify({id:call.id,error:{code:4004,message:wrong}})); return; }
    if(seen!==undefined&&settings.chat.team.control(bot.id)[action.split('.')[0]]?.created_at!==seen) { ws.send(JSON.stringify({id:call.id,error:{code:4004,message:'replaced'}})); return; }
    (settings.teamCallGate??Promise.resolve()).then(()=>setTimeout(()=>chat.call(ws,action?'session.control':'session.control.read',{session_id:bot.id,...(action?{action}:{})},
     // `teamAnswerGate`: an answer made and still on its way, which a change told since overtakes.
     result=>{ const said=JSON.stringify({id:call.id,result:{control:result.control}}); if(settings.teamAnswerGate) void settings.teamAnswerGate.then(()=>ws.send(said)); else ws.send(said); return true; },(code,message)=>{ ws.send(JSON.stringify({id:call.id,error:{code,message}})); return true; }),settings.teamCallDelay??0));
    return;
   }
   // What a person gave in the box for a sign-in or a code (#5402): the request's id and the value, which no answer repeats. The
   // fake keeps the call without it.
   if(call.method==='sign_in'&&!settings.noTeamCommands) {
    settings.teamCalls.at(-1).params={request_id:call.params?.request_id};
    chat.state.watch.signIn(bot.id,String(call.params?.request_id),String(call.params?.value??'')); ws.send(JSON.stringify({id:call.id,result:{sent:true}})); return;
    }
   // The sub-agents working on the chat, and one stopped (#5412), as the plugin takes them; a plugin of an earlier release
   // names neither (`noTeamSubagents`).
   if((call.method==='subagents'||call.method==='stop_subagent')&&!settings.noTeamSubagents&&!settings.noTeamCommands) {
    const {subagent_id,...more}=call.params??{};
    const stop=call.method==='stop_subagent';
    if(Object.keys(more).length||(stop?typeof subagent_id!=='string':subagent_id!==undefined)) { ws.send(JSON.stringify({id:call.id,error:{code:4004,message:stop?'subagent':'params'}})); return; }
    chat.call(ws,stop?'subagent.interrupt':'subagent.list',{session_id:bot.id,...(stop?{subagent_id}:{})},
     result=>{ ws.send(JSON.stringify({id:call.id,result:stop?{found:result.found===true}:{subagents:result.subagents.map((/** @type {any} */ row)=>Object.fromEntries(['subagent_id','goal','started_at','tool_count','last_tool'].map(key=>[key,row[key]])))}})); return true; },
     (code,message)=>{ ws.send(JSON.stringify({id:call.id,error:{code,message}})); return true; });
    return;
   }
   if(!Object.hasOwn({interrupt:1,clarify:1,approve:1,connection:1},call.method)) { ws.send(JSON.stringify({id:call.id,error:{code:4004,message:'method_not_named'}})); return; }
   // The box that connects an App is closed by its own id, with the Engine's Continue and nothing else (#4561).
   if(call.method==='connection') {
    chat.call(ws,named,{session_id:bot.id,owner:{type:'session',session_id:bot.id},op_id:String(call.params?.op_id??''),result:{settled_by:'continue'}},
     result=>{ ws.send(JSON.stringify({id:call.id,result})); return true; },(code,message)=>{ ws.send(JSON.stringify({id:call.id,error:{code,message}})); return true; });
    return;
   }
   const generation=call.params?.execution_generation;
   if(!Number.isSafeInteger(generation)||generation<0) { ws.send(JSON.stringify({id:call.id,error:{code:4004,message:'generation'}})); return; }
   const drop=call.method==='interrupt'?settings.teamStopDrops.shift():undefined;
   if(drop) {
    ws.terminate();
    if(drop==='taken') chat.call(ws,named,{session_id:bot.id,execution_generation:generation},()=>true,()=>true);
    return;
   }
   const answer=call.method==='interrupt'?{}:{prompt_id:String(call.params?.prompt_id??''),...(call.method==='clarify'?{answer:String(call.params?.answer??'')}:{choice:String(call.params?.choice??'')})};
   // A test makes the Engine slow to answer, as a loaded one is (the watch is held until it does): by a time, or until a test
   // lets the call through (`teamCallGate`, a promise taken as the call comes).
   // No Turn of a goal or a loop begins behind a Stop (#5069): the loop is paused before it and what still stands after it.
   const stops=call.method==='interrupt'; const after=()=>{ if(stops) chat.state.teamShelf.hold(bot.id,['loop','goal']); };
   const gate=settings.teamCallGate??Promise.resolve();
   gate.then(()=>setTimeout(()=>{ if(stops) chat.state.teamShelf.hold(bot.id,['loop']); return chat.call(ws,named,{session_id:bot.id,execution_generation:generation,...answer,...(stops?{hold_queue:false}:{})},
    result=>{ after(); ws.send(JSON.stringify({id:call.id,result})); return true; },
    (code,message)=>{ after(); ws.send(JSON.stringify({id:call.id,error:{code,message}})); return true; }); },settings.teamCallDelay??0));
   });
 };
 management.on('upgrade',(request,socket,head)=>{
   const url=new URL(request.url||'/','http://management');
   // The dashboard's sockets (#869, #870), each opened with a ticket POST /api/auth/ws-ticket minted, used once. The
   // board's event stream is the Engine's one (boardEvents), whether the dashboard's gate or gtmworks's own board asks.
   const viaGate=request.headers['x-forwarded-prefix']!==undefined;
   const dashboardSocket=(/** @type {import('ws').WebSocket} */ ws)=>{
   const live=Object.assign(ws,{path:url.pathname});
   settings.dashboardSockets.add(live); ws.on('close',()=>settings.dashboardSockets.delete(live));
   };
   if(viaGate&&['/api/ws','/api/pty','/api/plugins/kanban/events'].includes(url.pathname)) settings.dashboardRequests.push({method:'GET',path:request.url||'/',authorization:request.headers.authorization,cookie:request.headers.cookie,prefix:String(request.headers['x-forwarded-prefix']??''),extensions:request.headers['sec-websocket-extensions']});
   if(['/api/ws','/api/pty'].includes(url.pathname)&&url.searchParams.has('ticket')) {
   const ticket=url.searchParams.get('ticket')??''; const expires=settings.socketTickets.get(ticket); settings.socketTickets.delete(ticket);
   if(!expires||expires<Date.now()) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
   sockets.handleUpgrade(request,socket,head,ws=>{
    dashboardSocket(ws);
    if(url.pathname==='/api/ws') ws.send(JSON.stringify({type:'gateway.ready'}));
    else ws.send('\x1b[1mHermes\x1b[0m > ');
   });
   return;
   }
   if(url.pathname==='/api/display/ws') { sockets.handleUpgrade(request,socket,head,ws=>displayStream(ws,url.searchParams.get('display_ticket')??'')); return; }
   if(url.pathname==='/api/plugins/kanban/events') { boardEvents(request,socket,head,url,viaGate?dashboardSocket:null); return; }
   // gtmworks's plugin route that watches an Agent's Team chat (#2081, lib/engine/gtmworks-plugin/team_watch.py): the key is
   // checked before the socket is accepted, the chat is the profile's own Bot Chat, and a call from the caller is refused.
   if(url.pathname==='/api/plugins/gtmworks/team-chat-watch') {
   // A route the plugin lacks is refused at the handshake (#4491).
   if(lacksRoute(settings,'GET','/team-chat-watch')) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
   if(url.searchParams.get('token')!==settings.key) { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
   if(settings.chatRefused) { socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); return; }
   sockets.handleUpgrade(request,socket,head,ws=>teamChatWatch(ws,url.searchParams.get('profile')??''));
   return;
   }
   if(url.pathname!=='/api/ws'||url.searchParams.get('token')!==settings.key) { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
   // A test stops the chat socket's side of the listener (#1473: a Conversation opens with no socket to hold).
   if(settings.chatRefused) { socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); return; }
   sockets.handleUpgrade(request,socket,head,ws=>{
    settings.screenSockets+=1;
   disorderly?.socket(ws);
   chat.opened(ws);
   // The Engine lets the wake listener go when the connection that armed it goes.
   ws.on('close',()=>{ if(settings.wake.owner===ws) settings.wake.owner=null; });
   // The viewer ids display.observe minted on this connection: acquire and release take only those (methods_display.py
   // _foreign_viewer_id), so an id read off the wire or minted for another connection is refused.
   const minted=new Set();
   // `replay_epoch` names this Engine process's numbering of events (tui_gateway/entry.py, event_replay.py): a client
   // that comes back to a new one knows the Engine restarted.
   ws.send(JSON.stringify({jsonrpc:'2.0',method:'event',params:{type:'gateway.ready',payload:{heartbeat:true,replay_epoch:chat.state.epoch}}}));
   ws.on('message',async raw=>{
    let call; try { call=JSON.parse(String(raw)); } catch { return; }
    // The client's answer to one of the Engine's own requests (an approval, a clarify; #1462).
    if(chat.answered(call,ws)) return;
    const params=call?.params&&typeof call.params==='object'?call.params:{};
    settings.screenCalls.push({method:call.method,params,token:url.searchParams.get('token')});
    const ok=result=>ws.send(JSON.stringify({jsonrpc:'2.0',id:call.id,result}));
    const fail=(code,message)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:call.id,error:{code,message}}));
    // The Engine's own chat (#1462, docs/engine-probes/conversation-socket.md): fake-hermes-socket.mjs.
    if(await chat.call(ws,call.method,params,ok,fail)) return;
    // The Desktop's Bots editor calls (#1027; tui_gateway/methods_profiles.py): profiles.configure merges the marking
    // into the profile's ui_meta, and profiles.list names the profile's one Bot Chat as its canonical session.
    if(call.method==='profiles.list') {
     const row=(/** @type {string} */ name,/** @type {any} */ profile)=>({name,path:name==='default'?'/opt/data':`/opt/data/profiles/${name}`,
      display_name:profile?.display_name??null,description:profile?.description??'',ui_meta:settings.botMarks.get(name)??{},
      canonical_session:settings.botChats.has(name)?{id:settings.botChats.get(name).id,title:settings.botChats.get(name).title}:null});
     return ok({profiles:[row('default',null),...[...settings.profiles].map(([name,profile])=>row(name,profile))],bot_mode_protocol:true});
    }
    if(call.method==='profiles.configure') {
     const target=typeof params.name==='string'?params.name:'';
     if(target!=='default'&&!settings.profiles.has(target)) return fail(4064,`Profile '${target}' does not exist.`);
     const mark=settings.botMarks.get(target)??{};
     const ui=params.ui_meta&&typeof params.ui_meta==='object'&&!Array.isArray(params.ui_meta)?params.ui_meta:null;
     if(ui) for(const [key,value] of Object.entries(ui)) { if(value===null) delete mark[key]; else mark[key]=value; }
     settings.botMarks.set(target,mark);
     if(typeof params.description==='string'&&settings.profiles.has(target)) settings.profiles.get(target).description=params.description;
     return ok({ok:true,name:target,applied:{ui_meta:!!ui},ui_meta:mark,revisions:Object.fromEntries(Object.keys(mark).map(key=>[key,1]))});
    }
    // The wake word's listener (#1506): not profile-scoped, as the pinned Engine's.
    if(call.method.startsWith('wake.')) {
     const wake=settings.wake; const owns=wake.owner===ws;
     if(call.method==='wake.start') {
      if(!wake.available) return ok({started:false,reason:'unavailable',hint:'Wake word needs speech-to-text configured',capture:'client'});
      if(wake.owner&&!owns&&wake.owner.readyState===wake.owner.OPEN) return ok({started:false,reason:'owned',owner_surface:'gui'});
      wake.owner=ws; wake.paused=false; wake.starts+=1; if(params.persist===true) wake.enabled=true;
      return ok({started:true,phrase:wake.phrase,provider:'openwakeword',owner_surface:'gui',enabled_persisted:params.persist===true,capture:'client',sample_rate:16000,frame_length:1280});
     }
     if(call.method==='wake.feed') {
      if(!owns) return ok({fed:false,reason:'not_owner'});
      wake.fed.push(Buffer.from(String(params.pcm??''),'base64').length);
      return ok({fed:true,reason:null});
     }
     if(call.method==='wake.resume') { if(owns) wake.paused=false; return ok({resumed:owns,reason:owns?null:'not_owner'}); }
     if(call.method==='wake.stop') { if(owns) { wake.owner=null; wake.stops+=1; } const persisted=params.persist===true&&wake.enabled; if(persisted) wake.enabled=false; return ok({stopped:owns,reason:owns?null:'not_owner',disabled_persisted:persisted}); }
     return fail(-32601,`unknown method: ${call.method}`);
    }
    const name=typeof params.profile==='string'?params.profile:'';
    // Every profile's vault is the Company's (ADR 0098), the root profile's too.
    if(call.method.startsWith('vault.')&&(name==='default'||settings.profiles.has(name))) return vaultCall(settings.chat.vault,call.method,params,ok,fail,()=>ws.close());
    if(!settings.profiles.has(name)) return fail(4064,`Profile '${name}' does not exist.`);
    const screen=settings.screens.get(name)??{}; settings.screens.set(name,screen);
    const status=()=>({profile:name,supported:screen.supported!==false,installed:!screen.missing?.length,missing:screen.missing??[],running:screen.running===true,pid:null,
     display:screen.running?':20':null,socket:null,geometry:'1440x900',install_command:null,browser:null,blocker:screen.missing?.length?`missing: ${screen.missing.join(', ')}`:null,
     memory_available_mb:null,memory_limit_mb:null,placement:'terminal:ssh',image_switch:null,
     lease:lease(),profile_key:`/opt/data/profiles/${name}`});
    // The lease as the Engine shows it (tools/bot_desktop/lease.py public_view): the holder's viewer id only as its hash.
    function lease() { return {holder:screen.holder??'agent',viewer_id:null,viewer_hash:screen.holder==='human'?viewerHash(screen.viewer??'0123456789ab'):null,since:0,epoch:0,reason:null}; }
    const foreign=()=>{ if(minted.has(String(params.viewer_id??''))) return false; fail(5300,'viewer_id was not minted for this connection; call display.observe first'); return true; };
    if(call.method==='display.status') return ok(status());
    if(call.method==='display.start') {
     if(settings.screenStartDelay) await new Promise(resolve=>setTimeout(resolve,settings.screenStartDelay));
     if(screen.missing?.length) return fail(5300,`bot desktop needs ${screen.missing.join(', ')} in the sandbox`);
     if([...settings.screens].some(([other,held])=>other!==name&&held.running)) return fail(5300,'sandbox desktop did not publish its display within 20s:\nXvnc exited during startup');
     screen.running=true;
     return ok(status());
    }
    if(call.method==='display.thumbnail') {
     if(screen.holder==='human') return ok({data_url:null,suppressed:'human_has_control'});
     if(!screen.running) return ok({data_url:null});
     return ok({data_url:settings.screenPictureUrl??`data:image/jpeg;base64,${screenFrame(++settings.screenGrabs).toString('base64')}`});
    }
    if(call.method==='display.observe') {
     if(!screen.running) return fail(5300,'this profile\'s Bot Desktop is not running; call display.start first');
     const viewer=randomUUID().replaceAll('-',''); minted.add(viewer);
     const ticket=randomUUID();
     settings.screenTickets.set(ticket,{profile:name,viewer,expires:Date.now()+30000});
     return ok({ticket,path:'/api/display/ws',viewer_id:viewer,...status()});
    }
    // Last writer wins (lease.acquire): the Engine itself never refuses a take while another viewer holds.
    if(call.method==='display.lease.acquire') {
     if(foreign()) return;
     screen.holder='human'; screen.viewer=String(params.viewer_id);
     return ok({lease:lease()});
    }
    // A release by a viewer that does not hold is ignored; one with no viewer and `force` releases whoever holds.
    if(call.method==='display.lease.release') {
     if(params.viewer_id===undefined||params.viewer_id===null) {
      if(screen.holder==='human'&&!params.force) return fail(5300,'viewer_id required to release another viewer\'s lease (or pass force: true)');
      screen.holder='agent'; screen.viewer=null; return ok({lease:lease()});
     }
     if(foreign()) return;
     if(screen.holder==='human'&&screen.viewer===params.viewer_id) { screen.holder='agent'; screen.viewer=null; }
     return ok({lease:lease()});
    }
    fail(-32601,`unknown method: ${call.method}`);
   });
   });
 });
 // The board's event stream (plugins/kanban/dashboard/plugin_api.py stream_events): opened with a one-use ticket of
 // POST /api/auth/ws-ticket, refused otherwise (the gate closes before accepting, which the client reads as a refused
 // upgrade). It starts at `since`, or at the board's tail when none is sent, and every 300 ms sends the rows after its
 // cursor, at most 200, as {events, cursor}; messages from the client are ignored.
 /** @param {((ws:import('ws').WebSocket)=>void)|null} [opened] a socket the dashboard's gate opened is kept with the dashboard's */
 function boardEvents(request,socket,head,url,opened=null) {
   const ticket=url.searchParams.get('ticket')??''; const expires=settings.socketTickets.get(ticket); settings.socketTickets.delete(ticket);
   // A stream refused while it is cut is counted (#2753): a test waits for the server's next try, not for a time.
   if(settings.kanbanStreamDown) { settings.kanbanRefused++; socket.destroy(); return; }
   if(!expires||expires<Date.now()) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
   sockets.handleUpgrade(request,socket,head,ws=>{
   opened?.(ws);
   settings.kanbanSockets.push(url.pathname+url.search); settings.kanbanStreams++;
   const board=settings.kanban.on(url.searchParams.get('board')||'default')??settings.kanban;
   const since=url.searchParams.get('since');
   let cursor=since!==null&&/^\d+$/.test(since)?Number(since):board.next.event;
   const tail=setInterval(()=>{
    if(settings.kanbanStreamDown) { ws.terminate(); return; }
    const rows=board.events.filter(row=>row.id>cursor).slice(0,200);
    if(rows.length) { cursor=rows[rows.length-1].id; ws.send(JSON.stringify({events:rows,cursor})); }
   },300);
   ws.on('close',()=>{ clearInterval(tail); settings.kanbanStreams--; });
   });
 }
 // The live stream of a Screen (hermes_cli/web_routers/display.py): accepted, then closed with 4401 unless it brings a
 // ticket display.observe minted, unused and under 30 seconds old; with one, raw RFB 3.8 as binary frames from a Screen
 // of 64 by 40 with no password, which answers each full request with one plain picture. Keyboard and pointer messages
 // reach the Screen only from the viewer that holds its lease; the stream also ends when its Screen stops. The clipboard is
 // Xvnc's extended one (measured on the pinned sandbox, #5401): the Screen says it takes text, the viewer says it has some,
 // and the Screen then asks for it; nothing copied on the Screen is sent (-SendCutText=0). One entry of screenInputs is made
 // as the text is announced, and holds the text once it came.
 function displayStream(ws,ticket) {
   const held=settings.screenTickets.get(ticket); settings.screenTickets.delete(ticket);
   if(!held||held.expires<Date.now()) { ws.close(4401,'display ticket missing, expired or used'); return; }
   // Read afresh each time: a test may put a new state in place for the profile.
   const screen=()=>settings.screens.get(held.profile)??{};
   if(!screen().running) { ws.close(4001,'Bot Desktop is not running'); return; }
   settings.screenStreams++;
   // The stream ends with its Screen: the Engine's bridge reads the end of Xvnc's socket and closes the viewer's.
   const watch=setInterval(()=>{ if(!screen().running) ws.close(4001,'Bot Desktop is not running'); },200);
   ws.on('close',()=>{ settings.screenStreams--; clearInterval(watch); });
   const width=64, height=40;
   let stage='version', buffer=Buffer.alloc(0);
   const u16=n=>{ const b=Buffer.alloc(2); b.writeUInt16BE(n); return b; }; const u32=n=>{ const b=Buffer.alloc(4); b.writeUInt32BE(n>>>0); return b; };
   const i32=n=>{ const b=Buffer.alloc(4); b.writeInt32BE(n); return b; };
   const cut={text:1,caps:1<<24,request:1<<25,peek:1<<26,notify:1<<27,provide:1<<28};
   ws.send(Buffer.from('RFB 003.008\n'));
   const allowed=()=>screen().holder==='human'&&screen().viewer===held.viewer;
   const lengths={0:20,3:10,4:8,5:6};
   ws.on('message',(data,binary)=>{
   if(!binary) { ws.close(1003,'RFB is binary'); return; }
   buffer=Buffer.concat([buffer,Buffer.from(/** @type {Buffer} */(data))]);
   for(;;) {
    if(stage==='version') { if(buffer.length<12) return; buffer=buffer.subarray(12); stage='security'; ws.send(Buffer.from([1,1])); continue; }
    if(stage==='security') { if(buffer.length<1) return; buffer=buffer.subarray(1); stage='init'; ws.send(u32(0)); continue; }
    if(stage==='init') {
     if(buffer.length<1) return; buffer=buffer.subarray(1); stage='ready';
     const name=Buffer.from(`${held.profile}`);
     ws.send(Buffer.concat([u16(width),u16(height),Buffer.from([32,24,0,1]),u16(255),u16(255),u16(255),Buffer.from([16,8,0,0,0,0]),u32(name.length),name]));
     continue;
    }
    if(!buffer.length) return;
    const type=buffer[0];
    let size=lengths[type];
    if(type===2) { if(buffer.length<4) return; size=4+4*buffer.readUInt16BE(2); }
    else if(type===6) { if(buffer.length<8) return; size=8+Math.abs(buffer.readInt32BE(4)); }
    else if(size===undefined) { ws.close(1003,`unknown RFB message ${type}`); return; }
    if(buffer.length<size) return;
    const message=buffer.subarray(0,size); buffer=buffer.subarray(size);
    if(type===2&&Array.from({length:message.readUInt16BE(2)},(_,at)=>message.readUInt32BE(4+4*at)).includes(0xC0A1E5CE))
     ws.send(Buffer.concat([Buffer.from([3,0,0,0]),i32(-8),u32(cut.caps|cut.request|cut.peek|cut.notify|cut.provide|cut.text),u32(20480)]));
    if(type===6&&message.readInt32BE(4)<0&&allowed()) {
     const flags=message.readUInt32BE(8);
     if(flags===((cut.notify|cut.text)>>>0)) { settings.screenInputs.push({profile:held.profile,viewer:held.viewer,kind:'clipboard',text:null}); ws.send(Buffer.concat([Buffer.from([3,0,0,0]),i32(-4),u32(cut.request|cut.text)])); }
     if(flags===((cut.provide|cut.text)>>>0)) { const given=inflateSync(message.subarray(12),{finishFlush:constants.Z_SYNC_FLUSH}); const at=settings.screenInputs.findLast(input=>input.kind==='clipboard'); if(at) at.text=given.subarray(4,4+given.readUInt32BE(0)).toString('utf8').replace(/\0$/,'').replaceAll('\r\n','\n'); }
    }
    if(type===3&&message[1]===0) ws.send(Buffer.concat([Buffer.from([0,0]),u16(1),u16(0),u16(0),u16(width),u16(height),u32(0),Buffer.alloc(width*height*4,0x80)]));
    if(type===4&&allowed()) settings.screenInputs.push({profile:held.profile,viewer:held.viewer,kind:'key',down:message[1]===1,key:message.readUInt32BE(4)});
    if(type===5&&allowed()) settings.screenInputs.push({profile:held.profile,viewer:held.viewer,kind:'pointer',mask:message[1],x:message.readUInt16BE(2),y:message.readUInt16BE(4)});
   }
   });
 }
 await new Promise(resolve=>server.listen(port,host,resolve));
 await new Promise(resolve=>management.listen(managementPort,host,resolve));
 const events=createServer(webhookListener(settings));
 await new Promise(resolve=>events.listen(webhookPort,host,resolve));
 const shut=listener=>new Promise(resolve=>{listener.close(resolve);listener.closeAllConnections();});
 // The Engine's own sweep of stale sessions (#1470), as one tick of its housekeeping runs it for every served profile
 // (gateway/run.py _housekeeping_state_db_maintenance, hermes_state_maintenance.py archive_stale_sessions): on a profile
 // whose config has sessions.auto_archive on, every session not archived whose last activity is older than
 // sessions.auto_archive_days (3 when unset) gets the archived mark. A test calls it where the Engine's tick would come.
 const sweepStaleSessions=(now=Date.now()/1000)=>{
   for(const [name,home] of settings.profiles) {
   const sessionsConfig=merge(settings.configDefaults?.sessions??{},home.config?.sessions??{});
   if(sessionsConfig.auto_archive!==true) continue;
   const cutoff=now-Number(sessionsConfig.auto_archive_days??3)*86400;
   for(const [id,session] of settings.sessions) {
    if(session.profile!==name||settings.archivedSessions.has(`${name}:${id}`)) continue;
    const times=session.messages.map(message=>Number(message.timestamp)).filter(Number.isFinite);
    if(Math.max(session.started_at??times[0]??0,...times)<cutoff) settings.archivedSessions.add(`${name}:${id}`);
   }
   }
 };
 const ports={api:server.address().port,management:management.address().port,webhook:events.address().port};
 // An Engine that is not running (#387, #3006): `stop` closes its listeners, so every call is a refused connection, as
 // to a stopped container; `start` listens again on the same ports, the Engine started again with what it held.
 const stop=async()=>{ for(const ws of sockets.clients) ws.terminate(); await Promise.all([shut(server),shut(management),shut(events)]); };
 // The scan it starts with (#4375, cron/missed_runs.py retire_expired_oneshot): a one-time job more than two minutes past
 // its moment by then (`now`) is taken away, never run, unless it was asked to catch up; that one runs, and stays listed as done.
 const missedOnce=now=>{ for(const [name,jobs] of settings.cron) settings.cron.set(name,jobs.filter(job=>{
  if(job.schedule.kind!=='once'||!job.enabled||!job.next_run_at||now-Date.parse(job.next_run_at)<=120000) return true;
  if(job.catch_up===true) Object.assign(job,{enabled:false,state:'completed',last_run_at:new Date(now).toISOString(),last_status:'ok',next_run_at:null,repeat:{...job.repeat,completed:1}});
  return job.catch_up===true;
 })); };
 const start=async(now=Date.now())=>{ missedOnce(now); await new Promise(resolve=>server.listen(ports.api,host,resolve)); await new Promise(resolve=>management.listen(ports.management,host,resolve)); await new Promise(resolve=>events.listen(ports.webhook,host,resolve)); };
 return {settings,sweepStaleSessions,stop,start,address:`http://${host}:${ports.api}`,managementAddress:`http://${host}:${ports.management}`,webhookAddress:`http://${host}:${ports.webhook}`,close:async()=>{ try { await payOwed(); } finally { await stop(); } }};
}
