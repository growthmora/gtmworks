import { knownEffort } from '../engine-effort.mjs';
import { appKey } from '../app-catalogue.mjs';
import { secretLike } from '../secret-text.mjs';
import { isOlder } from './older-plugin.mjs';
import { bodyLimit, engineRequest, isHermesAddressAllowed, onProfile } from './transport.mjs';
import { inLanes } from '../upkeep-schedule.mjs';
import { count, usageOf } from './runs.mjs';
import { boundedJson, manage, query, reachable, refusal, requestTime } from './wire.mjs';
import { readPath } from './read-paths.mjs';
import { boundedBytes } from './files.mjs';
import { linkLabel, referencePattern, referenceValue } from '../attachments.mjs';
import { withoutPreviewedCopies } from '../team-chat-words.mjs';
import { withoutPreviewedCarried } from '../carried-boards.mjs';
import { withoutPreviewedCites } from '../cites.mjs';
import { withoutPreviewedImages, withoutSnippedImages } from '../sent-ask.mjs';
import { withoutPreviewedMarks, withoutSnippedMarks } from '../team-chat-marks.mjs';
import { lineOf, plainLine } from '../plain-line.mjs';
import { errorLine, stepDetail } from '../step-detail.mjs';
import { engineNote, noteOpening } from '../engine-notes.mjs';
import { previewedCommand } from '../skill-invocation.mjs';
import { pluginsOffered, pluginTool } from './agent-plugin-offers.mjs';
import { signInEnded, vaultTool } from './sign-in-asks.mjs';
import { skillsOffered, skillTool } from './skill-offers.mjs';
import { beginsTurn, queuedLast, queuedRow } from '../queued-rows.mjs';
import { saysCode } from '../step-words.mjs';
import { liveRows, restatesUnnamed, wantsOriginal } from '../compaction-carrier.mjs';

// A Conversation's session keeps the archived mark its Conversation has (#674): the pinned release's own sidebar flag,
// set on the API listener with the profile's key (v0.23.0 PATCH /api/sessions/<id>, gateway/platforms/api_server.py
// _handle_patch_session, set_session_archived), which hides the session and its compression lineage and keeps every
// message; the flag is the only field sent, so nothing else of the session, and none of the Agent's memory, changes.
// Marked, missing (the profile keeps no such session: there is nothing to mark), refused (the key) or unreachable.
export async function markSession(connection,session,archived) {
 if(typeof archived!=='boolean') return 'missing';
 return patchSession(connection,session,{archived});
}
// A Conversation's title is its session's own title (#881): renaming writes it on the same route the archived mark
// takes, the title the only field sent. The Engine refuses a title it does not take (a duplicate of another session's,
// one too long: hermes_state set_session_title) with 400 invalid_title, which is `invalid`.
/** @param {{address:string,profile:string,key:string}} connection @param {string} session @param {string} title */
export async function titleSession(connection,session,title) {
 if(typeof title!=='string'||!title.trim()) return 'invalid';
 return patchSession(connection,session,{title:title.trim()});
}
/** @param {{address:string,profile:string,key:string}} connection @param {string} session @param {{archived?:boolean,title?:string}} fields */
async function patchSession({address,profile,key},session,fields) {
 if(typeof session!=='string'||!sessionIdLike.test(session)||session.includes('..')) return 'missing';
 if(!isHermesAddressAllowed(address)) return 'unreachable';
 try {
  const response=await engineRequest({address,key},{method:'PATCH',path:onProfile(profile,`/api/sessions/${encodeURIComponent(session)}`),body:fields});
  if(response.ok) return 'marked';
  if(response.status===404) return 'missing';
  if(response.status===400&&'title' in fields) return 'invalid';
  return refusal(response);
 } catch { return 'unreachable'; }
}

// A Conversation deleted is its session deleted on the Engine (#1261; docs/engine-probes/session-delete.md): the Run
// API's own DELETE of the route the archived mark takes (v0.23.0 api_server.py _handle_delete_session), which removes
// the session, its messages and its files on disk. `deleted` when the Engine removed it or holds no such session (a
// delete already taken, or one made by another tab, is the same result; so is a profile the Engine no longer knows); `busy` when a Run is still open in it (409
// session_active_turn: the Engine refuses and keeps the session whole); refused (the key) or unreachable otherwise.
const unknownProfile='Unknown or unconfigured profile';
/** @param {{address:string,profile:string,key:string}} connection @param {string} session
 * @returns {Promise<'deleted'|'busy'|'refused'|'unreachable'>} */
export async function deleteSession({address,profile,key},session) {
 if(!sessionLike(session)||!isHermesAddressAllowed(address)) return 'unreachable';
 try {
  const response=await engineRequest({address,key},{method:'DELETE',path:onProfile(profile,`/api/sessions/${encodeURIComponent(session)}`),deadline:15000});
  const result=await boundedJson(response);
  if(response.ok) return result?.deleted===true||result?.deleted===false?'deleted':'unreachable';
  // Only the Engine's own two answers that nothing is left: any other 404 (a route this Engine lacks) removes nothing here.
  if(response.status===404&&(result?.error?.code==='session_not_found'||result?.error===unknownProfile)) return 'deleted';
  if(response.status===409&&result?.error?.code==='session_active_turn') return 'busy';
  return refusal(response);
 } catch { return 'unreachable'; }
}
// A Conversation exported is its session as the Engine exports it (#1261): the management listener's own export (v0.23.0
// hermes_cli/web_routers/sessions.py export_session_endpoint), the session's fields and every message — the person's,
// the Agent's replies, its tool calls and the tools' answers — as one JSON document. A file the person sent is a line
// naming where the Engine keeps it, not its bytes (docs/engine-probes/session-delete.md).
// gtmworks adds nothing and keeps nothing: the bytes go to the person as the Engine wrote them, read within the
// download's time and up to `exportLimit`. A session the Engine does not hold is `missing`.
const exportLimit=64*1024*1024;
/** @param {any} connection @param {string} session
 * @returns {Promise<{state:'found',body:Uint8Array<ArrayBuffer>}|{state:'missing'|'refused'|'unreachable'|'tooLarge'}>} */
export async function exportSession(connection,session) {
 if(!sessionLike(session)) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const response=await engineRequest(connection,{listener:'management',path:`/api/sessions/${encodeURIComponent(session)}/export${query(connection.profile)}`,
   deadline:downloadTime,signal:AbortSignal.timeout(downloadTime),stream:true});
  if(!response.ok) { await response.body?.cancel().catch(()=>{}); return {state:response.status===404?'missing':refusal(response)}; }
  const body=await boundedBytes(response,exportLimit);
  return body?{state:'found',body}:{state:'tooLarge'};
 } catch { return {state:'unreachable'}; }
}

// Whole sessions imported from another export (#3921; v0.23.0 hermes_cli/web_routers/sessions.py
// import_sessions_endpoint, web_models.py SessionImport): the management listener's POST /api/sessions/import, body
// {request_id, expected_revision, sessions, profile}. A fixed id per seeded session makes a retry idempotent: an id the
// profile already holds is skipped, and a deleted id is refused by name. No model is asked or key needed.
const importTime=60000;
/** @param {any} connection @param {{requestId:string,expectedRevision?:number,sessions:object[]}} import
 * @returns {Promise<{state:'imported',session:string,imported:number,skipped:number}|{state:'refused',detail:string}|{state:'failed'|'unreachable'}>} */
export async function importSessions(connection,{requestId,expectedRevision=0,sessions}) {
 if(typeof requestId!=='string'||!requestId.trim()||!Number.isInteger(expectedRevision)||expectedRevision<0||!Array.isArray(sessions)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,'/api/sessions/import',{method:'POST',timeout:importTime,
   body:{request_id:requestId,expected_revision:expectedRevision,sessions,profile:connection.profile}});
  if(response.status===400||response.status===409||response.status===422) return {state:'refused',detail:typeof result?.detail==='string'?result.detail:'refused'};
  if(!response.ok||typeof result!=='object'||result===null||result.ok!==true||!Array.isArray(result.imported_ids)) return {state:refusal(response)};
  return {state:'imported',session:typeof result.session_id==='string'?result.session_id:typeof sessions[0]?.id==='string'?sessions[0].id:'',
   imported:Number.isSafeInteger(result.imported)?result.imported:result.imported_ids.length,
   skipped:Number.isSafeInteger(result.skipped)?result.skipped:Array.isArray(result.skipped_ids)?result.skipped_ids.length:0};
 } catch { return {state:'unreachable'}; }
}

// The Engine's own full-text search over a profile's sessions (#1551; v0.23.0 hermes_cli/web_routers/sessions.py
// search_sessions, the route Hermes Desktop's searchSessions uses): its messages and titles, deduped by compression
// lineage, `limit` results at most. It searches every session of the profile, other people's among them, so the caller
// keeps the sessions its own Conversations name. A hit names the session its lineage now runs on (`session`), the root it
// was deduped by (`root`), and the Engine's snippet around the match, its >>> <<< marks taken out, and the role of the
// message it matched (`role`: `user`, `assistant`, `tool` for a tool's output, #2943; null for a match on the session's
// id). A query of fewer than two characters searches nothing: the box starts at two.
// The route caps an answer at 100 and has no offset or session filter, and an Agent's profile holds every person's
// Conversations and its Routines' sessions: so with `sessions` gtmworks's plugin is asked, which walks the same search and
// answers the hits in those alone (gtmworks-plugin/session_search.py), each named as it was asked, the first with the message
// they are in as a page of the chat reads it (`message`). A plugin without it leaves those of the route's 100 best that are in
// them, as before, and they name none.
// With `chat` the words said in the profile's Bot Chat are asked for in the same call (#5082): `said` is each message as a page
// of the chat reads it, best first, with the words of it the Engine matched, as they are written there (`matched`). Null when
// they were not searched: a plugin from before it, which answers the rest as it did; `unread` when they could not be.
const searchLimit=100;
/** @typedef {{message:any,matched:string[]}} SaidInChat */
/** @param {any} connection @param {string} text @param {string[]} [sessions] @param {{chat?:boolean}} [also]
 * @returns {Promise<{state:'found',hits:{session:string,root:string,snippet:string,role:string|null,message?:any}[],said?:SaidInChat[]|'unread'|null}|{state:'missing'|'refused'|'unreachable',hits:null}>} */
export async function searchSessions(connection,text,sessions,{chat=false}={}) {
 const none=state=>({state,hits:null});
 const q=typeof text==='string'?text.trim():'';
 if([...q].length<2) return {state:'found',hits:[]};
 if([...q].length>200||!reachable(connection)) return none('unreachable');
 try {
  const named=namedOnce(sessions);
  if(sessions) {
   if(!named.length&&!chat) return {state:'found',hits:[]};
   const {response,result}=await manage(connection,'/api/plugins/gtmworks/session-search',{method:'POST',body:{profile:connection.profile,q,sessions:named,...(chat?{chat}:{})},timeout:requestTime});
   if(!isOlder(response)) return !response.ok?none(response.status===404?'missing':refusal(response)):pluginRead(result,chat);
   if(!named.length) return {state:'found',hits:[],said:null};
  }
  const {response,result}=await manage(connection,`/api/sessions/search${query(connection.profile)}&q=${encodeURIComponent(q)}&limit=${searchLimit}`,{timeout:requestTime});
  if(response.status===404) return none('missing');
  if(!response.ok) return none(refusal(response));
  if(!Array.isArray(result?.results)) return none('unreachable');
  const hits=hitsOf(result.results);
  return {state:'found',hits:sessions?hits.filter(hit=>sessions.includes(hit.session)||sessions.includes(hit.root)):hits,...(chat?{said:null}:{})};
 } catch { return none('unreachable'); }
}

// The same search of many Agents' profiles in one request, each answered as `searchSessions` answers it: with 20 Agents most of
// the search box's time was the asking. The plugin says what became of each profile by itself, so one that is missing, cannot be read or
// does not end in time takes nothing from the others (gtmworks-plugin/session_search.py `together`). An answer may be as long as those
// of the profiles asked by themselves. A plugin from before the route is asked for each profile, `searchedAtOnce` at a time: the
// Engine's one process answers 20 Agents a third sooner three at a time than all at once. One that does not answer then holds the
// next back for `heldFor` ms alone, and is still waited for.
// `profilesAtOnce`: how many profiles one request names, as gtmworks-plugin/session_search.py MOST_PROFILES takes them.
const profilesAtOnce=100, searchedAtOnce=3, heldFor=400;
/** @typedef {Awaited<ReturnType<typeof searchSessions>>} SessionSearchRead */
/** @param {any} connection @param {string} text @param {{profile:string,sessions:string[],chat?:boolean}[]} asked each profile once
 * @returns {Promise<Map<string,SessionSearchRead>>} what each profile answered, in the order asked */
export async function searchProfiles(connection,text,asked) {
 const q=typeof text==='string'?text.trim():''; const wanted=asked.map(one=>({...one,sessions:namedOnce(one.sessions)}));
 /** @type {(one:{profile:string,sessions:string[],chat?:boolean})=>Promise<SessionSearchRead>} */
 const alone=({profile,sessions,chat})=>searchSessions({...connection,profile},text,sessions,{chat});
 // What `searchSessions` answers without the Engine, it answers here too.
 const searchable=[...q].length>=2&&[...q].length<=200&&reachable(connection);
 const toAsk=searchable?wanted.filter(one=>one.sessions.length||one.chat):[];
 /** @type {Map<string,SessionSearchRead>} */ const reads=new Map();
 const askTogether=async(/** @type {typeof wanted} */ part)=>{
  /** @type {(state:'missing'|'refused'|'unreachable')=>void} */ const all=state=>{ for(const {profile} of part) reads.set(profile,{state,hits:null}); };
  try {
   const {response,result}=await manage(connection,'/api/plugins/gtmworks/session-searches',{method:'POST',timeout:requestTime,limit:bodyLimit*part.length,
    body:{q,profiles:part.map(({profile,sessions,chat})=>({profile,sessions,...(chat?{chat}:{})}))}});
   if(isOlder(response)) return void await eachAlone(part,alone,reads);
   if(!response.ok) return all(response.status===404?'missing':refusal(response));
   const told=new Map((Array.isArray(result?.profiles)?result.profiles:[]).map((/** @type {any} */ one)=>[one?.profile,one]));
   for(const {profile,chat} of part) {
    const one=told.get(profile);
    reads.set(profile,one?.status===200?pluginRead(one.read,chat):{state:one?.status===404?'missing':'unreachable',hits:null});
   }
  } catch { all('unreachable'); }
 };
 await Promise.all(Array.from({length:Math.ceil(toAsk.length/profilesAtOnce)},(_,n)=>askTogether(toAsk.slice(n*profilesAtOnce,(n+1)*profilesAtOnce))));
 return new Map(await Promise.all(wanted.map(async one=>/** @type {const} */([one.profile,reads.get(one.profile)??await alone(one)]))));
}
/** Each profile asked by itself, a few at a time.
 * @template {{profile:string}} T @param {T[]} part @param {(one:T)=>Promise<SessionSearchRead>} alone @param {Map<string,SessionSearchRead>} reads */
async function eachAlone(part,alone,reads) {
 const asked=[];
 await inLanes(part,searchedAtOnce,async one=>{
  const search=alone(one).then(read=>{ reads.set(one.profile,read); }); asked.push(search);
  let timer; await Promise.race([search,new Promise(done=>{ timer=setTimeout(done,heldFor); })]); clearTimeout(timer);
 });
 await Promise.all(asked);
}

/** The sessions named, each once. @param {string[]|undefined} sessions */
const namedOnce=sessions=>[...new Set(sessions??[])].filter(sessionLike);
/** What gtmworks's plugin answers for one profile. @param {any} result @param {boolean} [chat] @returns {SessionSearchRead} */
const pluginRead=(result,chat)=>Array.isArray(result?.hits)?{state:'found',hits:hitsOf(result.hits),...(chat?{said:'said' in result?saidOf(result.said):null}:{})}:{state:'unreachable',hits:null};
const hitSession=value=>typeof value==='string'&&sessionIdLike.test(value)?value:null;
/** The hits as either route lists them. @param {any[]} rows */
const hitsOf=rows=>rows.flatMap(row=>{
 const id=hitSession(row?.session)??hitSession(row?.session_id)??hitSession(row?.id);
 return id?[{session:id,root:hitSession(row?.lineage_root)??id,snippet:snippetLine(row?.snippet,row?.role),role:typeof row?.role==='string'?row.role:null,...(row?.message&&typeof row.message==='object'?{message:row.message}:{})}]:[];
});

/** The messages of a chat the plugin found the words in. @param {unknown} said @returns {SaidInChat[]|'unread'} */
const saidOf=said=>Array.isArray(said)?said.flatMap(one=>{
 const snippet=typeof one?.snippet==='string'?one.snippet.toWellFormed():'';
 const matched=[...new Set([...snippet.matchAll(/>>>([^]+?)<<</g)].flatMap(found=>found[1].split(/\s+/)).filter(Boolean))];
 return one?.message&&typeof one.message==='object'&&matched.length?[{message:one.message,matched}]:[];
}):'unread';

// The list of a profile's sessions (#881; hermes_cli/web_routers/sessions.py get_sessions, the probe's read in
// docs/engine-probes/conversation-read.md): newest activity first (`order=recent`), archived ones beside the rest
// (`archived=include`), at most 100 a page, from `offset`. It cannot be narrowed to the ids gtmworks holds, so it lists
// every session of the Agent's profile, other people's among them: the caller keeps the rows its own rows name and
// drops the rest. Each row is the session's id, its title (null until the Engine titles it after its first turn), its
// preview (the opening words of its first message), its last activity in ISO time and its archived mark; the session it
// was branched from (`parent`, #1491: the Engine's parent_session_id) and when it started. A profile the
// Engine does not know (its Agent deleted) is `missing`.
const listPage=100;
/** @param {unknown} seconds */
const isoOf=seconds=>{ const at=Number(seconds); return Number.isFinite(at)&&at>0?new Date(at*1000).toISOString():null; };
// The Engine's own search marks each matched word of a snippet (`snippet(..., '>>>', '<<<', …)`,
// hermes_state_search.py search_messages): the marks leave, the words around the match stay.
// A person's message may cite an Agent's words (#5034) or answer a message of a Team chat (#5083): the lines these travel in are left
// out, and so is a match in them.
/** @param {unknown} snippet @param {unknown} role */
const snippetLine=(snippet,role)=>lineOf(role==='user'&&typeof snippet==='string'?withoutSnippedMarks(withoutSnippedImages(snippet)):snippet).replace(/>>>|<<</g,'');
// The tokens a session has used, as the Engine counts them on its own row (#1495): its input and output tokens, cache
// reads and writes counted as input (#2143), the figures its detail gives a reply's usage (usageOf). Null when the row
// does not count both.
/** @param {any} row */
const tokensOf=row=>{ const usage=usageOf(row); return usage?usage.input+usage.output:null; };
// A message with attachments opens with its `@file:` and `@url:` lines (#1494), which the Engine keeps in the opening
// words it previews: they are left out, and a message of those lines alone is previewed by its first file's name or link.
// The Engine cuts its preview short with "..." (hermes_state), so the last of them may be cut too (a staged file's whole
// path is long): a cut one is left out as well, and a preview of nothing else is no preview. So is the Engine's own note of a
// model or a personality switched before anyone wrote (#4477): the row is named by its Agent until the session has a title. The block that tells the
// Agent where its copies of the files are (#3255) is no word of the person's either (lib/team-chat-words.mjs).
const refAt=new RegExp(`^@(file|url):${referencePattern}(?:\\s+|$)`);
/** @param {string} preview */
const previewWords=preview=>{
 if(noteOpening(preview)) return '';
 const command=previewedCommand(preview); if(command) return command;
 const last=preview.endsWith('...')?/\S+$/.exec(preview)?.[0]??'':'';
 let rest=/^@(file|url):/.test(last)?preview.slice(0,preview.length-last.length).trimEnd():preview; let first=null;
 for(let found=refAt.exec(rest);found;found=refAt.exec(rest)) { first??=found; rest=rest.slice(found[0].length); }
 if(rest||!first) return rest;
 const value=referenceValue(first[2]);
 return first[1]==='url'?linkLabel(value):value.split('/').at(-1)??value;
};
/** One row of the Engine's list, or none for a row that names no session. @param {any} row @returns {import('../engine.mjs').SessionListed[]} */
const sessionOf=row=>typeof row?.id==='string'&&sessionIdLike.test(row.id)?[{id:row.id,title:lineOf(row.title)||null,preview:previewWords(withoutPreviewedCites(withoutPreviewedMarks(withoutPreviewedCarried(withoutPreviewedCopies(withoutPreviewedImages(lineOf(row.preview))))))),
 at:isoOf(row.last_active??row.last_activity_at??row.started_at),archived:row.archived===true||row.archived===1,
 messages:Number.isSafeInteger(row.message_count)&&row.message_count>=0?row.message_count:null,tokens:tokensOf(row),
 parent:typeof row.parent_session_id==='string'&&sessionIdLike.test(row.parent_session_id)?row.parent_session_id:null,
 // The Engine's own branch mark (#1694, hermes_state_sessions.py _is_explicit_branch_session): a copy branched from
 // another session, never a compression continuation, a background or a sub-agent child, which carry their own marks.
 branchedFrom:typeof row._branched_from==='string'&&sessionIdLike.test(row._branched_from)?row._branched_from:null,
 started:isoOf(row.started_at)}]:[];
/** @returns {Promise<import('../engine.mjs').SessionListRead>} */
export async function readSessionList(connection,{offset=0,limit=listPage}={}) {
 const none=state=>({state,sessions:null,total:0});
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>listPage) return none('unreachable');
 if(!reachable(connection)) return none('unreachable');
 try {
  const {response,result}=await manage(connection,`/api/sessions${query(connection.profile)}&order=recent&archived=include&limit=${limit}&offset=${offset}`,{timeout:requestTime});
  if(response.status===404) return none('missing');
  if(!response.ok) return none(refusal(response));
  if(!Array.isArray(result?.sessions)) return none('unreachable');
  const sessions=result.sessions.flatMap(sessionOf);
  return {state:'found',sessions,total:Number.isSafeInteger(result.total)?result.total:offset+sessions.length};
 } catch { return none('unreachable'); }
}
// Whether many Agents' session stores were written since each was last read, asked in the same moment and sent as one read of
// gtmworks's plugin (#4510, gtmworks-plugin/dashboard/plugin_api.py session_marks): the sidebar asks it of every Agent each 15 s
// and the worker each 5 s, and each was a call that mostly said nothing was written.
const marksAtOnce=50;
/** @typedef {{profile:string,mark:string,done:(said:'unchanged'|'written'|'unreachable')=>void}} MarkAsked */
/** @type {Map<string,MarkAsked[]>} */
const marksAsked=new Map();
/** `written` too when it is not known, so the Agent's own list is read. One asked alone is answered by that read.
 * @param {any} connection @param {string} mark what its last read was given @returns {Promise<'unchanged'|'written'|'unreachable'>} */
export function storeSince(connection,mark) {
 if(!mark||!reachable(connection)) return Promise.resolve('written');
 return new Promise(done=>{
  const engine=JSON.stringify([connection.address,connection.managementAddress,connection.key]);
  const waiting=marksAsked.get(engine);
  if(waiting) { waiting.push({profile:connection.profile,mark,done}); return; }
  /** @type {MarkAsked[]} */ const asked=[{profile:connection.profile,mark,done}];
  marksAsked.set(engine,asked);
  setImmediate(()=>{ marksAsked.delete(engine); for(let at=0;at<asked.length;at+=marksAtOnce) void tellMarks(connection,asked.slice(at,at+marksAtOnce)); });
 });
}
/** @param {any} connection @param {MarkAsked[]} asked */
async function tellMarks(connection,asked) {
 if(asked.length===1) { asked[0].done('written'); return; }
 // The answer names Agents, not marks, so one Agent is asked with one mark: a reader whose own mark is another one, from an
 // older read, would be told `unchanged` of what it never saw. It reads the list itself.
 /** @type {Map<string,string>} */ const marks=new Map();
 for(const one of asked) if(!marks.has(one.profile)) marks.set(one.profile,one.mark);
 for(const one of asked) if(marks.get(one.profile)!==one.mark) one.done('written');
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/session-marks?${new URLSearchParams([...marks].map(([profile,mark])=>['seen',`${profile}~${mark}`]))}`,{timeout:requestTime});
  const unchanged=new Set(response.ok&&Array.isArray(result?.unchanged)?result.unchanged:[]);
  for(const one of asked) one.done(unchanged.has(one.profile)?'unchanged':'written');
 } catch { for(const one of asked) one.done('unreachable'); }
}
/** How many of a profile's newest sessions one answer of `readNewestSessions` may hold. */
const mostNewest=1000;
/**
 * A profile's `limit` newest sessions in one answer, or `unchanged` when nothing was written to its store since the read that
 * was given `mark` (gtmworks-plugin/dashboard/plugin_api.py session_list): for what reads the same list over and over, the
 * sidebar and the worker. An Engine whose plugin lacks the route is read a page at a time, with no mark.
 * @param {any} connection @param {{limit?:number,mark?:string}} [ask]
 * `chat` is the profile's Bot Chat whatever its place in the list, null when it has none, and absent when the plugin did not
 * say: the list itself is then all there is to find it in.
 * @returns {Promise<(import('../engine.mjs').SessionListRead&{mark:string,chat?:import('../engine.mjs').SessionListed|null})|{state:'unchanged'}>}
 */
export async function readNewestSessions(connection,{limit=listPage,mark=''}={}) {
 const none=(/** @type {'missing'|'refused'|'unreachable'} */ state)=>/** @type {const} */({state,sessions:null,total:0,mark:''});
 if(!Number.isSafeInteger(limit)||limit<1||limit>mostNewest||!reachable(connection)) return none('unreachable');
 const since=await storeSince(connection,mark);
 if(since==='unchanged') return {state:'unchanged'};
 if(since==='unreachable') return none('unreachable');
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/session-list${query(connection.profile)}&limit=${limit}${mark?`&mark=${encodeURIComponent(mark)}`:''}`,{timeout:requestTime});
  // The Engine's own words for a profile it does not know; any other 404 is a plugin without this route.
  if(response.status===404&&!/^Profile /.test(String(result?.detail))) return {...await pagesUpTo(connection,limit),mark:''};
  if(response.status===404) return none('missing');
  if(!response.ok) return none(refusal(response));
  if(result?.unchanged===true) return {state:'unchanged'};
  if(!Array.isArray(result?.sessions)) return none('unreachable');
  const sessions=result.sessions.flatMap(sessionOf);
  return {state:'found',sessions,total:Number.isSafeInteger(result.total)?result.total:sessions.length,mark:typeof result.mark==='string'?result.mark:'',
   ...(Object.hasOwn(result,'chat')?{chat:sessionOf(result.chat)[0]??null}:{})};
 } catch { return none('unreachable'); }
}
/**
 * The sessions these ids name, each as the list gives it, whatever its place there; one the Engine does not hold is absent.
 * Asked `namedAtOnce` at a time. `older` when the Engine's plugin lacks the route.
 * @param {any} connection @param {string[]} sessions
 * @returns {Promise<{state:'found',sessions:import('../engine.mjs').SessionListed[]}|{state:'missing'|'older'|'refused'|'unreachable'}>}
 */
export async function readNamedSessions(connection,sessions) {
 const asked=[...new Set(sessions)].filter(sessionLike), found=[];
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  for(let at=0;at<asked.length;at+=namedAtOnce) {
   const {response,result}=await manage(connection,'/api/plugins/gtmworks/sessions-named',{method:'POST',body:{profile:connection.profile,sessions:asked.slice(at,at+namedAtOnce)},timeout:requestTime});
   if(response.status===404) return {state:isOlder(response)?'older':'missing'};
   if(!response.ok) return {state:refusal(response)};
   if(!Array.isArray(result?.sessions)) return {state:'unreachable'};
   found.push(...result.sessions.flatMap(sessionOf));
  }
  return {state:'found',sessions:found};
 } catch { return {state:'unreachable'}; }
}
// How many sessions one ask names, as gtmworks-plugin/dashboard/plugin_api.py NamedSessions takes them.
const namedAtOnce=1000;
/** @param {any} connection @param {number} limit @returns {Promise<import('../engine.mjs').SessionListRead>} */
async function pagesUpTo(connection,limit) {
 const sessions=[]; let total=0;
 for(let offset=0;offset<limit;offset+=listPage) {
  const size=Math.min(listPage,limit-offset);
  const read=await readSessionList(connection,{offset,limit:size});
  if(read.state!=='found') return read;
  sessions.push(...read.sessions); total=read.total;
  if(read.sessions.length<size||offset+size>=total) break;
 }
 return {state:'found',sessions,total};
}
// What the side panel says a Conversation ended with (#4434): whether the Agent's newest message asks its person something
// nobody has answered, that message's opening words, and whether the last Turn failed with no answer (#5385). The Engine's list gives a session's first message and never its
// last, so gtmworks's plugin reads one row a session (gtmworks-plugin/session_reads.py last_words).
// `question` is the finished reply that asks, as the Inbox lists it (#5560): its last sentence, its number and its time; null when
// what asks is no finished reply, and absent when the plugin did not say.
/** @param {any} told @returns {{question?:import('../engine.mjs').ChatQuestion|null}} */
const questionTold=told=>told===null?{question:null}
 :typeof told?.words==='string'&&Number.isSafeInteger(told.message)&&told.message>=0&&Number.isFinite(told.at)?{question:{words:plainLine(told.words),message:told.message,at:told.at*1000}}:{};
/** @param {any} connection @param {string[]} sessions
 * @returns {Promise<{state:'found',sessions:Map<string,import('../engine.mjs').SessionWords>}|{state:'missing'|'older'|'refused'|'unreachable'}>} */
export async function readLastWords(connection,sessions) {
 const asked=[...new Set(sessions)].filter(sessionLike);
 if(!asked.length) return {state:'found',sessions:new Map()};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,'/api/plugins/gtmworks/session-words',{method:'POST',body:{profile:connection.profile,sessions:asked},timeout:requestTime});
  if(response.status===404) return {state:isOlder(response)?'older':'missing'};
  if(!response.ok) return {state:refusal(response)};
  if(!result?.sessions||typeof result.sessions!=='object') return {state:'unreachable'};
  return {state:'found',
   sessions:new Map(asked.flatMap(id=>{ const told=Object.hasOwn(result.sessions,id)?result.sessions[id]:null; return told?[[id,{asks:told.asks===true,words:plainLine(told.words),...(told.unanswered===true?{unanswered:true}:{}),...questionTold(told.question)}]]:[]; }))};
 } catch { return {state:'unreachable'}; }
}
// Which of these sessions name a file of the Agent's at all (#4814), 200 to an ask: gtmworks's plugin looks through their words
// (gtmworks-plugin/session_reads.py with_files), so a list of every Conversation's files reads those alone. A session the
// Engine does not hold is none of them.
/** @param {any} connection @param {string[]} sessions
 * @returns {Promise<{state:'found',sessions:Set<string>}|{state:'older'|'refused'|'unreachable'}>} */
export async function readSessionsWithFiles(connection,sessions) {
 const asked=[...new Set(sessions)].filter(sessionLike); /** @type {Set<string>} */ const found=new Set();
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  for(let at=0;at<asked.length;at+=lookedAtOnce) {
   const {response,result}=await manage(connection,'/api/plugins/gtmworks/sessions-with-files',{method:'POST',body:{profile:connection.profile,sessions:asked.slice(at,at+lookedAtOnce)},timeout:requestTime});
   if(!response.ok) return {state:refusal(response)};
   if(!Array.isArray(result?.sessions)) return {state:'unreachable'};
   for(const id of result.sessions) found.add(id);
  }
  return {state:'found',sessions:found};
 } catch { return {state:'unreachable'}; }
}
// As gtmworks-plugin/session_reads.py MOST_ASKED takes them.
const lookedAtOnce=200;
// What the messages on these rows are now (#4477): the Engine's socket names a message by its row alone, and a row is replaced
// when the Engine writes the session's rows again in the middle of a Turn, while the message keeps its own `message_uid`. So
// gtmworks's plugin tells the uid of each row and the row that holds that message now, null once a cut took it
// (gtmworks-plugin/session_reads.py rows_now). A row it does not know is left out.
/** @param {any} connection @param {string} session @param {number[]} rows
 * @returns {Promise<{state:'found',rows:Map<number,{uid:string,row:number|null}>}|{state:'missing'|'refused'|'unreachable'}>} */
export async function readRowsNow(connection,session,rows) {
 if(!sessionLike(session)||!rows.length) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/session-rows${query(connection.profile)}&session=${encodeURIComponent(session)}${rows.map(row=>`&row=${row}`).join('')}`,{timeout:requestTime});
  if(response.status===404) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  if(!result?.rows||typeof result.rows!=='object') return {state:'unreachable'};
  return {state:'found',rows:new Map(rows.flatMap(row=>{
   const told=Object.hasOwn(result.rows,String(row))?result.rows[String(row)]:null;
   return typeof told?.uid==='string'&&told.uid?[[row,{uid:told.uid,row:Number.isSafeInteger(told.row)&&told.row>0?told.row:null}]]:[];
  }))};
 } catch { return {state:'unreachable'}; }
}
// The words an Agent wrote in the message that paused its Run (#647): the model asks with clarify, or calls a tool that
// waits for approval, in an assistant message that may also carry its answer so far. The pinned release keeps that
// message in the session before it runs the call (agent/turn_tool_round.py), but the run record has no text until the
// Run completes, and then only what came after the pause (the interim text is an SSE event only, api_server_runs.py
// _interim_cb). So the paused message is the session's latest one but its tool results, after the person's last
// message; its words are kept, as a reply's are, when it made a call. Null when it has none or the session cannot be read.
const pausedPage=50;
/** @param {any} connection @param {string} session @returns {Promise<string|null>} */
export async function pausedWords(connection,session) {
 if(!sessionIdLike.test(session)||session.includes('..')||!reachable(connection)) return null;
 try {
  const {response,result}=await manage(connection,pagePath(connection,session,0,pausedPage,{compacted:false}),{timeout:requestTime});
  if(!response.ok||!Array.isArray(result?.messages)) return null;
  const paused=liveRows(result.messages).findLast(message=>message?.role==='assistant'||message?.role==='user'&&message.display_kind!=='hidden'&&!engineNote(message)&&!queuedRow(message));
  const calls=parsed(paused?.tool_calls);
  if(paused?.role!=='assistant'||!Array.isArray(calls)||!calls.length||typeof paused.content!=='string') return null;
  // The paused message's words are its own; what it wrote before the call is kept as the reply's words.
  const text=paused.content.toWellFormed().replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g,' ').trim();
  return text||null;
 } catch { return null; }
}

// The Engine's rule for a scheduled run that sends nothing (cron/scheduler.py _is_cron_silence_response, gateway/
// response_filters.py is_autonomous_silence_response): a silence marker as the whole reply or its own first or last
// line, or a bracketed one that opens it, case aside. A marker inside a sentence is a real reply.
const silenceMarkers=new Set(['[SILENT]','SILENT','NO_REPLY','NO REPLY','[静默]','静默','[沉默]','沉默']);
/** @param {unknown} reply */
export function isSilentReply(reply) {
 const text=typeof reply==='string'?reply.trim():'';
 if(!text) return false;
 const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const upper=text.toUpperCase();
 return ['[SILENT]','[静默]','[沉默]'].some(marker=>upper.startsWith(marker))||[text,lines[0],lines.at(-1)].some(candidate=>silenceMarkers.has(candidate.toUpperCase()));
}

// A conversation's steps (#346) are read from its Hermes session, never kept by gtmworks: the management listener's
// session messages (v0.23.0 GET /api/sessions/<id>/messages?profile=, hermes_cli/web_routers/sessions.py), oldest first,
// page by page. Each person's message starts a turn; a turn's steps are the tool calls its assistant messages made, in
// order, each done or failed once its result is in the session (failed as Hermes judges a result, agent/display.py
// _detect_tool_failure), else started; its length is from its first message to its last on Hermes's clock.
// The preview is the call's main argument (Hermes's own fallback keys, agent/display.py _FALLBACK_PREVIEW_KEYS, and an
// address), dropped when it holds a path, looks like a key or names the Engine. A tool that names the Engine is no step.
// shortcut: previews use the fallback keys only, not Hermes's per-tool builders; upgrade if a tool's line reads wrong.
const previewKeys=['query','text','command','path','name','prompt','code','goal','url','urls'];
// A file path, not every slash: a word that starts a path (/, ~/, ./, ../), one with a backslash or a drive letter, or one
// of three or more parts joined by slashes. An address (://), a date such as 1/12 or a 50/50 split is kept.
const pathLike=text=>text.split(' ').some(word=>!word.includes('://')&&(/^["'(]?(~|\.{1,2})?\//.test(word)||/\\/.test(word)||/(^|[^\w])[A-Za-z]:[\\/]/.test(word)||/[^/\s]+\/[^/\s]+\/[^/\s]*/.test(word)));
export const engineName=/(^|[^\p{L}])hermes(?![\p{L}])/iu;
const toolName=/^[\w.:-]{1,64}$/;
const previewSize=300; const sessionPage=500;
// A download's whole body is read under the request's own signal, up to the size gtmworks serves (25 MiB), so it gets
// longer than a JSON call: a slow Engine must not cut a file the person asked for at five seconds.
export const downloadTime=60000;
// shortcut: a session past 20 pages (10,000 messages) shows the steps of its first 10,000; upgrade if chats grow so long.
const sessionPages=20;
export const sessionIdLike=/^[\w.:-]{1,200}$/;
/** @param {unknown} preview @param {{paths?:boolean}} [may] `paths`: a path may be said */
export const cleanPreview=(preview,{paths=false}={})=>{
 if(typeof preview!=='string') return null;
 const text=preview.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f�]+/g,' ').replace(/\s+/g,' ').trim();
 if(!text||(paths?text.includes('/opt/data'):pathLike(text))||secretLike(text)||engineName.test(text)) return null;
 const points=Array.from(text);
 return points.length<=previewSize?text:`${points.slice(0,previewSize-1).join('').trimEnd()}…`;
};
// Hermes's own label of a call (#1329; v0.23.0 tools/tool_labels.py ToolLabel.as_payload, sent as `labels` on the
// socket's Step events and as `tool_call_labels` on a session read's message): its `text`, the app or the verb and the
// action, worded in the Engine's own language. gtmworks keeps no word of it; it is cleaned as a preview is.
/** @param {unknown} label */
export const labelText=label=>label&&typeof label==='object'?cleanPreview(/** @type {{text?:unknown}} */(label).text):null;
/** @param {unknown} raw */
const parsed=raw=>{ if(typeof raw!=='string') return raw; try { return JSON.parse(raw); } catch { return raw; } };
// Hermes's tool search is previewed with the first thing it searched for, as Hermes's own label of it reads
// (tools/tool_labels.py _bridge_labels), and a search of files with its pattern.
/** @type {Record<string,string>} */
const mainKeys={tool_search:'queries',search_files:'pattern'};
// A command, or a file an Agent read or changed, is what its row is about (#5660), so its path is said, a file's from the Agent's own
// work folder on; one on the Engine's own disk is not, as opening the row alone says it.
const fileTools=new Set(['read_file','write_file','patch','search_files']);
/** @param {string} tool */
export const saysPath=tool=>saysCode(tool)||fileTools.has(tool);
const workFolder=/^\/work\/(?:co|ag)-[0-9a-f]{32}\//;
/** @param {unknown} raw @param {string} [tool] */
export function previewOf(raw,tool) {
 const args=parsed(raw);
 if(!args||typeof args!=='object') return null;
 const main=tool?mainKeys[tool]:undefined;
 const key=main&&main in args?main:previewKeys.find(name=>name in args); const value=key?Array.isArray(args[key])?args[key][0]:args[key]:null;
 return cleanPreview(key==='path'&&typeof value==='string'?value.replace(workFolder,''):value,{paths:!!tool&&saysPath(tool)});
}
// A call inside Hermes's bridge that the bridge refused holds the bridge's own error and nothing of the tool (#1453), so a
// terminal call answered with no exit code there reads as any refused call does.
/** @param {string} tool @param {unknown} content @param {boolean} [bridged] */
export function failedResult(tool,content,bridged=false) {
 const data=parsed(content);
 if(!data||typeof data!=='object'||Array.isArray(data)) return false;
 if(data.user_summary) return true;
 if(tool==='terminal'&&!(bridged&&!Number.isFinite(data.exit_code))) return Number.isFinite(data.exit_code)&&data.exit_code!==0;
 const error=data.error||data.message;
 return !!error&&(data.success===false||'error' in data);
}
// The Engine's own answer for a tool it could not run because its terminal backend is down (#398): `status: "degraded"`
// (v0.23.0 tools/terminal_tool.py _degraded_result), which in this install is the Company's work sandbox. A failed step
// with it is shown as the sandbox's own plain state, not as an ordinary failed command.
/** @param {unknown} content */
const sandboxDown=content=>{ const data=parsed(content); return !!data&&typeof data==='object'&&!Array.isArray(data)&&data.status==='degraded'; };
// A Routine the Agent made in the turn (#205): the Engine's scheduling tool (v0.23.0 tools/cronjob_tools.py, registered
// as cronjob_manage) called to create, whose result names the job made, its name and its schedule as the Engine shows
// it (a cron expression, or its own words for another shape).
const scheduleTool='cronjob_manage';
/** @param {unknown} content */
function routineMade(content) {
 const data=parsed(content);
 if(!data||typeof data!=='object'||data.success!==true||typeof data.job_id!=='string') return null;
 const name=cleanPreview(data.name); const schedule=cleanPreview(data.schedule);
 return name&&schedule?{name,schedule}:null;
}
// A Routine the main Agent put on another Agent in the turn (#1885): gtmworks's routine tool (lib/engine/gtmworks-plugin,
// add_routine; agentRoutineTool in lib/agent-acts.mjs) answers a Routine made with the Routine, its schedule as the Engine
// shows it, and the profile it was put on. The profile stays on the server, which names the Agent it is
// (lib/conversation-steps.ts), as a Card's does.
const agentRoutineTool='gtmworks_add_routine';
/** @param {unknown} content @returns {{name:string,schedule:string,profile:string}|null} */
function routinePut(content) {
 const data=parsed(content); const routine=data&&typeof data==='object'?data.routine:null;
 if(data?.success!==true||!routine||typeof routine!=='object'||typeof routine.id!=='string'||typeof data.profile!=='string'||!profileName.test(data.profile)) return null;
 const name=cleanPreview(routine.name); const schedule=cleanPreview(routine.schedule);
 return name&&schedule?{name,schedule,profile:data.profile}:null;
}
// A webhook the main Agent made in the turn (#5330): gtmworks's webhook tool answers it with its address and the id by which its
// secret may be copied once (lib/engine/gtmworks-plugin/webhook_secrets.py), never the secret. The profile stays on the server.
const webhookTool='gtmworks_manage_webhook'; const copyId=/^[0-9a-f]{32}$/;
/** @param {unknown} content @returns {{name:string,copy:string,profile:string}|null} */
function webhookMade(content) {
 const data=parsed(content);
 if(data?.success!==true||data.made!==true||typeof data.webhook?.name!=='string'||typeof data.secret_copy!=='string'||!copyId.test(data.secret_copy)||typeof data.profile!=='string'||!profileName.test(data.profile)) return null;
 return {name:cleanPreview(data.webhook.name)??'',copy:data.secret_copy,profile:data.profile};
}
// A Card the Agent made in the turn (spec #831, #844): the Engine's own Kanban tool (v0.23.0 tools/kanban_tools.py
// _handle_create, registered as kanban_create) called with a title and the profile it gives the Card to, whose result is
// the Engine's `ok` naming the task made. It is read from the session, as every step is, and gtmworks keeps none of it
// (ADR 0033); the profile stays on the server, which names the Agent it is (lib/conversation-steps.ts).
const cardTool='kanban_create';
const taskId=/^t_[A-Za-z0-9_-]{1,62}$/; const profileName=/^[A-Za-z0-9_-]{1,64}$/;
/** @param {unknown} raw @param {unknown} content @returns {{id:string,title:string,profile:string}|null} */
function cardMade(raw,content) {
 const args=parsed(raw); const data=parsed(content);
 if(!args||typeof args!=='object'||!data||typeof data!=='object'||data.ok!==true||typeof data.task_id!=='string'||!taskId.test(data.task_id)) return null;
 const title=typeof args.title==='string'?Array.from(args.title.toWellFormed().replace(/[\u0000-\u001f\u007f-\u009f]+/g,' ').replace(/\s+/g,' ').trim()).slice(0,200).join(''):'';
 const profile=typeof args.assignee==='string'&&profileName.test(args.assignee)?args.assignee:null;
 return title&&profile?{id:data.task_id,title,profile}:null;
}
// The whiteboard a Step drew (#5051): gtmworks's tools that make and change one answer with its id and those of what they made
// and changed on it (#5242, short, as an Agent is told them), which is all that is told of it. Its name, and how its nodes stand, are
// read by whoever reads the chat, by their own right, so nothing of a private board shows in a Team chat.
const boardTool=/^whiteboard_(make|change)$/; const boardId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const thingId=/^[0-9a-f-]{8,36}$/;
/** @param {string} tool @param {unknown} content @returns {{whiteboard:string,whiteboardThings?:string[]}|null} */
function boardDrawn(tool,content) {
 const data=boardTool.test(tool)?parsed(content):null;
 if(typeof data?.whiteboard!=='string'||!boardId.test(data.whiteboard)) return null;
 const things=[[{id:data.central}],data.made,data.changed].flatMap(list=>Array.isArray(list)?list.flatMap(one=>typeof one?.id==='string'&&thingId.test(one.id)?[one.id]:[]):[]);
 return {whiteboard:data.whiteboard,...(things.length?{whiteboardThings:things}:{})};
}
// The question a Step left for a person (#5559), by its id alone: what it asks and how it stands are read by whoever reads the chat, by
// their own right. One that a call withdrew or closed is drawn where it was left.
/** What a call left that its reply draws as a card: a whiteboard or a question. @param {string} tool @param {unknown} content
 * @returns {{whiteboard?:string,whiteboardThings?:string[],question?:number}|null} */
export function cardLeft(tool,content) {
 if(tool!=='gtmworks_question') return boardDrawn(tool,content);
 const data=parsed(content);
 return data?.state==='open'&&Number.isSafeInteger(data.question)&&data.question>0?{question:data.question}:null;
}
// The Apps the main Agent gave that wait for a sign-in (#1135): gtmworks's plugin answers its give tool, and its make tool
// for the Agent it made, with each App given and its state (lib/engine/gtmworks-plugin/__init__.py give_apps,
// make_agent). An App given as its entry only waits for the Administrator to sign that Agent in, which the
// Conversation offers under the reply (app/conversation-thread.tsx). Read from the session, as every step is; the profile
// stays on the server, which names the Agent it is (lib/conversation-messages.ts).
const appTools=new Set(['gtmworks_give_apps','gtmworks_make_agent']);
/** @param {unknown} content @returns {{app:string,profile:string}[]} */
function appsWaiting(content) {
 const data=parsed(content);
 if(!data||typeof data!=='object'||data.success!==true) return [];
 const agents=Array.isArray(data.given)?data.given:typeof data.profile==='string'?[{profile:data.profile,apps:data.apps}]:[];
 return agents.flatMap(agent=>typeof agent?.profile==='string'&&profileName.test(agent.profile)&&Array.isArray(agent.apps)
  ?agent.apps.filter(one=>one?.state==='sign_in'&&typeof one.app==='string'&&appKey.test(one.app)).map(one=>({app:one.app,profile:agent.profile})):[]);
}
// The Engine's own connections tool.
const connectionsTool='manage_connections';
// The Apps a box asked to connect (#4561): Hermes's connections tool answers with each and its state, once the card closed. The
// box stays in the reply, connected, or to be pressed later (app/conversation/app-box.tsx). `card`: the Engine's own id of the
// card, which tells one box of an App from another (#4650).
/** @param {unknown} content @returns {{app:string,card:string,connected:boolean}[]} */
function appsAsked(content) {
 const answer=parsed(content); const targets=answer?.targets; const card=typeof answer?.op_id==='string'?answer.op_id.slice(0,120):'';
 return (Array.isArray(targets)?targets:[]).flatMap(one=>one?.kind==='mcp'&&one.action==='enable'&&appKey.test(String(one.name))?[{app:String(one.name),card,connected:one.state==='connected'}]:[]);
}
// The Agent the main Agent made (#1548): gtmworks's plugin answers its make tool with the new Agent's profile and the
// Apps it was given (lib/engine/gtmworks-plugin/__init__.py make_agent), so the reply carries the Agent's card. The
// profile stays on the server, which draws the card from the Agent's row the reader sees (lib/conversation-steps.ts).
const makeTool='gtmworks_make_agent'; const madeProfile=/^ag-[0-9a-f]{32}$/;
// Each App comes with the state the tool gave it (`working`, `sign_in`, or `had`), which the card names beside it (#2517).
const givenStates=new Set(['working','sign_in','had']);
/** @param {unknown} content @returns {{profile:string,apps:{app:string,state:'working'|'sign_in'|'had'}[]}|null} */
function agentMade(content) {
 const data=parsed(content);
 if(!data||typeof data!=='object'||data.success!==true||typeof data.profile!=='string'||!madeProfile.test(data.profile)) return null;
 const apps=Array.isArray(data.apps)?data.apps.flatMap(one=>typeof one?.app==='string'&&appKey.test(one.app)&&givenStates.has(one.state)?[{app:one.app,state:/** @type {'working'|'sign_in'|'had'} */(one.state)}]:[]):[];
 return {profile:data.profile,apps};
}
// A call made through Hermes's bridge (#1453; v0.23.0 tools/tool_search.py, tools/tool_labels.py BRIDGE_TOOL_NAMES,
// labels_for_call): `tool_call` runs the calls it carries, in `arguments.calls[]` (each a name and its arguments) or, with
// no `calls`, the arguments themselves as one call. Each is a step of its own, named and previewed as the same call made
// directly, so a Routine or a Card made through it is carried as one made directly. The Engine keeps one tool message for
// the whole call (docs/engine-probes/bridge-call.md): for a local tool, which the bridge takes one at a time, it holds
// that tool's own result; for a batch of connector calls (connectors__…), one result for each call in order, under
// `results[]` by `index`, each its `response` or its `error`. The steps of a call whose calls cannot be read are none, as
// a tool with no name is no step.
export const bridgeCall='tool_call'; export const bridgeTools=new Set([bridgeCall,'tool_search','tool_describe']);
export const connectorCall=/^connectors__/;
/** @param {unknown} raw @returns {{tool:string,args:unknown,position:number}[]} */
export function callsInside(raw) {
 const args=parsed(raw);
 if(!args||typeof args!=='object'||Array.isArray(args)) return [];
 const given=args.calls===undefined||args.calls===null?args:parsed(args.calls);
 const entries=Array.isArray(given)?given:given&&typeof given==='object'?[given]:[];
 return entries.map((entry,position)=>({tool:typeof entry?.name==='string'?entry.name.trim():'',args:entry?.arguments,position}));
}
// What each call drawn from a bridge call answered: its own result in a connector batch, found by its position in the
// whole call, the message's for a local call (a batch of several local calls is refused as a whole, and each reads that
// refusal).
/** @param {unknown} content @param {boolean} batch @param {{position:number}[]} drawn @returns {unknown[]} */
// A bridge call that failed as a whole, `success: false` with no answer of each call, fails each call it carried (#1329),
// live (lib/engine/turns.mjs) and in the read alike.
/** @param {unknown} content */
export const failedWhole=content=>{ const data=parsed(content); return !!data&&typeof data==='object'&&!Array.isArray(data)&&!Array.isArray(data.results)&&data.success===false; };
export function answersInside(content,batch,drawn) {
 const data=parsed(content);
 const results=batch&&data&&typeof data==='object'&&Array.isArray(data.results)?data.results:null;
 return drawn.map(({position})=>{
  if(!results) return content;
  const entry=results.find(one=>one?.index===position);
  return !entry||'error' in entry?{error:entry?.error??'no result'}:entry.response;
 });
}
// A tool is a step when its name is a tool's name and does not name the Engine (live too, lib/engine/runs.mjs).
/** @param {unknown} tool @returns {tool is string} */
export const stepTool=tool=>typeof tool==='string'&&toolName.test(tool)&&!/hermes/i.test(tool);
/** The calls one stored tool call is drawn as: itself, or those the Engine's bridge carries; none for what is no Step.
 * @param {any} call @returns {{inside:{tool:string,args:unknown,position:number}[]|null,drawn:{tool:string,args:unknown,position:number}[]}} */
function drawnCalls(call) {
 const tool=call?.function?.name;
 if(!stepTool(tool)) return {inside:null,drawn:[]};
 const inside=tool===bridgeCall?callsInside(call.function.arguments):null;
 return {inside,drawn:inside?inside.filter(one=>stepTool(one.tool)&&!bridgeTools.has(one.tool)):[{tool,args:call.function.arguments,position:0}]};
}
/** The tools of the Steps a stored message made, in order, each with its call's id, as `stepsBetween` lists them (#5523).
 * @param {any} message @returns {{tool:string,call:unknown}[]} */
export const stepsOfRow=message=>{
 const calls=message?.role==='assistant'?parsed(message.tool_calls):null;
 return Array.isArray(calls)?calls.flatMap(call=>drawnCalls(call).drawn.map(one=>({tool:one.tool,call:call.id}))):[];
};
// With `details` (#1475), each step also carries what it opens to (lib/step-detail.mjs): its arguments, its answer and how
// long it took, from the call's message to its answer's on Hermes's clock. Only the read of one Step asks for them, so a
// page of messages never carries them. `profile`: the Agent's, for what a file call opens to.
/** @param {any[]} messages @param {{details?:boolean,profile?:string}} [options] @returns {import('../engine.mjs').SessionTurn[]} */
function turnsOf(messages,{details=false,profile}={}) {
 /** @type {(import('../engine.mjs').SessionTurn&{last:number,calls:Map<string,{from:number,inside:{position:number}[]|null,batch:boolean,at:number}>,asked:unknown[]})[]} */
 const turns=[];
 for(const message of messages) {
  const at=Number(message?.timestamp);
  if(message?.role==='user'&&message.display_kind!=='hidden'&&!engineNote(message)&&!queuedRow(message)&&Number.isFinite(at)) { turns.push({at,seconds:0,steps:[],last:at,calls:new Map(),asked:[]}); continue; }
  const turn=turns.at(-1); if(!turn) continue;
  if(Number.isFinite(at)&&at>turn.last) turn.last=at;
  if(message?.role==='assistant') for(const call of Array.isArray(parsed(message.tool_calls))?parsed(message.tool_calls):[]) {
   const {inside,drawn}=drawnCalls(call);
   if(!drawn.length) continue;
   if(typeof call.id==='string') turn.calls.set(call.id,{from:turn.steps.length,inside:inside&&drawn,batch:connectorCall.test(inside?.[0]?.tool??''),at});
   // Hermes labels each bridge call in the read, one label for each call it carries in order (#1329); a direct call's
   // read carries none, and its step keeps its name.
   const given=typeof call.id==='string'?message.tool_call_labels?.[call.id]:null; const labels=Array.isArray(given)?given:[];
   for(const one of drawn) {
    const label=labels[one.position]?.name===one.tool?labelText(labels[one.position]):null;
    turn.asked.push(one.args); turn.steps.push({tool:one.tool,preview:previewOf(one.args,one.tool),state:'started',...(label?{label}:{}),
     ...(details?{detail:stepDetail({tool:one.tool,args:one.args,ended:false,failed:false,profile})}:{})});
   }
  }
  if(message?.role==='tool'&&turn.calls.has(message.tool_call_id)) {
   const {from,inside,batch,at:called}=/** @type {{from:number,inside:{position:number}[]|null,batch:boolean,at:number}} */(turn.calls.get(message.tool_call_id));
   const answers=inside?answersInside(message.content,batch,inside):[message.content];
   const whole=!!inside&&failedWhole(message.content);
   // A bridge call refused as a whole gives every call it carried the same answer: its error line is read once (#1640).
   const wholeError=whole?errorLine(message.content):null;
   const answered=at;
   answers.forEach((content,index)=>{
    const place=from+index; const step=turn.steps[place];
    step.state=whole||failedResult(step.tool,content,!!inside)?'failed':'done';
    const answer=whole?message.content:content;
    // A box for a sign-in or a code that closed with none (#5402) is a person's answer, not a Step that failed: its own line says so.
    const signIn=step.tool===vaultTool?signInEnded(parsed(turn.asked[place]),answer):null;
    if(signIn) { step.signIn=signIn; step.state='done'; }
    // A failed Step says why under its row, without opening it (#1640): the first line of the Engine's error.
    if(step.state==='failed') { const error=whole?wholeError:errorLine(answer); if(error) step.error=error; }
    if(details) step.detail=stepDetail({tool:step.tool,args:turn.asked[place],answer,ended:true,failed:step.state==='failed',
     seconds:Number.isFinite(called)&&Number.isFinite(answered)?answered-called:null,profile});
    if(step.state==='failed'&&sandboxDown(content)) step.sandbox=true;
    if(step.state!=='done') return;
    const routine=step.tool===scheduleTool&&parsed(turn.asked[place])?.action==='create'?routineMade(content)
     :step.tool===agentRoutineTool?routinePut(content):null;
    if(routine) step.routine=routine;
    const webhook=step.tool===webhookTool?webhookMade(content):null;
    if(webhook) step.webhook=webhook;
    const card=step.tool===cardTool?cardMade(turn.asked[place],content):null;
    if(card) step.card=card;
    Object.assign(step,cardLeft(step.tool,content));
    const signIns=appTools.has(step.tool)?appsWaiting(content):[];
    if(signIns.length) step.signIns=signIns;
    const apps=step.tool===connectionsTool?appsAsked(content):[];
    if(apps.length) step.apps=apps;
    // The Skill (#4563) or the plugin (#4564) a box offered, as its card closed: installed, left to be pressed later, or why it cannot be.
    const skills=step.tool===skillTool?skillsOffered(parsed(content)):[];
    if(skills.length) step.skills=skills;
    const plugins=step.tool===pluginTool?pluginsOffered(parsed(content)):[];
    if(plugins.length) step.plugins=plugins;
    const made=step.tool===makeTool?agentMade(content):null;
    if(made) step.made=made;
   });
  }
 }
 return turns.map(({at,last,steps})=>({at,seconds:Math.round(last-at),steps}));
}
// A session the Engine answers in place of the one asked (#3400): its messages read and its resume both run the pinned release's
// resolve_resume_session_id (hermes_state_messages.py), which walks parent_session_id forward to the deepest child holding
// messages and passes over a sub-agent's child only by the `_delegate_from` mark on its model_config. A live sub-agent row was
// seen without it (docs/engine-probes/conversation-socket.md, section 8), so the child the Engine went to is asked for its own
// `source`, the row's fact that does not depend on that mark. True when it is a sub-agent's, false when it is any other (a
// compressed session's continuation), null when the Engine could not say, which is never taken as this session's.
/** @param {any} connection @param {string} asked @param {string} answered @returns {Promise<boolean|null>} */
export async function strayedTo(connection,asked,answered) {
 if(answered===asked) return false;
 const record=await readSessionRecord(connection,answered);
 return record.state==='found'?record.source==='subagent':null;
}
// A Conversation opens on the last messages its Engine session holds (#875), one page of 50 at a time, the 50 before
// for scrolling back (the Engine's own routes as the probe measured them, docs/engine-probes/conversation-read.md):
// `order=latest&limit=50&offset=`, with compacted messages asked for so a person's older words are still theirs. Images
// are not inlined (#880, `inline_images=false`), so one page stays kilobytes and under the transport's 4 MB bound. The
// pinned release keeps a person's message as text anyway, each image a line naming the file it committed (#1316,
// agent/session_persistence.py _durable_content), and each image is read on its own from there (files.mjs
// readPersonImage). A page that starts in
// the middle of a turn also asks for the page before it, so the first reply on it can carry the call its turn made;
// only the requested page is drawn.
// shortcut: a turn longer than `turnPages` pages loses the tool calls before them.
const messagePage=50;
// The most pages read back to the start of a turn that began before the page (#1408): 500 messages.
const turnPages=10;
// A 404 is a session the plugin's route does not hold only when the route itself answers it (plugin_api.py
// session_messages, "Session not found"); a 404 of a dashboard serving no such route (the plugin not loaded on the
// profile, or an earlier one) says nothing of the session: it cannot be read now, and is read again (#3534 review).
/** @param {Response} response @param {any} result */
export const pageMissing=(response,result)=>response.status===404&&result?.detail==='Session not found';
// Each page is read with gtmworks's plugin (#3534, gtmworks-plugin/session_reads.py, docs/engine-probes/session-read.md):
// the Engine's own read of a session but for one step, so it lands where the Conversation's next Turn would be written
// and never in a sub-agent's session, whose row the Engine walks into when it lost its mark and whose empty row stops the
// Engine's walk short of the Conversation's own continuation. It answers as the Engine's route answers `order=latest`.
/** @param {{profile:string}} connection @param {string} session @param {number} offset @param {number} limit @param {{compacted?:boolean}} [options] */
export const pagePath=(connection,session,offset,limit,{compacted=true}={})=>`/api/plugins/gtmworks/session-messages${query(connection.profile)}&session=${encodeURIComponent(session)}&limit=${limit}&offset=${offset}&include_compacted=${compacted}&inline_images=false`;
const sessionLike=session=>typeof session==='string'&&sessionIdLike.test(session)&&!session.includes('..');
/** The session the Conversation's next Turn belongs in, as gtmworks's plugin reads it (#3534): where the page reads its
 * messages, never a sub-agent's session. A resume the Engine took elsewhere is checked against it (turns/open.mjs).
 * @param {any} connection @param {string} session
 * @returns {Promise<{state:'found',session:string}|{state:'missing'|'refused'|'unreachable'}>} */
export async function readSessionTip(connection,session) {
 if(!sessionLike(session)) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,pagePath(connection,session,0,1),{timeout:requestTime});
  if(pageMissing(response,result)) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  return typeof result?.session_id==='string'&&sessionIdLike.test(result.session_id)?{state:'found',session:result.session_id}:{state:'unreachable'};
 } catch { return {state:'unreachable'}; }
}
// A Conversation's session made ready for the Engine's resume (#3558, gtmworks-plugin/session_reads.py restore_marks): the
// Engine's resume walks to a sub-agent's session whose row lost its `_delegate_from` mark, as its read does; the plugin gives
// each such row on the walk its mark back with the Engine's own write, and answers the session the resume now lands on.
// `missing` for a session the plugin's route does not hold; any other failure says only that it was not made ready.
/** @param {{address:string,key:string,managementAddress?:string,profile:string}} connection @param {string} session
 * @returns {Promise<{state:'found',session:string,marked:string[]}|{state:'missing'|'unreachable'|'refused'}>} */
export async function restoreSessionMarks(connection,session) {
 if(!sessionLike(session)) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,'/api/plugins/gtmworks/session-marks',{method:'POST',body:{profile:connection.profile,session},timeout:requestTime});
  if(pageMissing(response,result)) return {state:'missing'};
  if(!response.ok) return {state:isOlder(response)?'older':response.status>=500?'unreachable':'refused'};
  if(typeof result?.session_id!=='string'||!sessionIdLike.test(result.session_id)) return {state:'unreachable'};
  return {state:'found',session:result.session_id,marked:Array.isArray(result.marked)?result.marked.filter(id=>typeof id==='string'):[]};
 } catch { return {state:'unreachable'}; }
}
// A row's own id in the Engine's store (#3301): the pages before and after are asked for by how many rows are newer, so a
// row written between their reads (a resumed socket's session_meta, a turn going on) moves them by one, and their edge
// rows are ones already read. Those are dropped by this id; a row without one is always kept.
/** @param {any} message */
const rowId=message=>message?.message_uid??message?.id??null;
/** The rows of `page` that are not among `read` already. @param {any[]} page @param {any[]} read */
const unseen=(page,read)=>{ const seen=new Set(read.map(rowId)); return page.filter(message=>{ const id=rowId(message); return id===null||!seen.has(id); }); };
// A summary the Engine wrote alone, hidden, is read past: a Team chat's Turn goes on through it (lib/team-chat-steps.ts, #5142).
/** @param {any} message */
// A row the Engine queued starts none until its own Turn begins, and one queued before a steer is read back past it (#5168).
// Nor does a request restated after a compaction, but for one that names its original, which it stands in the place of (#5220).
const startsTurn=message=>beginsTurn(message)&&!restatesUnnamed(message);
/** `enough(rows,from)` (#5142): whether the rows from `from` on are enough for the reader. With it the page answered reaches back,
 * over the rows already read and then a page more at a time, to the newest start of a turn from which they are; when none is, to
 * the oldest start the read met, or over every row it read where the session began or `turnPages` ended it with no start met.
 * The next page begins past `rows` rows either way. `wants(rows,from)`: whether the page, which begins at `from`, needs
 * older rows read beside it than its first turn's.
 * @param {any} connection @param {string} session
 * @param {{offset?:number,limit?:number,first?:any,enough?:((rows:any[],from:number)=>boolean)|null,wants?:((rows:any[],from:number)=>boolean)|null}} [page]
 * @returns {Promise<import('../engine.mjs').SessionMessagesRead>} */
export async function readSessionMessages(connection,session,{offset=0,limit=messagePage,first=null,enough=null,wants=null}={}) {
 const none=state=>({state,messages:null,prefix:[],suffix:[],more:false});
 if(typeof session!=='string'||!sessionIdLike.test(session)||session.includes('..')) return none('missing');
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>messagePage) return none('unreachable');
 if(!reachable(connection)) return none('unreachable');
 const read=async(from,size)=>{
  const {response,result}=await manage(connection,pagePath(connection,session,from,size),{timeout:requestTime});
  return {response,result};
 };
 try {
  // The newest page the caller was already given with the session (bot-chat.mjs) is not read again.
  const {response,result}=first&&offset===0?{response:{ok:true,status:200},result:first}:await read(offset,limit);
  if(pageMissing(response,result)) return none('missing');
  if(!response.ok) return none(refusal(response));
  if(!Array.isArray(result?.messages)) return none('unreachable');
  // The read lands where the session's next Turn would be written (#3400): a session another one carries on is read at its
  // tip. The plugin's read never lands in a sub-agent's session (#3534); should a read still land in one, its rows are never
  // this session's (the guard of #3447). One whose session cannot be told is not drawn either, but is not told as a
  // sub-agent's.
  const strayed=typeof result.session_id==='string'?await strayedTo(connection,session,result.session_id):false;
  if(strayed!==false) return strayed?{...none('unreachable'),strayed:true}:none('unreachable');
  const messages=result.messages;
  // A page read for context is the same session's as the page, or adds nothing: the Engine may land elsewhere between reads.
  const same=page=>page?.session_id===result.session_id&&Array.isArray(page?.messages);
  // The pages before are read back to the turn's start (#1408), so a turn longer than a page keeps all its steps and a
  // turn cut off before it replied is known as a person's; at most `turnPages` of them, past which its start is not
  // known and the turn is not taken as cut. The start is any row read before the page, seldom the oldest one (#5142).
  // Each page is asked for past every row the pages before read, those dropped as already read included, so a row written
  // meanwhile costs the climb that one row and not one on each page after it (#3301 review).
  // The original of a restated request that names none is read back to as well, past a message sent in between (#4624), so it
  // is drawn once.
  // A page short of a whole one is the session's first: there is none before it.
  let prefix=[], climbed=0, pages=0, started=startsTurn(messages[0]), top=messages.length<limit;
  // How many rows the page answers, counted from its newest, and whether they are enough.
  let answered=messages.length, met=!enough||enough(messages,0);
  try {
   for(;pages<turnPages&&!top&&(!started||!met||wantsOriginal([...prefix,...messages])||wants?.([...prefix,...messages],prefix.length));pages++) {
    const before=await read(offset+messages.length+climbed,messagePage);
    if(!before.response.ok||!same(before.result)) break;
    climbed+=before.result.messages.length;
    const older=unseen(before.result.messages,[...prefix,...messages]);
    prefix=[...older,...prefix]; top=before.result.messages.length<messagePage;
    for(let at=older.length-1;at>=0&&!(started&&met);at--) {
     if(!startsTurn(older[at])) continue;
     started=true;
     if(!met) { answered=prefix.length-at+messages.length; met=enough([...prefix,...messages],at); }
    }
   }
  } catch { /* The page still reads; its first turn may only lack steps. */ }
  if(!met&&(top||pages===turnPages&&answered===messages.length)) answered=prefix.length+messages.length;
  // A turn can also cross the newer edge: the page's last words may be interim and its reply on the page after it. The
  // first page after is read for context, never drawn, so the reply is drawn once (on the newer page). The oldest page is
  // short of a whole one and still has newer messages after it, so it reads them too: without them a turn that goes on
  // past its end would look ended there, and be drawn as cut off (#1408).
  // Rows written since the page was read move the page after it newer by as many (#3301): when the page's rows have their
  // ids, it is read on into the page by a page more, so the rows just after the page are still in it, and the page's own
  // rows are dropped by their ids. A session that gains more than a page meanwhile still skips rows.
  let suffix=[];
  if(offset>0) {
   try {
    const anchored=messages.length>0&&rowId(messages.at(-1))!==null;
    const after=await read(Math.max(0,offset-limit),anchored?Math.min(offset,limit)+limit:limit);
    if(after.response.ok&&same(after.result)) suffix=unseen(after.result.messages,[...prefix,...messages]);
   } catch { /* The page still reads; its last turn may draw interim words. */ }
  }
  // The three are read as one (#4624): a request restated after a compaction may have its original on another of them.
  const live=liveRows([...prefix,...messages,...suffix]); const end=prefix.length+messages.length; const from=end-answered;
  // A message the Engine queued stands after the Turn it waits for (#5168), which may be on another of the three: the page
  // after this one is asked for past the rows the Engine gave (`rows`), not past those drawn here.
  const [before,own,after]=queuedLast([live.slice(0,from),live.slice(from,end),live.slice(end)]);
  return {state:'found',messages:own,prefix:before,suffix:after,rows:answered,more:from>0||!top};
 } catch { return none('unreachable'); }
}

// How far back a session is read a page at a time.
// shortcut: only the last 20 pages (1,000 messages); a match that names no one message (`findSessionMessage`) is not found
// further back.
const searchedPages=20;
// The session's pages as a page shows them, from the newest back, each handed to `each` until it answers something other
// than undefined (that answer is the read's), a page short of a whole one ends the session (`done`), or the searched pages
// are read. Shared by the search and the read of every message.
/** @template T @param {any} connection @param {string} session @param {(messages:any[],page:number)=>T|undefined} each @param {()=>T} done
 * @param {number} [timeout] how long each page may take @returns {Promise<T|{state:'missing'|'refused'|'unreachable'}>} */
async function eachPage(connection,session,each,done,timeout=requestTime) {
 if(!sessionLike(session)) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  for(let page=0;page<searchedPages;page++) {
   const {response,result}=await manage(connection,pagePath(connection,session,page*messagePage,messagePage),{timeout});
   if(pageMissing(response,result)) return {state:'missing'};
   if(!response.ok) return {state:refusal(response)};
   if(!Array.isArray(result?.messages)) return {state:'unreachable'};
   const answer=each(result.messages,page);
   if(answer!==undefined) return answer;
   if(result.messages.length<messagePage) break;
  }
  return done();
 } catch { return {state:'unreachable'}; }
}
/** The rows a session holds now, those a compaction archived left out, oldest first: read from the newest page back until
 * `enough(rows)` says the rows read so far are, the session begins, or `most` pages are read (#5444). They are the rows the
 * Engine's socket lists whole in one answer (`session.history`), which a long session's is too long to be taken.
 * shortcut: a read of 50 rows at a time, so a message thousands back takes a read for each 50 after it.
 * @param {any} connection @param {string} session @param {(rows:any[])=>boolean} enough @param {number} [most]
 * @returns {Promise<{state:'found',rows:any[]}|{state:'missing'|'refused'|'unreachable'}>} */
export async function readRowsBack(connection,session,enough,most=Infinity) {
 if(!sessionLike(session)) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  /** @type {any[]} */ let read=[]; let rows=read;
  for(let page=0,offset=0;page<most;page++) {
   const {response,result}=await manage(connection,pagePath(connection,session,offset,messagePage,{compacted:false}),{timeout:requestTime});
   if(pageMissing(response,result)) return {state:'missing'};
   if(!response.ok) return {state:refusal(response)};
   if(!Array.isArray(result?.messages)) return {state:'unreachable'};
   offset+=result.messages.length;
   read=[...unseen(result.messages,read),...read]; rows=liveRows(read);
   if(enough(rows)||result.messages.length<messagePage) break;
  }
  return {state:'found',rows};
 } catch { return {state:'unreachable'}; }
}
// One message of a session, the newest that `matches`, as a page shows it (#880): the file a reply names, or the image a person
// sent, is found again from the Engine's own message each time a person opens it, never from a copy. `offset` is how many
// messages are newer than it now. A match that is of one message names it (`named`, #4414): by the number the page draws it
// under (`message`, or up to `below` under it) or by its row, and gtmworks's plugin finds it however long ago it was written
// (gtmworks-plugin/session_reads.py find). Any other match is walked for, from the newest page back, and so is every one on an
// Engine whose plugin lacks the read.
/** @param {any} connection @param {string} session @param {(message:any)=>boolean} matches @param {{message?:number,below?:number,row?:number}} [named]
 * @param {number} [timeout] how long each read of the walk may take
 * @returns {Promise<{state:'found',message:any,offset:number}|{state:'missing'|'refused'|'unreachable'}>} */
export async function findSessionMessage(connection,session,matches,named,timeout=requestTime) {
 if(named) {
  if(!sessionLike(session)) return {state:'missing'};
  if(!reachable(connection)) return {state:'unreachable'};
  try {
   const asked=Object.entries(named).map(([name,value])=>`&${name}=${value}`).join('');
   const {response,result}=await manage(connection,`/api/plugins/gtmworks/session-message${query(connection.profile)}&session=${encodeURIComponent(session)}${asked}&inline_images=false`,{timeout:requestTime});
   if(pageMissing(response,result)) return {state:'missing'};
   if(response.status!==404) {
    if(!response.ok) return {state:refusal(response)};
    if(!Array.isArray(result?.found)) return {state:'unreachable'};
    const found=result.found.map((/** @type {any} */ each)=>({...each,message:liveRows([each?.message])[0]})).find((/** @type {any} */ each)=>matches(each.message));
    return found?{state:'found',message:found.message,offset:found.offset}:{state:'missing'};
   }
  } catch { return {state:'unreachable'}; }
 }
 return eachPage(connection,session,(messages,page)=>{
  const live=liveRows(messages); const at=live.findLastIndex(matches);
  return at>=0?{state:/** @type {const} */('found'),message:live[at],offset:page*messagePage+messages.length-1-at}:undefined;
 },()=>({state:/** @type {const} */('missing')}),timeout);
}
// The rows of a session its files are listed from (#1331), oldest first, however long it is (#4482): gtmworks's plugin reads it
// whole and answers those rows alone (gtmworks-plugin/session_reads.py files). They draw the session's files as its every
// message would, and nothing else of it. They hold every message with words of a person's or the Agent's, so a branch is
// counted from them too (lib/conversation-branch.ts). An Engine whose plugin lacks the read is asked for the
// newest pages, so there a file past the newest 1,000 messages is not listed: `whole` is false.
/** @param {any} connection @param {string} session
 * @returns {Promise<{state:'found',messages:any[],whole:boolean}|{state:'missing'|'refused'|'unreachable'}>} */
export async function readSessionFiles(connection,session) {
 if(!sessionLike(session)) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  /** @type {any[]} */ let messages=[];
  for(;;) {
   const {response,result}=await manage(connection,`/api/plugins/gtmworks/session-files${query(connection.profile)}&session=${encodeURIComponent(session)}&skip=${messages.length}`,{timeout:requestTime});
   if(pageMissing(response,result)) return {state:'missing'};
   if(response.status===404) return readNewestMessages(connection,session);
   if(!response.ok) return {state:refusal(response)};
   if(!Array.isArray(result?.messages)) return {state:'unreachable'};
   messages=[...result.messages,...messages];
   if(result.more!==true||!result.messages.length) return {state:'found',messages:liveRows(messages),whole:true};
  }
 } catch { return {state:'unreachable'}; }
}
// The newest 1,000 messages of a session (`searchedPages`) as a page shows them (no image inlined), oldest first, and whether
// they are all of it.
/** @param {any} connection @param {string} session
 * @returns {Promise<{state:'found',messages:any[],whole:boolean}|{state:'missing'|'refused'|'unreachable'}>} */
async function readNewestMessages(connection,session) {
 /** @type {any[][]} */ const pages=[];
 return eachPage(connection,session,messages=>{ pages.unshift(messages); return undefined; },()=>({state:/** @type {const} */('found'),messages:liveRows(pages.flat()),whole:pages.flat().length<searchedPages*messagePage}));
}
// The tool calls of the turn that starts at `from` and reaches `to`, in order, as a reply's steps (#875): the session's
// own assistant messages beside it, never matched to it by time. Null when the turn made none.
/** @param {any[]} messages @param {number} from @param {number} to @param {{details?:boolean,profile?:string}} [options] @returns {{list:import('../engine.mjs').RunStep[],seconds:number}|null} */
export function stepsBetween(messages,from,to,options={}) {
 const turn=turnsOf(messages.slice(from,to+1),options)[0];
 return turn?.steps.length?{list:turn.steps,seconds:turn.seconds}:null;
}

// A session's token use (#347), its detail's, read on its own request (ADR 0030): null when the Engine does not know the
// session or cannot be asked.
/** @param {any} connection @param {string} session @returns {Promise<import('../engine.mjs').SessionUsage|null>} */
export async function readSessionUsage(connection,session) {
 if(typeof session!=='string'||!sessionIdLike.test(session)||session.includes('..')||!reachable(connection)) return null;
 try {
  const {response,result}=await manage(connection,`/api/sessions/${encodeURIComponent(session)}${query(connection.profile)}`,{timeout:requestTime});
  return response.ok?usageOf(result):null;
 } catch { return null; }
}

// The Engine's own row of one session (#2009): the `source` it was made under and the moment it started, as its detail
// route answers them (v0.23.0 hermes_cli/web_routers/sessions.py get_session_detail, hermes_state_sessions.py
// get_session). A session the foreign importer made carries its app's own label, `claude-code` or `codex-cli`
// (hermes_state_portability.py import_foreign_history, hermes_cli/foreign_sessions.py _SOURCE_DB_NAMES), where a
// Conversation's own Turn session is the socket's. Its start is the import's: the importer's row carries none, so
// _import_session_row takes the clock at import. Missing when the Engine holds no such session on this profile; the
// numbers are null when its answer has none.
/** @param {any} connection @param {string} session
 * @returns {Promise<{state:'found',source:string|null,startedAt:number|null}|{state:'missing'|'unreachable'}>} */
export async function readSessionRecord(connection,session) {
 const none=state=>({state});
 if(typeof session!=='string'||!sessionIdLike.test(session)||session.includes('..')||!reachable(connection)) return none('unreachable');
 try {
  const {response,result}=await manage(connection,`/api/sessions/${encodeURIComponent(session)}${query(connection.profile)}`,{timeout:requestTime});
  if(response.status===404) return none('missing');
  if(!response.ok) return none('unreachable');
  const started=Number(result?.started_at);
  return {state:'found',source:typeof result?.source==='string'&&result.source?result.source:null,startedAt:Number.isFinite(started)&&started>0?started:null};
 } catch { return none('unreachable'); }
}

// What one session runs on (#5604): its model, its Provider and its thinking level, as the Engine keeps them on the session's row
// (`model`, and `model_config` as JSON, v1.1.0 tui_gateway/agent_factory.py _persist_live_session_runtime) and restores them on a
// resume. A session given neither names no Provider, only the one its calls are counted under (`billed`), which for an endpoint
// of the profile's own is not its name; and `effort` is null, as it thinks as its Agent's profile says. A socket's resume answers before
// the session's agent is built and says no level then, so it is read here (docs/engine-probes/conversation-choice.md).
/** @param {any} connection @param {string} session
 * @returns {Promise<{state:'found',model:string|null,provider:string|null,billed:string|null,effort:string|null}|{state:'missing'|'unreachable'}>} */
export async function readSessionRuntime(connection,session) {
 if(typeof session!=='string'||!sessionIdLike.test(session)||session.includes('..')||!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,`/api/sessions/${encodeURIComponent(session)}${query(connection.profile)}`,{timeout:requestTime});
  if(response.status===404) return {state:'missing'};
  if(!response.ok||!result||typeof result!=='object') return {state:'unreachable'};
  let kept=result.model_config; if(typeof kept==='string') { try { kept=JSON.parse(kept); } catch { kept=null; } }
  const text=(/** @type {unknown[]} */ ...values)=>/** @type {string|undefined} */(values.find(value=>typeof value==='string'&&value.trim()&&value.length<=200))??null;
  const thinking=kept?.reasoning_config;
  return {state:'found',model:text(kept?.model,result.model),provider:text(kept?.provider),billed:text(result.billing_provider),effort:thinking?.enabled===false?'none':knownEffort(thinking?.effort)};
 } catch { return {state:'unreachable'}; }
}

// Whether the Engine still holds one session (#881): the slow drift check confirms each session the paged list did not
// show before its row is forgotten, since a session that moved between pages while the list was read is not gone.
// `missing` only when the Engine answers 404 for it on its profile; anything else is `unreachable`.
/** @param {any} connection @param {string} session @returns {Promise<'found'|'missing'|'unreachable'>} */
export async function sessionHeld(connection,session) {
 if(typeof session!=='string'||!sessionIdLike.test(session)||session.includes('..')||!reachable(connection)) return 'unreachable';
 try {
  const {response}=await manage(connection,`/api/sessions/${encodeURIComponent(session)}${query(connection.profile)}`,{timeout:requestTime});
  return response.ok?'found':response.status===404?'missing':'unreachable';
 } catch { return 'unreachable'; }
}

/** @returns {Promise<import('../engine.mjs').SessionRead>} */
export async function readSession(connection,session) {
 const none=state=>({state,turns:null,usage:null});
 if(typeof session!=='string'||!sessionIdLike.test(session)||session.includes('..')) return none('missing');
 if(!reachable(connection)) return none('unreachable');
 try {
  // The session's token use (#347) is its detail's, read beside the messages; unknown when it cannot be read.
  const totals=manage(connection,`/api/sessions/${encodeURIComponent(session)}${query(connection.profile)}`,{timeout:requestTime})
   .then(({response,result})=>response.ok?usageOf(result):null,()=>null);
  const messages=[];
  for(let page=0;page<sessionPages;page++) {
   const {response,result}=await manage(connection,`/api/sessions/${encodeURIComponent(session)}/messages${query(connection.profile)}&order=oldest&limit=${sessionPage}&offset=${page*sessionPage}&inline_images=false`,{timeout:requestTime});
   if(response.status===404) return none('missing');
   if(!response.ok) return none(refusal(response));
   if(!Array.isArray(result?.messages)) return none('unreachable');
   messages.push(...result.messages);
   if(result.messages.length<sessionPage) break;
  }
  return {state:'found',turns:turnsOf(queuedLast([liveRows(messages)])[0]),usage:await totals};
 } catch { return none('unreachable'); }
}

// An Agent's token use and cost (#347, #3369, #3996) is its profile's own, never counted by gtmworks: the management
// listener's usage analytics (v0.23.0 GET /api/analytics/usage?profile=&days=, hermes_cli/web_routers/analytics.py),
// summed over the sessions the profile started in the last `days` (1 to 365). A sum Hermes leaves empty is zero. The
// Engine's `estimated_cost` and `actual_cost` are kept in dollars, in total, per day and per model; #32's reason to drop
// them is reversed (#3369), the Engine estimates the cost of the plan, and a period holding a session it could not price
// has no known cost (the session list below). Hermes merges auxiliary usage into its by_model rows, so their sum can pass
// the totals above and is never added to it.
//
// #3996: the same analytics answer carries `total_api_calls`, each day's tokens and API calls, and the top Skills and
// tools; each value the Engine does not report is null, never a guessed zero. The profile's sessions are read once more,
// over the same period, to split its tokens by kind of work from each session's own `source` (and the Bot Chat's title):
// a source the Engine does not name as one of the four is `other`, never guessed into one of them.
const usageKinds = ['conversations', 'teamChat', 'tasks', 'routines', 'other'];
export async function readUsage(connection,days) {
 const none=state=>({state,input:null,output:null,sessions:null,cost:null,actual:null,apiCalls:null,daily:null,models:null,skills:null,tools:null,byKind:null,hours:null,streak:null,failedRun:null});
 if(!Number.isSafeInteger(days)||days<1||days>365) return none('unreachable');
 if(!reachable(connection)) return none('unreachable');
 return profileUsage(connection,days);
}
/** What kind of work a session row was made by: the Engine's own `source`, and the Bot Chat's title. @param {any} row */
export function usageKindOf(row) {
 const source=typeof row?.source==='string'?row.source:'';
 const created=typeof row?.created_source==='string'?row.created_source:'';
 if(source==='kanban') return 'tasks';
 if(source==='cron') return 'routines';
 if(row?.title==='Bot Chat'||source==='bot_room') return 'teamChat';
 if(source==='tui'||created==='tui'||source==='claude-code'||source==='codex-cli') return 'conversations';
 if(source==='local'&&created==='tui') return 'conversations';
 return 'other';
}
/** @param {any} connection @param {number} days */
async function profileUsage(connection,days) {
 const none=state=>({state,input:null,output:null,sessions:null,cost:null,actual:null,apiCalls:null,daily:null,models:null,skills:null,tools:null,byKind:null,hours:null,streak:null,failedRun:null});
 try {
  const {response,result}=await manage(connection,readPath.usage(connection.profile,days),{timeout:requestTime});
  if(response.status===404) return none('missing');
  if(!response.ok) return none(refusal(response));
  const total=value=>value===null||value===undefined?0:count(value)?value:null;
  const money=value=>typeof value==='number'&&Number.isFinite(value)?value:value===null||value===undefined?0:null;
  const [input,output,sessions]=[result?.totals?.total_input,result?.totals?.total_output,result?.totals?.total_sessions].map(total);
  const [cost,actual]=[result?.totals?.total_estimated_cost,result?.totals?.total_actual_cost].map(money);
  const calls=result?.totals?.total_api_calls;
  const apiCalls=calls===undefined?null:total(calls);
  const daily=(Array.isArray(result?.daily)?result.daily:[]).flatMap(row=>{
   if(typeof row?.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.day)) return [];
   const eachSessions=count(row.sessions)?row.sessions:null, eachCost=money(row.estimated_cost);
   const eachInput=count(row.input_tokens)?row.input_tokens:null, eachOutput=count(row.output_tokens)?row.output_tokens:null;
   const eachCalls=count(row.api_calls)?row.api_calls:null;
   return eachSessions===null||eachInput===null||eachOutput===null||eachCalls===null?[]:[{day:row.day,sessions:eachSessions,cost:eachCost,input:eachInput,output:eachOutput,apiCalls:eachCalls}];
  }).sort((a,b)=>b.day.localeCompare(a.day));
  const models=(Array.isArray(result?.by_model)?result.by_model:[]).flatMap(row=>{
   if(typeof row?.model!=='string'||!row.model) return [];
   const [eachInput,eachOutput,eachSessions]=[row.input_tokens,row.output_tokens,row.sessions].map(total);
   return eachInput===null||eachOutput===null||eachSessions===null?[]:[{model:row.model,input:eachInput,output:eachOutput,sessions:eachSessions,cost:money(row.estimated_cost)}];
  });
  if(input===null||output===null||sessions===null) return none('unreachable');
  // The top Skills and tools the Engine reports (#3996), each null when the answer does not carry it.
  const skills=usageSkills(result?.skills), tools=usageTools(result?.tools);
  // The period's sessions are read once: for the sessions the Engine could not price (#3369), for the tokens of each
  // kind of work (#3996) and for the hours they started in (#4041). A list that cannot be read whole leaves all three
  // unknown, never partial. The streak reads the Engine's own failed turns beside it (#4041).
  const [period,ended]=await Promise.all([sessions>0?periodSessions(connection,days):[], outcomeOf(connection)]);
  // What the running plugin cannot say yet is unknown, and the answer says why (#4491).
  const rows=period==='older'?null:period, outcome=ended==='older'?null:ended;
  const older=period==='older'||ended==='older'?{older:true}:{};
  const unpriced=rows===null?null:unpricedOf(rows);
  const byKind=rows===null?null:kindTokens(rows,input+output);
  const hours=rows===null?null:hoursOf(rows);
  const failedRun=outcome===null?null:outcome.lastFailedAt!==null;
  const streak=outcome===null||outcome.lastFailedAt===null?null:Math.max(0,Math.floor(Date.now()/1000/86400)-Math.floor(outcome.lastFailedAt/86400));
  if(!rows||!unpriced||unpriced.any) {
   const allModels=!unpriced||unpriced.unnamed;
   return {state:'found',input,output,sessions,cost:null,actual:null,apiCalls,daily:daily.map(row=>({...row,cost:null})),
    models:models.map(row=>allModels||unpriced.models.has(row.model)?{...row,cost:null}:row),skills,tools,byKind,hours,streak,failedRun,...older};
  }
  return {state:'found',input,output,sessions,cost,actual,apiCalls,daily,models,skills,tools,byKind,hours,streak,failedRun,...older};
 } catch { return none('unreachable'); }
}
// The hours of the day (UTC, 00 to 23) the period's sessions started in (#4041), from the list the Engine already
// answered: one count per session with a start; a row without one is left out, never counted at midnight.
/** @param {any[]} rows @returns {number[]} */
function hoursOf(rows) {
 const hours=Array.from({length:24},()=>0);
 for(const row of rows) {
  const started=Number(row?.started_at);
  if(!Number.isFinite(started)||started<=0) continue;
  hours[new Date(started*1000).getUTCHours()]++;
 }
 return hours;
}
// A profile's latest failed turn, read from gtmworks's plugin on the Engine (#4041): the Engine's analytics answer carries
// no run outcome. Null when the plugin route does not answer, so the streak stays unknown, never "no failed run".
/** @param {any} connection @returns {Promise<{lastFailedAt:number|null}|'older'|null>} */
async function outcomeOf(connection) {
 try {
  const {response,result}=await manage(connection,readPath.usageOutcomes(connection.profile),{timeout:requestTime});
  if(isOlder(response)) return 'older';
  if(!response.ok||!result||typeof result!=='object'||!('lastFailedAt' in result)) return null;
  const last=result.lastFailedAt;
  if(last===null) return {lastFailedAt:null};
  return typeof last==='number'&&Number.isFinite(last)&&last>0?{lastFailedAt:last}:null;
 } catch { return null; }
}
// The top Skills the Engine's `/api/analytics/usage` reports (`skills.top_skills`): each with its loads and edits, and
// when it was last used. Null when the answer carries no Skills breakdown.
/** @param {unknown} value */
function usageSkills(value) {
 if(!value||typeof value!=='object') return Array.isArray(value)?[]:null;
 const listed=Array.isArray(/** @type {any} */(value).top_skills)?/** @type {any} */(value).top_skills:null;
 if(!listed) return null;
 /** @type {{skill:string,views:number,edits:number,total:number,lastUsed:string|null}[]} */
 const skills=[];
 for(const row of listed) {
  if(typeof row?.skill!=='string'||!row.skill||!count(row.view_count)||!count(row.manage_count)) return null;
  const views=row.view_count, edits=row.manage_count;
  const used=Number(row.last_used_at);
  skills.push({skill:lineOf(row.skill).slice(0,200),views,edits,total:count(row.total_count)?row.total_count:views+edits,
   lastUsed:Number.isFinite(used)&&used>0?new Date(used*1000).toISOString():null});
 }
 return skills;
}
// The tools the Engine's `/api/analytics/usage` reports (`tools`): each with its calls and share. Null when the answer
// carries no tools breakdown.
/** @param {unknown} value */
function usageTools(value) {
 if(!Array.isArray(value)) return null;
 /** @type {{tool:string,count:number,percentage:number|null}[]} */
 const tools=[];
 for(const row of value) {
  if(typeof row?.tool!=='string'||!row.tool||!count(row.count)) return null;
  tools.push({tool:lineOf(row.tool).slice(0,200),count:row.count,percentage:typeof row.percentage==='number'&&Number.isFinite(row.percentage)?row.percentage:null});
 }
 return tools;
}
// The sessions of a profile's period, as the Engine lists them, from gtmworks's plugin on the Engine
// (gtmworks-plugin/usage_outcomes.py): asked once, with only the columns counted here. The Engine's own list gives 100 a
// page with every column, so a profile was up to twenty calls in a row. Null when the list cannot be read whole.
/** @param {any} connection @param {number} days @returns {Promise<any[]|'older'|null>} */
async function periodSessions(connection,days) {
 try {
  const {response,result}=await manage(connection,readPath.usageSessions(connection.profile,days),{timeout:requestTime});
  if(isOlder(response)) return 'older';
  return response.ok&&result?.whole===true&&Array.isArray(result.sessions)?result.sessions:null;
 } catch { return null; }
}
// The sessions of a profile's period the Engine holds no price for (#3369): v0.23.0 keeps each session's `cost_status`
// on its row (hermes_state.py; agent/insights.py counts the `unknown` ones as unknown cost, never $0). A session with
// tokens and no status is unpriced too.
/** @param {any[]} rows */
function unpricedOf(rows) {
 const found={any:false,models:/** @type {Set<string>} */(new Set()),unnamed:false};
 for(const row of rows) {
  const status=row?.cost_status; const tokens=tokensOf(row);
  if(status==='unknown'||(typeof status!=='string'&&tokens!==null&&tokens>0)) {
   found.any=true;
   if(typeof row?.model==='string'&&row.model) found.models.add(row.model); else found.unnamed=true;
  }
 }
 return found;
}
// The tokens each kind of work spent in the period, by the Engine's own session source (#3996): the input and output
// tokens of each listed session, added to its kind. The list leaves out the rows the Engine keeps off a human-facing
// list (sub-agent runs and compression continuations), yet the Engine's totals count them: what the listed sessions do
// not account for is kept as `other`, named as not separated, never guessed into a kind and never dropped. Null when a
// session's counts are not numbers the Engine gave.
/** @param {any[]} rows @param {number} totalTokens @returns {Record<string,number>|null} */
function kindTokens(rows,totalTokens) {
 const totals=Object.fromEntries(usageKinds.map(kind=>[kind,0]));
 let listed=0;
 for(const row of rows) {
  if(!count(row?.input_tokens)||!count(row?.output_tokens)) return null;
  const spent=row.input_tokens+row.output_tokens;
  totals[usageKindOf(row)]+=spent; listed+=spent;
 }
 if(count(totalTokens)&&totalTokens>listed) totals.other+=totalTokens-listed;
 return totals;
}
