import { AsyncLocalStorage } from 'node:async_hooks';
import { engineOf } from '../company-engine.mjs';
import { companyProfile } from '../agent-toolsets.mjs';
import { hermesEngine } from './contract.mjs';
import { conversationCapabilities } from './turns/handle.mjs';
import { boardsOf, dashboardOf, signInsOf } from './handle/company.mjs';
import { routineOptions, surfaceCapabilities } from './handle/surfaces.mjs';
import { seenAgents } from './handle/seen-agents.mjs';
import { deleteSession, exportSession, findSessionMessage, importSessions, readLastWords, readNamedSessions, readRowsNow, readNewestSessions, readSessionFiles, readSessionList, readSessionMessages, readSessionRecord, readSessionsWithFiles, readSessionUsage, readUsage, searchProfiles, searchSessions, sessionHeld, storeSince, titleSession } from './sessions.mjs';
import { startSessionRun } from './runs.mjs';
import { testHermes } from './version.mjs';
import * as agents from './agents.mjs';
import { listProjectsOf } from './turns.mjs';
import * as souls from './souls.mjs';
import * as skills from './skills.mjs';
import * as skillHub from './skill-hub.mjs';
import * as agentPlugins from './agent-plugins.mjs';
import * as memory from './memory.mjs';
import * as curator from './curator.mjs';
import * as routines from './routines.mjs';
import * as apps from './apps.mjs';
import * as appSignIns from './app-sign-ins.mjs';
import * as providers from './providers.mjs';
import * as models from './models.mjs';
import * as config from './config.mjs';
import * as media from './media-backends.mjs';
import * as moa from './moa.mjs';
import * as webSearch from './web-search.mjs';
import * as toolsets from './toolsets.mjs';
import * as toolKeys from './tool-keys.mjs';
import * as speech from './speech.mjs';
import * as files from './files.mjs';
import * as board from './board.mjs';
import { sameRead } from './same-read.mjs';
import * as orchestration from './orchestration.mjs';
import * as plugin from './plugin.mjs';
import * as pause from './pause.mjs';
import { pluginKnows } from './older-plugin.mjs';
import * as botChat from './bot-chat.mjs';
import { prefetchReads } from './read-batch.mjs';
import { boardSlugOf } from '../board-slug.mjs';
import { isUuid } from '../uuid.mjs';
import { once } from '../shared-reads.mjs';
import { profileRead } from '../settings-part-kept.mjs';
export * from './handle/names.mjs';

// The Engine handle (ADR 0031, #782): the one way code reaches a Company's Engine. There are two ways in:
// - `companyEngine(company)`: the Company's Engine, or null when it has none this install can reach. `on(profile)` is
//   one profile of it (`default` is the Engine's root profile, which holds the Company's model sign-ins);
// - `agentEngine(db, {company, agent})`: one Agent's profile as the reader whose session `db` is may see it. An Agent
//   hidden from that reader is `missing`, in this one place, for every kind of Engine read.
// A profile's handle carries the Engine's capabilities grouped as the Engine has them: `runs` (the methods of the engine
// contract, ADR 0009) and `sessions` here, and each further capability as it moves behind the handle. The Engine's own
// Kanban boards (`board`, one chosen board bound to the handle, and `boards`, their list and acts, #2162) are the
// Engine's, not one profile's, so they hang on the Company's Engine itself. Every request any of them makes goes through
// the one transport (lib/engine/transport.mjs), which keeps the deadline, the limit on calls at once, the health and the
// cause; no caller passes a raw address, key and profile.
//
// The record of the Company's Engine is the database's (lib/company-engine.mjs), read once per request or worker pass.
//
// The seam (ADR 0031): behind a handle is the Hermes driver, and a test reaches it through the Hermes wire fake
// (tests/fake-hermes.mjs), or gives the contract it drives in its stead for the work it runs (`withEngineContract`). A
// test that must make one call of a capability answer otherwise than the wire fake can (a race, a refusal at one step)
// may put that one method in its place (`withEngineCapabilities`). Both hold only for the work they run; nothing else in
// the product changes which driver answers, and no function takes a driver or a lookup as a parameter.

/** @typedef {{address:string,key:string,managementAddress?:string}} EngineRecord */
// `readAt`: when an Agent's place was read (`agentEngine`, on `performance.now()`'s clock): when the read began and when it
// answered, so a call that read the place before a move never undoes the move (#2957, lib/engine/turns/watch.mjs).
/** @typedef {EngineRecord&{profile:string,readAt?:{from:number,to:number}}} ProfileConnection */
/** @typedef {(connection:ProfileConnection)=>import('../engine.mjs').Engine} ContractFor */

/** @typedef {{contract?:ContractFor,capabilities?:(connection:ProfileConnection,handle:any)=>Record<string,Record<string,Function>>}} Adapter */
/** @type {AsyncLocalStorage<Adapter>} */
const adapters=/** @type {any} */(globalThis)[Symbol.for('gtmworks.engineAdapters')]??=new AsyncLocalStorage();
/** Runs `work` with the given fake of the contract's methods answering every Run a handle starts, reads or stops in it
 * (tests of a place). @template T @param {ContractFor} contractFor @param {()=>T} work @returns {T} */
export function withEngineContract(contractFor,work) { return adapters.run({...adapters.getStore(),contract:contractFor},work); }
/** Runs `work` with some methods of a profile's capabilities answered by `capabilities(connection, handle)` in place of
 * the driver's (tests). @template T @param {NonNullable<Adapter['capabilities']>} capabilities @param {()=>T} work @returns {T} */
export function withEngineCapabilities(capabilities,work) { return adapters.run({...adapters.getStore(),capabilities},work); }

/** One profile of an Engine, with its capabilities. `listed` keeps the model list each profile's Engine read gave while
 * this Company's handle lives (one request or pass), so several parts of a page read it once.
 * @param {ProfileConnection} connection @param {Map<string,Promise<any>>} listed */
function profileHandle(connection,listed=new Map()) {
 const adapter=adapters.getStore();
 const runs=(adapter?.contract??hermesEngine)(connection);
 const c=connection;
 const handle={
  profile:connection.profile,
  // Whether the profile's Run API answers this install's key, on the pinned release, with what it offers.
  test:()=>testHermes(c),
  // The methods of the engine contract (ADR 0009): a Run's read, and what a Run's own tools ask.
  runs,
  // The Agent's team chat, which is its Engine Bot Chat (#1027, ADR 0037): the profile marked a Bot with its name, the one
  // chat found or made, one person's turn started in it, the chat read, and the delivery id its Run answered.
  botChat:{
   /** @param {{name:string,limit?:number}} bot */ open:bot=>botChat.openBotChat(c,bot),
   /** the chat a profile already has, made only if it is missing @param {{limit?:number}} [first] */ find:first=>botChat.findBotChat(c,first),
   /** the chat a profile has now, never made */ held:()=>botChat.heldBotChat(c),
   /** its messages that wait for a person's answer now (#5081) */ waiting:()=>botChat.readWaiting(c),
   /** @param {{session:string,input:string,idempotencyKey:string,author?:{id:string}}} turn */ send:turn=>botChat.sendBotChat(c,turn),
   /** @param {string} session @param {{offset?:number,limit?:number,first?:any,enough?:(rows:any[],from:number)=>boolean,wants?:(rows:any[],from:number)=>boolean}} [page] */ read:(session,page)=>botChat.readBotChat(c,session,page),
  },
  sessions:{
   /** @param {string} session */ read:session=>runs.session(session),
   /** @param {string} session @param {{offset?:number,limit?:number,enough?:(rows:any[],from:number)=>boolean,wants?:(rows:any[],from:number)=>boolean}} [page] */ messages:(session,page)=>readSessionMessages(c,session,page),
   /** @param {string} session */ tokenUse:session=>readSessionUsage(c,session),
   // The Engine's own row of one session: the source it was made under and its start (#2009).
   /** @param {string} session */ record:session=>readSessionRecord(c,session),
   // One message as a page shows it (#880), named by its number or its row when the match is of one (#4414): what a file is
   // found from each time it is opened, never a copy.
   /** @param {string} session @param {(message:any)=>boolean} matches @param {{message?:number,below?:number,row?:number}} [named] */ find:(session,matches,named)=>findSessionMessage(c,session,matches,named),
   // The rows a Conversation's Files tab lists its files from (#1331) and a branch of it is counted from (#1491), however
   // long the session is (#4482).
   /** @param {string} session */ files:session=>readSessionFiles(c,session),
   /** @param {string} session @param {boolean} archived */ mark:(session,archived)=>runs.markSession(session,archived),
   /** @param {string} session @param {string} title */ title:(session,title)=>titleSession(c,session,title),
   // A Conversation deleted and exported (#1261) on the Engine's own routes: the session removed with all it holds, and
   // the session as the Engine itself exports it (docs/engine-probes/session-delete.md).
   /** @param {string} session */ delete:session=>deleteSession(c,session),
   /** @param {string} session */ export:session=>exportSession(c,session),
   /** @param {{offset?:number,limit?:number}} [page] */ list:page=>readSessionList(c,page),
   // The newest in one answer, or that nothing changed since the read `mark` names: for a list read over and over.
   /** @param {{limit?:number,mark?:string}} [ask] */ newest:ask=>readNewestSessions(c,ask),
   /** Whether anything was written since the read that was given `mark` (#4510). @param {string} mark */ since:mark=>storeSince(c,mark),
   // Sessions by their ids, as the list gives them, however many newer ones the profile holds.
   /** @param {string[]} sessions */ named:sessions=>readNamedSessions(c,sessions),
   // What each of these sessions ended with (#4434): a question nobody answered, and the Agent's last words.
   /** @param {string[]} sessions */ words:sessions=>readLastWords(c,sessions),
   // Which of these sessions name a file of the Agent's at all (#4814): those the Library reads.
   /** @param {string[]} sessions */ withFiles:sessions=>readSessionsWithFiles(c,sessions),
   // The uid of the message on each of these rows, and the row that holds it now (#4477).
   /** @param {string} session @param {number[]} rows */ rowsNow:(session,rows)=>readRowsNow(c,session,rows),
   // The Engine's own full-text search over these sessions of the profile (#1551); the caller keeps the hits its own
   // Conversations name, as an earlier plugin's answer holds other people's too.
   /** @param {string} text @param {string[]} sessions @param {{chat?:boolean}} [also] */ search:(text,sessions,also)=>searchSessions(c,text,sessions,also),
   /** @param {string} session */ held:session=>sessionHeld(c,session),
   /** @param {number} days */ usage:days=>readUsage(c,days),
   // Whole sessions imported from another export (#3921), no model and no key: a fixed id per session keeps a retry
   // idempotent (an id the profile holds is skipped).
   /** @param {{requestId:string,expectedRevision?:number,sessions:object[]}} asked */ import:asked=>importSessions(c,asked),
   // A person's message as one Run on the session (#876, #1384): the plan board's mention of an Agent starts here. The
   // send key is the Run's idempotency key, so the same send replays the same Run; nothing of it is kept in gtmworks.
   /** @param {{session:string,input:unknown,instructions?:string,history?:import('../engine.mjs').HistoryEntry[],idempotencyKey:string,retry?:boolean}} message */ send:message=>startSessionRun({...c,...message}),
  },
  // A private Conversation's Turns and the Agent's projects (#1473, #1497), on the Engine's chat socket: lib/engine/turns/handle.mjs.
  ...conversationCapabilities(c),
  // The profile itself: an Agent's profile made, read, and removed, its About.
  agents:{
   /** @param {string} name */ read:name=>agents.readAgent(c,name),
   /** @param {string} name */ readDescription:name=>agents.readAgentDescription(c,name),
   /** @param {{name:string,description:string}} change */ writeAbout:change=>agents.writeAgentAbout(c,change),
   /** @param {Parameters<typeof agents.provideProfile>[1]} profile */ provide:profile=>agents.provideProfile(c,profile),
   // An Agent moved to another Company as a file (#3998): the Engine writes and takes a profile archive on its own disk.
   /** @param {{name:string,output:string}} asked */ exportProfile:asked=>agents.exportProfileArchive(c,asked),
   /** @param {{archive:string,name:string}} asked */ importProfile:asked=>agents.importProfileArchive(c,asked),
   /** @param {{path:string,body:Uint8Array}} file */ putArchive:file=>agents.putProfileArchive(c,file),
   /** @param {string} path */ readArchive:path=>agents.readProfileArchive(c,path),
   /** @param {string} path */ removeArchive:path=>agents.removeProfileArchive(c,path),
  },
  souls:{
   /** @param {{profile:string}} change */ removeSection:change=>souls.removeSoulSection(c,change),
   /** @param {{profile:string,from:string,to:string}} change */ replaceText:change=>souls.replaceSoulText(c,change),
   /** @param {string} name */ readInstructions:name=>souls.readAgentInstructions(c,name),
   /** @param {{profile:string,instructions:string}} change */ writeInstructions:change=>souls.writeAgentInstructions(c,change),
  },
  skills:{
   read:()=>skills.readSkills(c),
   learned:()=>skills.readLearningGraph(c),
   restoreBuiltIn:()=>skillHub.restoreBuiltInSkills(c),
   journey:()=>skills.readLearningJourney(c),
   /** @param {{name:string}} skill */ readOwn:skill=>skills.readOwnSkill(c,skill),
   /** @param {{name:string,content:string,replace?:boolean}} skill */ write:skill=>skills.writeSkill(c,skill),
   /** @param {{name:string,enabled:boolean}} skill */ enable:skill=>skills.setSkillEnabled(c,skill),
   // The Company's shared space with its locked Skills, each empty and locked (#1057, #1155): made once, with the Company's
   // own profile, and given a Skill it lacks once by the first start after an update.
   /** @param {{name:string,skills:{name:string,content:string}[]}} space */ provideCompanySpace:space=>skills.provideCompanySpace(c,space),
   /** @param {{space:string,name:string}} skill */ readShared:skill=>skills.readSharedSkill(c,skill),
   /** @param {Parameters<typeof skills.writeSharedSkill>[1]} skill */ writeShared:skill=>skills.writeSharedSkill(c,skill),
   // Every Agent profile's open sessions rebuild their prompt, with the shared Skills as they are now, on their next turn
   // (#1923), through gtmworks's plugin: the Engine's management listener has no route to its own refresh.
   refreshPrompts:()=>plugin.refreshPrompts(c),
   // A removed Business line's own Skill deleted from the shared space through gtmworks's plugin: the Engine's own Skill
   // routes delete none (#1160).
   /** @param {Parameters<typeof plugin.removeLineSkill>[1]} skill */ removeLineSkill:skill=>plugin.removeLineSkill(c,skill),
   /** @param {{profile:string,skill:string}} sharing */ release:sharing=>skills.releaseSharedSkill(c,sharing),
   // A profile the previous release had not shared, pointed at the shared folder with its lock, once (#1074).
   /** @param {{profile:string,folder:string,skills:string[]}} sharing */ shareFolder:sharing=>skills.shareCompanyFolder(c,sharing),
   // A locked shared Skill a profile made before it joined the space, locked on the profile (#1155), unless the profile's
   // own lock record says a person unlocked it (#2983).
   /** @param {{profile:string,skill:string}} sharing */ hold:sharing=>skills.holdSharedSkill(c,sharing),
   // The Engine's own lock on the Skill the Company's shared space holds (#1027), so a Turn started there cannot rewrite it.
   /** @param {{space:string,skill:string}} sharing */ lockSpace:sharing=>skills.lockSharedSkill(c,sharing),
   // The space's lock on a Skill it holds, placed when the space's own lock record never held it, so a lock that stopped
   // part way is finished and one a person took off stays off (#2983).
   /** @param {{space:string,skill:string}} sharing */ finishSpaceLock:sharing=>skills.finishSpaceLock(c,sharing),
   // A profile's own Skill on a name gtmworks reserves for a shared Skill renamed to <name>-own, its text kept (#2983).
   /** @param {{target:string,names:string[]}} asked */ freeReserved:asked=>skills.freeReservedNames(c,asked),
   // The renames a profile's record keeps until the worker logs them, and those it logged taken off (#3126).
   /** @param {{target:string}} asked */ keptReserved:asked=>skills.keptReservedNames(c,asked),
   /** @param {{target:string,renamed:{from:string,to:string}[]}} logged */ loggedReserved:logged=>skills.logReservedNames(c,logged),
  },
  // The Engine's skills hub on this profile (#1259): searched and one Skill read with its scan before any install, and a
  // hub Skill installed, updated or removed by the Engine itself, read back from the profile's own hub record.
  hub:{
   /** @param {{query:string}} search */ search:search=>skillHub.searchHub(c,search),
   /** @param {{identifier:string}} skill */ read:skill=>skillHub.readHubSkill(c,skill),
   /** @param {{check?:boolean}} [options] */ installed:options=>skillHub.readHubInstalled(c,options),
   /** @param {{identifier:string}} skill */ install:skill=>skillHub.installHubSkill(c,skill),
   /** @param {{name:string,force?:boolean}} skill */ update:skill=>skillHub.updateHubSkill(c,skill),
   /** @param {{name:string}} skill */ remove:skill=>skillHub.removeHubSkill(c,skill),
  },
  // The plugins of Hermes's own catalogue on this profile (#4564): the list, and an install, a switch and a removal, each
  // proved in both processes of the Engine that run an Agent's Turns.
  plugins:{
   read:()=>agentPlugins.readAgentPlugins(c),
   /** @param {{name:string,commit:string,keys?:Record<string,string>}} plugin */ install:plugin=>agentPlugins.installAgentPlugin(c,plugin),
   /** @param {{name:string,on:boolean}} plugin */ switch:plugin=>agentPlugins.switchAgentPlugin(c,plugin),
   /** @param {{name:string}} plugin */ remove:plugin=>agentPlugins.removeAgentPlugin(c,plugin),
  },
  memory:{
   read:()=>memory.readMemoryNotes(c),
   reset:()=>memory.resetMemory(c),
   /** @param {{note:string,text:string}} change */ edit:change=>memory.editMemoryNote(c,change),
   /** @param {{note:string}} change */ forget:change=>memory.forgetMemoryNote(c,change),
   status:()=>memory.readMemoryStatus(c),
   /** @param {string} provider */ choose:provider=>memory.chooseMemoryProvider(c,provider),
   /** @param {string} provider */ fields:provider=>memory.readMemoryProviderFields(c,provider),
   /** @param {string} provider @param {Record<string,string|number|boolean>} values */ save:(provider,values)=>memory.saveMemoryProvider(c,provider,values),
  },
  curator:{
   read:()=>curator.readCurator(c),
   /** @param {boolean} paused */ pause:paused=>curator.pauseCurator(c,paused),
   run:()=>curator.runCurator(c),
  },
  routines:{
   read:()=>routines.readRoutines(c),
   /** @param {Parameters<typeof routines.createRoutine>[1]} routine */ create:routine=>routines.createRoutine(c,routine),
   /** @param {Parameters<typeof routines.changeRoutine>[1]} change */ change:change=>routines.changeRoutine(c,change),
   /** @param {{id:string}} routine */ pause:routine=>routines.pauseRoutine(c,routine),
   /** @param {{id:string}} routine */ resume:routine=>routines.resumeRoutine(c,routine),
   /** @param {{id:string}} routine */ trigger:routine=>routines.triggerRoutine(c,routine),
   /** @param {{id:string}} routine */ cancel:routine=>routines.cancelRoutineRun(c,routine),
   /** @param {{id:string}} routine */ remove:routine=>routines.deleteRoutine(c,routine),
   /** @param {{id:string,toTeamChat:boolean}} change */ deliver:change=>routines.deliverRoutine(c,change),
   /** @param {Parameters<typeof routines.editRoutine>[1]} change */ edit:change=>routines.editRoutine(c,change),
   ...routineOptions(c),
   /** @param {{id:string}} routine */ lastResult:routine=>routines.readLastResult(c,routine),
   // A Routine's run history (#3996): earlier runs with their time, duration, outcome and result.
   /** @param {{id:string,limit?:number,before?:number|null}} routine */ runs:routine=>routines.readRoutineRuns(c,routine),
   // One run, by its session and the job it names (#1825): only a run of that job of this profile's is read.
   /** @param {{session:string,routine:string}} run */ run:run=>routines.readRoutineRun(c,run),
   /** @param {{id:string,limit?:number}} routine */ replies:routine=>routines.readRoutineReplies(c,routine),
   running:()=>routines.readRunningRoutines(c),
   // What its Routines did since a time (#3402): "What the agents did this week" on Numbers.
   /** @param {{since:number}} window */ week:window=>routines.readRoutineWeek(c,window),
  },
  apps:{
   /** @param {{test?:boolean}} [options] */ read:options=>apps.readApps(c,options),
   /** @param {string} key */ test:key=>apps.testApp(c,key),
   /** @param {string} key @param {any} [options] */ testServer:(key,options)=>apps.testServer(c,key,options),
   /** @param {string} key @param {string} redirectUri @param {any} [options] */ prepare:(key,redirectUri,options)=>apps.prepareApp(c,key,redirectUri,options),
   /** @param {Parameters<typeof apps.prepareServer>[1]} server */ prepareServer:server=>apps.prepareServer(c,server),
   /** @param {Parameters<typeof apps.prepareCommandServer>[1]} server */ prepareCommandServer:server=>apps.prepareCommandServer(c,server),
   /** @param {string} key @param {{name:string,value:string}[]} keys */ replaceCommandKeys:(key,keys)=>apps.replaceCommandKeys(c,key,keys),
   /** @param {string} key @param {string} token */ replaceToken:(key,token)=>apps.replaceServerToken(c,key,token),
   /** @param {string} key @param {string} redirectUri @param {any} [options] */ startSignIn:(key,redirectUri,options)=>apps.startAppSignIn(c,key,redirectUri,options),
   // The way back an App's sign-in is saved with, and another written in its place (#4621).
   /** @param {string} key */ wayBack:key=>apps.readWayBack(c,key),
   /** @param {string} key @param {string} redirectUri */ setWayBack:(key,redirectUri)=>apps.writeWayBack(c,key,redirectUri),
   /** @param {string} flow */ pollSignIn:flow=>apps.pollAppSignIn(c,flow),
   /** @param {string} flow */ cancelSignIn:flow=>apps.cancelAppSignIn(c,flow),
   /** @param {Parameters<typeof apps.finishAppSignIn>[1]} signIn */ finishSignIn:signIn=>apps.finishAppSignIn(c,signIn),
   // One sign-in for every picked Agent (#4449): given to their profiles, shared once it finishes, and taken away.
   /** @param {{app:string,profiles:string[]}} asked */ joinSignIn:asked=>appSignIns.joinSignIn(c,asked),
   /** @param {string} app */ shareSignIn:app=>appSignIns.shareSignIn(c,app),
   /** @param {{app:string,profiles:string[]}} asked */ leaveSignIn:asked=>appSignIns.leaveSignIn(c,asked),
   /** @param {string} key */ disconnect:key=>apps.disconnectApp(c,key),
   /** @param {string} key */ turnOff:key=>apps.turnOffApp(c,key),
  },
  providers:{
   signIns:()=>providers.readSignIns(c),
   /** @param {string} provider */ startSignIn:provider=>providers.startSignIn(c,provider),
   /** @param {string} provider @param {string} session */ pollSignIn:(provider,session)=>providers.pollSignIn(c,provider,session),
   /** @param {string} session */ cancelSignIn:session=>providers.cancelSignIn(c,session),
   /** @param {string} provider */ disconnectSignIn:provider=>providers.disconnectSignIn(c,provider),
   accounts:options=>providers.readSubscriptionAccounts(c,options),
   keysOut:()=>providers.readKeysOut(c),
   accountStates:()=>providers.readAccountStates(c),
   /** @param {string} provider @param {string} account */ removeAccount:(provider,account)=>providers.removeSubscriptionAccount(c,provider,account),
   /** @param {string} provider @param {{account:string,off:boolean}[]} entries */ writeAccountOrder:(provider,entries)=>providers.writeAccountOrder(c,provider,entries),
   switches:()=>providers.readAccountSwitches(c),
   /** @param {{space:string,profiles:string[]}} target */ keys:target=>providers.readProviderKeys(c,target),
   /** @param {{space:string,profiles:string[]}} target */ heldKeys:target=>providers.readHeldKeys(c,target),
   /** @param {Parameters<typeof providers.setProviderKey>[1]} key */ setKey:key=>providers.setProviderKey(c,key),
   /** @param {Parameters<typeof providers.removeProviderKey>[1]} key */ removeKey:key=>providers.removeProviderKey(c,key),
  },
  models:{
   read:()=>{ if(!listed.has(c.profile)) listed.set(c.profile,runs.models()); return /** @type {Promise<import('../engine.mjs').AgentModels>} */(listed.get(c.profile)); },
   routing:()=>models.readDelegationRouting(c),
   /** @param {string[]} profiles */ ofProfiles:profiles=>models.readProfileModels(c,profiles),
   own:()=>models.readOwnProfile(c),
   /** @param {import('./models.mjs').Offered} offered */ offered:offered=>models.readOffered(c,offered),
   limits:()=>models.readLimits(c),
   accountLimits:()=>models.readAccountLimits(c),
   poolLimits:()=>models.readPoolLimits(c),
   usage:()=>models.readUsage(c),
   sideJobRefusals:()=>models.readSideJobRefusals(c),
   /** @param {{profile:string,provider:string,model:string}} change */ write:change=>models.writeProfileModel(c,change),
   fallbackChain:()=>models.readFallbackChain(c),
   /** @param {Parameters<typeof models.writeFallbackChain>[1]} change */ writeFallbackChain:change=>models.writeFallbackChain(c,change),
  },
  // The keys the Company's tools use (#1132): the Engine's own list of them, written to the space and every Agent's
  // profile as a Provider's key is.
  toolKeys:{
   /** @param {{space:string,profiles:string[]}} target */ read:target=>toolKeys.readToolKeys(c,target),
   /** @param {Parameters<typeof toolKeys.setToolKey>[1]} key */ set:key=>toolKeys.setToolKey(c,key),
   /** @param {Parameters<typeof toolKeys.removeToolKey>[1]} key */ remove:key=>toolKeys.removeToolKey(c,key),
  },
  // What the profile makes images with (#1131): the Engine's own image backend picker and the rows it can use now.
  images:{
   read:()=>media.readImageBackend(c),
   /** @param {string} row */ write:row=>media.writeImageBackend(c,row),
  },
  // Its Mixture of Agents (#3707): the default preset's advisers and combiner, as one line.
  moa:{
   read:()=>moa.readMoa(c),
   /** @param {{advisers:{provider:string,model:string}[],aggregator:{provider:string,model:string}}} preset */ write:preset=>moa.writeMoa(c,preset),
  },
  // What the profile makes videos with (#3707): the same picker, for the video toolset.
  videos:{
   read:()=>media.readVideoBackend(c),
   /** @param {string} row */ write:row=>media.writeVideoBackend(c,row),
  },
  // What the profile searches the web with (#3707): the Engine's own picker, by the search backend's key.
  webSearch:{
   read:()=>webSearch.readWebSearch(c),
   /** @param {string} key */ write:key=>webSearch.writeWebSearch(c,key),
  },
  ...surfaceCapabilities(c),
  // The Engine's own tools the profile has On and Off (#2514), read to be shown and never changed.
  toolsets:{
   read:()=>toolsets.readProfileToolsets(c),
  },
  config:{
   read:()=>config.readConfig(c),
   readSaved:()=>config.readSavedConfig(c),
   defaults:()=>config.readConfigDefaults(c),
   schema:()=>config.readConfigSchema(c),
   /** @param {Record<string,unknown>} change */ write:change=>config.writeConfig(c,change),
   standingPermissions:()=>config.readStandingPermissions(c),
   /** @param {Parameters<typeof config.revokeStandingPermission>[1]} change */ revokeStandingPermission:change=>config.revokeStandingPermission(c,change),
  },
  speech:{
   voices:()=>speech.readVoices(c),
   giveVoice:()=>speech.giveVoice(c),
   /** @param {{text:string}} say */ speak:say=>speech.speakText(c,say),
   /** @param {{profiles:string[],envs:string[]}} asked */ read:asked=>speech.readSpeech(c,asked),
   /** @param {Parameters<typeof speech.writeSpeech>[1]} change */ write:change=>speech.writeSpeech(c,change),
   // What the profile hears (#160), through the engine contract.
   dictation:()=>runs.dictation(),
   /** @param {{dataUrl:string,mimeType:string}} audio */ transcribe:audio=>runs.transcribe(audio),
   // A live voice conversation with the profile (#1496): its voice options, and GPT-Live's session opened by the Engine.
   conversing:()=>speech.readConversing(c),
   /** @param {{sdp:unknown,history?:unknown}} offer */ openLive:offer=>speech.openVoiceLive(c,offer),
  },
  files:{
   sandbox:()=>files.readWorkSandbox(c),
   /** @param {unknown} [folder] @param {unknown} [root] @param {unknown} [space] the Company's shared space, for its work root (#2481) */ list:(folder,root,space)=>files.listAgentFiles(c,folder,root,space),
   /** @param {{folder?:unknown,name?:unknown,root?:unknown,space?:unknown,whole?:unknown}} file */ download:file=>files.downloadAgentFile(c,file),
   /** @param {{folder?:unknown,name?:unknown,root?:unknown}} file */ read:file=>files.readAgentFile(c,file),
   // A person's image in a Conversation (#880, #1316), by the path the Engine's line for it names.
   /** @param {string} path */ personImage:path=>files.readPersonImage(c,path),
   // A file a Member sent with a Team chat message (#4534), by the path the message's own `@file:` line names.
   /** @param {string} path @param {{look?:boolean}} [how] */ attached:(path,how)=>files.readAttachedFile(c,path,how),
   // The `upload_*` images a profile staged at or after `since` (epoch ms on the Engine's clock): the only images a
   // Conversation imported from another app may draw (#2009, the read #1761 let stray images go by).
   /** @param {number} since */ socketUploads:since=>files.listSocketUploads(c,since),
   /** @param {{folder?:unknown,name?:unknown,root?:unknown}} file */ remove:file=>files.deleteAgentFile(c,file),
   /** @param {{folder?:unknown,name?:unknown,body:Uint8Array,replace?:boolean,expect?:string}} file */ upload:file=>files.uploadAgentFile(c,file),
   /** @param {{folder?:unknown,name?:unknown}} folder */ makeFolder:folder=>files.makeAgentFolder(c,folder),
  },
  // gtmworks's plugin (#884): mounted with the install and enabled for every profile by the managed configuration (#1056),
  // read to know the Engine loaded this release's, its old per-profile copy taken out once, and told which sessions are an
  // Owner's.
  plugin:{
   offered:()=>plugin.readOfferedPlugin(c),
   // Whether the Engine runs an earlier release's plugin, and which (#4491): null when it did not answer or states none.
   runs:()=>plugin.readRunningPlugin(c),
   // Whether the running plugin has a route, for a write that does something else first (lib/engine/older-plugin.mjs).
   /** @param {'GET'|'POST'|'PUT'|'DELETE'} method @param {string} path */ knows:(method,path)=>pluginKnows(c,method,path),
   removeCopy:()=>plugin.removeProfilePlugin(c),
   removeLine:()=>plugin.removeProfilePluginLine(c),
   /** @param {{session:string,person:string,seconds?:number,tools?:string[],access?:{provider:string,models:string[]|null}[],unread?:boolean,members?:{name:string,role:string,agents:string[]}[],effort?:string,pending?:boolean,events?:string}} mark */ markOwner:mark=>plugin.markOwnerSession(c,mark),
   /** @param {{session:string,marked:number,access:{provider:string,models:string[]|null}[]|null}} models */ settleOwner:models=>plugin.settleOwnerSession(c,models),
   /** @param {{person:string}} who */ forgetOwner:who=>plugin.forgetOwnerSessions(c,who),
   /** @param {{session:string}} one */ forgetOwnerSession:one=>plugin.forgetOwnerSession(c,one),
   ownerSessions:()=>plugin.readOwnerSessions(c),
   // The Agents' profiles the Engine holds with a name to show, as the tool makes them (#885).
   madeAgents:()=>plugin.readMadeAgents(c),
   // What the team tools carried out, newest first, a session's own when one is named (#1134).
   agentActs:options=>plugin.readAgentActs(c,options),
   // What is paused of the Company's Agents, with each press and lift after one of them, and a person's own press or lift (#5938, pause.mjs).
   /** @param {number} [after] */ pauses:after=>pause.readPauses(c,after),
   /** @param {{act:'pause'|'lift',scope:string,person:string,reason?:string}} pressed */ pause:pressed=>pause.pressPause(c,pressed),
   // What the Company's Agents changed outside through Apps, and what was refused, newest first (#5939).
   outwardActs:options=>plugin.readOutwardActs(c,options),
   /** @param {{copy:string,person?:string}} asked */ webhookSecret:asked=>plugin.webhookSecret(c,asked),
   // The grant of the Run of an Agent mentioned on a Plan card, given to its session's three tools and taken back once
   // the Run ended (#1384).
   /** @param {{session:string,grant:string,board:string,card:string,mention:string}} grant */ grantPlanRun:grant=>plugin.grantPlanRun(c,grant),
   /** @param {{session:string}} run */ endPlanRun:run=>plugin.endPlanRun(c,run),
   // An Agent's profile given a new name to show, its id kept (#1569).
   /** @param {{profile:string,name:string}} change */ renameAgent:change=>plugin.renameAgentProfile(c,change),
   // A profile that shows no name given the one gtmworks keeps for its Agent (#2391).
   /** @param {{profile:string,name:string}} change */ nameUnnamedAgent:change=>plugin.nameUnnamedAgentProfile(c,change),
  },
  screen:{
   /** @param {string[]} [others] the profiles that may hold the one display instead */ read:others=>runs.screen(others),
   wake:()=>runs.wakeScreen(),
   picture:()=>runs.screenPicture(),
   viewer:()=>runs.screenViewer(),
  },
  // The wake word's listener (#1506, lib/engine/wake.mjs).
  /** @param {{heard:(phrase:string)=>void,ended:()=>void}} hears */
  wake:{listener:hears=>runs.wakeListener(hears)},
 };
 const over=adapter?.capabilities?.(connection,handle);
 if(over) for(const [name,methods] of Object.entries(over)) Object.assign(/** @type {any} */(handle)[name],methods);
 return handle;
}
/** @typedef {ReturnType<typeof profileHandle>} ProfileEngine */

/** The Engine of a record. @param {EngineRecord} record @param {string|null} [company] @param {string} [boardSlug] the board a
 * person chose, sent with every Kanban call (#2162) */
function engineHandle(record,company=null,boardSlug='default') {
 const listed=new Map();
 // A Company profile that is not this Company's own (ADR 0014).
 /** @param {string} profile */ const othersProfile=profile=>!!company&&/^co-[0-9a-f]{32}$/.test(profile)&&profile!==companyProfile(company);
 return {
  company,
  // Where the Engine answers, for a log line or the upkeep's pacing; never a way to call it.
  address:record.address,
  // The Engine as another web process of this install finds it (#4494): its socket is held there under the same name.
  place:()=>({address:record.address,key:record.key,managementAddress:record.managementAddress}),
  // Many of the Engine's own read routes, for many profiles, asked in one call to gtmworks's plugin and kept for the Settings
  // read this runs in (#2478; lib/engine/read-batch.mjs): false when nothing was kept, and the read goes on call by call.
  /** @param {string[]} paths */ prefetch:paths=>prefetchReads({...record,profile:'default'},paths),
  // Every profile the Engine holds, by name: the read that finds a profile the Engine lost (#1058).
  agents:{
   list:()=>agents.listProfiles(record),
   /** The Abouts of these profiles alone (#4510). @param {string[]} profiles */ abouts:profiles=>agents.readAbouts(record,profiles),
   // Deletes one Agent's profile with all it holds (#1099): removed, missing (the Engine has none), refused or unreachable.
   /** @param {string} name */ remove:name=>agents.removeAgent(record,name),
  },
  // The projects of many Agents in one read (#4510), by profile, as `projects.list` tells each; `on(profile).projects`
  // reads one with the sessions in it. None for a profile the read does not tell.
  /** @param {string[]} profiles */ projects:profiles=>listProjectsOf(record,profiles),
  // The Engine's own Kanban board (spec #831): one of the Company's boards, the one the person chose in their browser
  // (#2162), sent as `board` on every call. It belongs to the Engine, not to one profile.
  board:{
   // Everyone who reads one board at the same moment shares one read of it (lib/engine/same-read.mjs).
   /** @param {{week?:boolean,includeArchived?:boolean}} [how] Numbers' week reads each stopped Card whole (#3339) */ read:({week=false,includeArchived=false}={})=>sameRead(JSON.stringify([record.address,record.managementAddress,record.key,boardSlug,week,includeArchived]),()=>board.readBoard(record,{week,includeArchived,board:boardSlug})),
   // The Engine's workflow (#2154): its columns in its order, with its labels and its manual moves. Nothing of it is
   // written in gtmworks; a later pinned Engine changes the board with no change here.
   workflow:()=>board.readWorkflow(record,{board:boardSlug}),
   /** One Card whole, comments, events and Runs (#835). @param {string} id */ task:id=>board.readTask(record,id,{board:boardSlug}),
   /** Many Cards at once, without their comments and files (#4510). @param {string[]} ids @param {{words?:number}} [how] `words`: how much of what came of a done one is read with it (#5243) */ tasks:(ids,how)=>board.readTasks(record,ids,{...how,board:boardSlug}),
   /** The Cards an Agent's file may be on (#4814): those the Library reads. */ withFiles:()=>board.readCardsWithFiles(record,{board:boardSlug}),
   // The board's live changes (#840): the ids of the Cards that changed, as the Engine's event stream names them.
   /** @param {Omit<Parameters<typeof board.followBoard>[1],'board'>} listener */ follow:listener=>board.followBoard(record,{...listener,board:boardSlug}),
   /** @param {Omit<Parameters<typeof board.makeCard>[1],'board'>} card */ make:card=>board.makeCard(record,{...card,board:boardSlug}),
   /** @param {Omit<Parameters<typeof board.assignCard>[1],'board'>} change */ assign:change=>board.assignCard(record,{...change,board:boardSlug}),
   // A Card's title, body or status changed, and the Cards it waits for (#837).
   /** @param {Omit<Parameters<typeof board.editCard>[1],'board'>} change */ edit:change=>board.editCard(record,{...change,board:boardSlug}),
   /** @param {Omit<Parameters<typeof board.linkCards>[1],'board'>} link */ link:link=>board.linkCards(record,{...link,board:boardSlug}),
   /** @param {Omit<Parameters<typeof board.unlinkCards>[1],'board'>} link */ unlink:link=>board.unlinkCards(record,{...link,board:boardSlug}),
   dispatch:()=>board.dispatchNow(record,{board:boardSlug}),
   // A comment under a person's name, the Engine's stop for a Card's open Run, and a move that holds it or lets it go on (#838).
   /** @param {Omit<Parameters<typeof board.commentTask>[1],'board'>} comment */ comment:comment=>board.commentTask(record,{...comment,board:boardSlug}),
   // A Card's Business line set and one counted comment left, through gtmworks's plugin, on the Engine's root profile: the
   // Engine's own routes cannot change a tenant (#1156).
   /** @param {Omit<Parameters<typeof plugin.changeCardLine>[1],'board'>} change */ changeLine:change=>plugin.changeCardLine({...record,profile:'default'},{...change,board:boardSlug}),
   // A Card's title or description edited by a person, through gtmworks's plugin, whose `edited` event names them (#2977).
   /** @param {Omit<Parameters<typeof plugin.editCardText>[1],'board'>} change */ editText:change=>plugin.editCardText({...record,profile:'default'},{...change,board:boardSlug}),
   /** @param {Omit<Parameters<typeof board.reclaimTask>[1],'board'>} stop */ stop:stop=>board.reclaimTask(record,{...stop,board:boardSlug}),
   // A person's Stop that holds the Card where no tick starts it, even when the Engine claims it again meanwhile (#1178).
   /** @param {Omit<Parameters<typeof board.holdTask>[1],'board'>} hold */ hold:hold=>board.holdTask(record,{...hold,board:boardSlug}),
   /** @param {Omit<Parameters<typeof board.moveTask>[1],'board'>} move */ move:move=>board.moveTask(record,{...move,board:boardSlug}),
   /** A review a person passed (#839). @param {Omit<Parameters<typeof board.completeTask>[1],'board'>} done */ complete:done=>board.completeTask(record,{...done,board:boardSlug}),
   // A Card's files (#843): a person's added, and one read back by its id.
   /** @param {Omit<Parameters<typeof board.attachCardFile>[1],'board'>} file */ attach:file=>board.attachCardFile(record,{...file,board:boardSlug}),
   /** @param {number} id */ file:id=>board.readCardFile(record,id,boardSlug),
   // Every Task of this board, archived ones included, for the slow drift check (#2162).
   taskIds:()=>board.readTaskIds(record,{board:boardSlug}),
   // Archiving and restoring a Card (#842): the archived Cards, the Engine's archive, and the move back where it was.
   archived:()=>board.readArchived(record,{board:boardSlug}),
   /** @param {string} id */ archive:id=>board.archiveCard(record,{id,board:boardSlug}),
   /** @param {string} id @param {{resume?:boolean}} [how] */ restore:(id,how={})=>board.restoreCard(record,{id,...how,board:boardSlug}),
   // The board's orchestration settings and the Agents' roster (#2163): the Engine's own knobs and profile descriptions,
   // read and written on the Kanban plugin's routes. The caller turns the profiles into the Company's Agents.
   orchestration:{
    read:()=>orchestration.readOrchestration(record),
    /** @param {Record<string,string|boolean>} change */ write:change=>orchestration.writeOrchestration(record,change),
    roster:()=>orchestration.readRoster(record),
    /** @param {{name:string,description:string}} change */ describe:change=>orchestration.writeDescription(record,change),
    /** @param {{name:string,overwrite:boolean}} change */ describeAuto:change=>orchestration.describeAutomatically(record,change),
   },
  },
  // One bound board's reads and writes, for a background pass that must name each board itself (#2162): the business
  // lines' count over every board. A person's board is the handle's own, chosen once.
  /** @param {string} slug */
  boardFor:slug=>engineHandle(record,company,boardSlugOf(slug)??'default').board,
  boards:boardsOf(record),
  // The Engine's own full-text search over many of its profiles in one request, each with its own sessions (`sessions.search`). A
  // Company profile that is not this Company's own is never named (`on`), and has no answer in the map.
  /** @param {string} text @param {{profile:string,sessions:string[],chat?:boolean}[]} asked */
  searchProfiles:(text,asked)=>searchProfiles(record,text,asked.filter(({profile})=>!othersProfile(profile))),
  /** One profile of this Engine; null for a Company profile that is not this Company's own (ADR 0014).
   * @param {string|null|undefined} profile @param {{readAt?:{from:number,to:number}}} [place] when the profile was read as an Agent's place
   * @returns {ProfileEngine|null} */
  on(profile,{readAt}={}) {
   if(!profile) return null;
   if(othersProfile(profile)) return null;
   // A Settings part's log line says how many profiles its read opened (docs/production-logs.md: settings_part_read).
   profileRead(profile);
   return profileHandle({...record,profile,...(readAt?{readAt}:{})},listed);
  },
  signIns:signInsOf(record),
  dashboard:dashboardOf(record),
 };
}
/** @typedef {ReturnType<typeof engineHandle>} CompanyEngine */

/**
 * The Company's Engine, or null when it has none this install can reach. Given a `reader` (a person's own session), it is
 * the Company's Engine as that person may see it: null unless they are a Member, and with the Company's own profile
 * (`profile`, null while it has none) and every Engine profile of the Company, its own first (`profiles`), as the
 * database answers for them (company_engine_target).
 * @param {string|null|undefined} company @param {{reader?:any,board?:string}} [options] `board` is the Kanban board the
 * person chose in their browser (#2162), sent on every call; `default` when none.
 * @returns {Promise<(CompanyEngine&{profile:string|null,profiles:string[]})|null>}
 */
export async function companyEngine(company,{reader,board='default'}={}) {
 if(!reader) {
  const record=await engineOf(company);
  return record?{...engineHandle(record,company??null,board),profile:null,profiles:[]}:null;
 }
 const [{data,error},record]=await Promise.all([once(reader,`target:${company}`,async()=>await reader.rpc('company_engine_target',{c:company})),engineOf(company)]);
 const target=Array.isArray(data)?data[0]:data;
 if(error||!record||!target) return null;
 const profiles=Array.isArray(target.profiles)?target.profiles.filter((/** @type {unknown} */ name)=>typeof name==='string'):[];
 return {...engineHandle(record,company??null,board),profile:typeof target.profile==='string'&&target.profile?target.profile:null,profiles};
}

/**
 * One Agent's profile as the reader may see it: found with the Agent's row and its profile's handle; invalid for an id
 * that is none; failed when the database does not answer; missing for an Agent the reader does not see (hidden from them,
 * of another Company, or gone); noEngine when the Company has no Engine this install can reach (the row is still given).
 * Given `presence`, the Engine's own profile list is read too, and an Agent whose profile it no longer holds is
 * profileMissing (#1058: it is not made again); only the reads that show an Agent ask for it.
 * @param {any} db the reader's session @param {{company:string,agent:unknown,presence?:boolean}} target
 * @returns {Promise<{state:'found',agent:NonNullable<Awaited<ReturnType<typeof seenAgents>>>[number],engine:ProfileEngine}|{state:'profileMissing',agent:NonNullable<Awaited<ReturnType<typeof seenAgents>>>[number],engine:null}|{state:'noEngine',agent:NonNullable<Awaited<ReturnType<typeof seenAgents>>>[number],engine:null}|{state:'invalid'|'failed'|'missing',agent:null,engine:null}>}
 */
export async function agentEngine(db,{company,agent,presence=false}) {
 if(!isUuid(company)||!isUuid(agent)) return {state:'invalid',agent:null,engine:null};
 // When the place was read: from the read's start to its answer (#2957).
 const from=performance.now();
 const [seen,engine]=await Promise.all([seenAgents(db,company),companyEngine(company)]);
 if(!seen) return {state:'failed',agent:null,engine:null};
 const readAt={from,to:performance.now()};
 const row=seen.find(found=>found.agent===agent&&typeof found.profile==='string');
 if(!row) return {state:'missing',agent:null,engine:null};
 if(!engine) return {state:'noEngine',agent:row,engine:null};
 const profile=engine.on(row.profile,{readAt});
 if(!profile) return {state:'noEngine',agent:row,engine:null};
 if(presence&&await listedWithout(engine,row.profile)) return {state:'profileMissing',agent:row,engine:null};
 return {state:'found',agent:row,engine:profile};
}
// Whether the Engine's own profile list answered without the profile (#1058). The list is a walk of every profile the
// Engine holds (hermes_cli/profiles.py list_profiles: each one's config, meta, gateway and multiplexer), so a
// read that has its answer without it never asks it (#3078); a list that does not answer is no profile gone.
/** @param {{agents:{list():Promise<{state:string,names?:string[]}>}}} engine @param {string} profile */
const listedWithout=async(engine,profile)=>{
 const listed=await engine.agents.list().catch(()=>({state:'unreachable'}));
 return listed.state==='found'&&!listed.names?.includes(profile);
};
/**
 * Whether the Engine no longer holds the profile an Agent runs on (#1058), asked only by a read the Engine could not answer
 * otherwise: a Conversation's page whose session read found nothing, since the Engine answers a session of a profile it
 * lost as not found too (hermes_cli/web_server_cron.py _cron_profile_home), or one with no session to read (#3078).
 * @param {string} company @param {string} profile
 */
export async function profileGone(company,profile) {
 const engine=await companyEngine(company);
 return !!engine&&await listedWithout(engine,profile);
}
export { seenAgents };
