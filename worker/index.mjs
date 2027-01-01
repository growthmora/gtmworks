// A read cut by a reload of the gateway is asked again once (#3591), before any loop or client takes the global fetch.
import { installFetchRetry } from '../lib/fetch-retry.mjs';
import { checkSettings } from '../lib/settings.mjs';
import { createClient } from '@supabase/supabase-js';
import { switchGoodMornings } from '../lib/good-morning-switch.mjs';
import { selfHosted as isSelfHosted, enginePass } from '../lib/company-engine.mjs';
import { keepCompanyProfiles, releaseKeyWaits, keepLeadSouls } from '../lib/company-profiles.mjs';
import { giveFirstZones } from '../lib/first-zone.mjs';
import { cleanUpProfiles } from '../lib/profile-cleanup.mjs';
import { finishProfileShares } from '../lib/profile-shares.mjs';
import { keepMadeAgents } from '../lib/made-agents.mjs';
import { keepAgentPauses } from '../lib/agent-pauses.mjs';
import { keepKanbanCards } from '../lib/kanban-card-rows.mjs';
import { keepConversationRows } from '../lib/conversation-drift.mjs';
import { keepBranchConversations } from '../lib/conversation-branch-adoption.mjs';
import { logHeldAgentChanges } from '../lib/agent-change-log.mjs';
import { keepProviderAccounts } from '../lib/provider-switches.mjs';
import { keepCompanyAlerts } from '../lib/company-alerts.mjs';
import { pushCompanyAlerts } from '../lib/company-alert-push.mjs';
import { keepPlanBoardFiles } from '../lib/plan-board-files.mjs';
import { keepPlanBoardMentions } from '../lib/plan-board-mentions.mjs';
import { keepPlanBoardActs } from '../lib/plan-board-acts.mjs';
import { keepScreenNotePictures } from '../lib/screen-note-pictures.mjs';
import { emptyDeletedBoards } from '../lib/whiteboards/image-drops.mjs';
import { startErrorReporting, reportWorkerError, clearWorkerError } from '../lib/error-reporting.mjs';
import { workerPassLine } from '../lib/test-hooks.mjs';
// Opt-in (ADR 0052): without SENTRY_DSN nothing of the reporter is imported or called.
installFetchRetry();
await startErrorReporting({ defaultEvent: 'worker_error' });
checkSettings();
// The worker's elevated database client; every loop uses it.
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
let stopping=false;
process.on('SIGTERM',()=>{stopping=true}); process.on('SIGINT',()=>{stopping=true});
// Each kind of work keeps its own loop, so a start that waits on an engine never delays the others. The Handover is gone
// (#1031): Agents message each other from their team chats with the Engine's own tool, and no loop moves their Runs.
// Channels are switched off (#922) and the old board's notes left with it (#846): neither has a loop. A Conversation's
// Turns are held by the web server on the Engine's socket (#1511, ADR 0046): no loop looks at them. A loop waits `every` milliseconds between passes, and stops waiting as soon as the worker is asked to stop.
const pause=every=>new Promise(resolve=>{ const end=Date.now()+every; const tick=()=>stopping||Date.now()>=end?resolve():setTimeout(tick,Math.min(1000,end-Date.now())); tick(); });
// The stack starts the worker beside the gateway and PostgREST (after a backup, an update), so the database may not answer
// yet: wait up to a minute for one answer before the first pass. A database that never answers still fails every pass.
for(let tries=60;tries>0&&!stopping;tries--) { const {error}=await db.rpc('setup_is_open').then(answer=>answer,error=>({error})); if(!error) break; await pause(1000); }
// Each pass reads a Company's Engine record once (lib/company-engine.mjs enginePass, #781).
// Each pass ended is a line in the browser suite's lane log, which its tests wait on (#2753, lib/test-hooks.mjs); nothing on an install.
const passed=workerPassLine();
// Each loop's first pass ended without an error is said once, on every install: the image's boot proof waits for the
// Plan board mentions loop's line (scripts/ci-image.sh, #2807), since the health check can answer while the worker still waits
// on the database, and another loop's pass says nothing of that loop's outcome.
const firstPassesSaid=new Set();
const firstPass=name=>{ if(firstPassesSaid.has(name)) return; firstPassesSaid.add(name); console.log(`worker: first pass finished (${name})`); };
const loop=async(name,work,every=1000)=>{ while(!stopping) { try { await enginePass(work); clearWorkerError(name); firstPass(name); } catch(error) { console.error(`${name} worker:`,error.message); reportWorkerError(name,error); } passed(name); await pause(every); } };
// A self-hosted install gives each Company its own profile in the bundled Hermes and one shared Skills folder, holding its
// Company knowledge (#122, #344), each made once with what is the main Agent's own (its Run key, its start folder, the
// line that reads the shared folder and its lock on the shared Skill) and nothing in either checked again (#1057, ADR
// 0040). An Agent the main Agent makes gets the same from the make-Agent tool, inside the Engine. The fixed tools, the
// approvals, the Screen, gtmworks's plugin and the money rule are the install's, held for every Agent once (#1055,
// #1056, spec #1054). An Agent waiting for a model starts once its own profile has the Company's Providers (#660); a
// hosted install has none of it. No Agent is moved between profiles: an install from before ADR 0016 is refused by the
// update before anything runs (#1058). Each call asks the one module for the Engine of the Company it serves
// (lib/company-engine.mjs), and Runs go to that Engine on each Agent's profile (#342, ADR 0018).
const selfHosted=isSelfHosted();
// The first start after the update takes out once what gtmworks itself put in a profile and no longer keeps: the old plugin
// copy and the instructions' section (#1056), the lock on the team's lessons, and a main Agent's old default soul for this
// release's (#434, #1057); it gives a voice that reads Arabic to a profile that names none (#4758); a profile found clean is
// not written again, so later starts do nothing. The update starts this worker before the app writes the Company's Engine
// record, and an Engine can be slow or briefly unavailable: cleanup retries those profiles within its first two minutes,
// and keeps trying every minute beside the loops until every profile is clean.
if(selfHosted) {
 const cleanUp=async()=>{
  const done=await cleanUpProfiles(db,{waitMs:120000}).catch(error=>{ console.error('Profile cleanup:',error.message); return {pending:1}; });
  const souls=await keepLeadSouls(db).catch(error=>{ console.error('Lead souls:',error.message); return {pending:1}; });
  if(done.pending||souls.pending) setTimeout(cleanUp,60000);
 };
 cleanUp();
 // A profile the previous release made but had not yet pointed at the Company's shared Skills folder when the update
 // stopped it is shared once, with its lock (#1074): the update's cutover lists them, which may come after this start, so
 // this asks every minute until each listed profile is shared or gone; a later start finds none.
 const finishShares=async()=>{
  const done=await finishProfileShares(db).catch(error=>{ console.error('Profile shares:',error.message); return {pending:1}; });
  if(done.pending&&!stopping) setTimeout(finishShares,60000).unref();
 };
 finishShares();
}
// Good morning is a Routine of the main Agent with "send the result to the team chat" on (#1030): the first start after
// the update turns that switch on, once, for each Company's existing Good morning job, and records it. A Company whose
// Engine does not answer yet is tried again every minute until each is done; a later start finds none to do.
const switchMornings=async()=>{
 const done=await switchGoodMornings(db).catch(error=>{ console.error('Good morning switch:',error.message); return {pending:1}; });
 if(done.pending&&!stopping) setTimeout(switchMornings,60000).unref();
};
switchMornings();
const keyWaits=new Map(); const providerAccounts=new Map(); const alerts=new Map(); const alertsSent=new Map();
await Promise.all([
 // A new Company's Engine may not answer yet when the Company is made: its shared space and its first profile are made
 // once it does, and that profile is given the time zone of the browser that made the Company (#4341); nothing else is
 // done here (#1057).
 selfHosted&&loop('Hermes',async()=>{ await keepCompanyProfiles(db); await giveFirstZones(db); },2000),
 // The exception for Provider keys (probe #936): an Agent waiting for the Company's keys starts once its profile has them.
 // No Agent is moved between profiles (#1058).
 selfHosted&&loop('Agent key waits',()=>releaseKeyWaits(db,{waiting:keyWaits}),2000),
 // A row kept beside a Card whose task is gone from its Company's Engine is forgotten by the slow check for drift, every
 // five minutes and never on a page read (#836, ADR 0031 item 4): any install whose Companies have Engines.
 loop('Card rows',()=>keepKanbanCards(db,{}),60000),
 // A Conversation's row whose session is gone from its Engine, as when its Agent was deleted, is forgotten by the same
 // slow check for drift, every five minutes (#881).
 loop('Conversation rows',()=>keepConversationRows(db,{}),60000),
 // A branch's Engine copy left with no Conversation row, as when its row's write was refused or interrupted, is adopted
 // by the slow check for drift, every five minutes: the missing row is made for its parent's person and Agent (#1694).
 loop('Conversation branches',()=>keepBranchConversations(db,{}),60000),
 // An Agent the main Agent made with the plugin's tool and the Conversation did not see made is added to the Company's
 // list by the slow check for drift, every five minutes (#885, lib/made-agents.mjs).
 selfHosted&&loop('Made Agents',()=>keepMadeAgents(db,{}),60000),
 // What stands paused of each Company's Agents, for the line on every screen, the Activity log and the Administrators' alert (#5938).
 loop('Agent pauses',()=>keepAgentPauses(db),10000),
 // Each Company's Engine takes its subscription accounts in the Owner's order, and each move it made from one account to
 // the next is logged once (#621).
 loop('Provider accounts',()=>keepProviderAccounts(db,{memory:providerAccounts}),10000),
 // The Administrators are told in the bell when an AI account stops and no other can take over, and the alert ends with
 // the fault: nobody need be on a page (#4438, lib/company-alerts.mjs). Each new one is then sent once to the browsers they
 // turned notifications on in (#4439, lib/company-alert-push.mjs), also when an Engine could not be asked this time.
 loop('Company alerts',async()=>{
  const failed=[];
  for(const pass of [()=>keepCompanyAlerts(db,{memory:alerts}),()=>pushCompanyAlerts(db,{sent:alertsSent})]) try { await pass(); } catch(error) { failed.push(error); }
  if(failed.length) throw failed.length>1?new Error(failed.map(error=>error.message).join('; ')):failed[0];
 },60000),
 // A memory or skill change whose log the app could not write is logged once by this pass (#370).
 loop('Held changes',()=>logHeldAgentChanges(db),60000),
 // Plan board files a row names are written to the install's storage when they wait to be (a description image's copy,
 // or one carried from the Add-on's schema, #1719), then those no row names go from it: a deleted or erased attachment's,
 // sticker's or description image's, and one sent that no row took within ten minutes (#1375, lib/plan-board-files.mjs).
 loop('Plan board files',()=>keepPlanBoardFiles(db),5000),
 // An Agent a Member mentioned on a Plan card: its Run started with its tools' grant, and closed once the Engine says it
 // ended, taking the grant back (#1384, lib/plan-board-mentions.mjs).
 loop('Plan board mentions',()=>keepPlanBoardMentions(db),2000),
 // An AI act a Member asked on a Plan card: the main Agent's Run started with its tools' grant, and closed once the
 // Engine says it ended, taking the grant back (#1385, lib/plan-board-acts.mjs).
 loop('Plan board acts',()=>keepPlanBoardActs(db),2000),
 // Screen notes' pictures: those thirty days after a note went live or closed are dropped, their words kept, and those
 // a deleted note, account or Company let go of leave the private bucket (#4104, ADR 0077, lib/screen-note-pictures.mjs).
 loop('Screen note pictures',()=>keepScreenNotePictures(db),5000),
 // The images of a whiteboard deleted for good leave the private bucket (#5052, ADR 0092, lib/whiteboards/image-drops.mjs).
 loop('Whiteboard images',()=>emptyDeletedBoards(db),15000),
 // What a Routine's Run did by a standing permission, when the Engine never said that the Run ended (its container stopped): its line
 // in the Activity log, a day after its last call (#5427, ADR 0100, standing_permission_lines).
 loop('Standing permission lines',async()=>{ const {error}=await db.rpc('standing_permission_lines'); if(error) throw error; },60000)]);
