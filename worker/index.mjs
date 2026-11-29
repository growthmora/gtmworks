import { checkSettings } from '../lib/settings.mjs';
import { createClient } from '@supabase/supabase-js';
import { markConversationSessions } from '../lib/conversation-archive.mjs';
import { driveHandovers } from '../lib/handovers.mjs';
import { driveGoodMornings } from '../lib/good-morning-runs.mjs';
import { keepRunningRoutines } from '../lib/routine-runs.mjs';
import { selfHosted as isSelfHosted, enginePass } from '../lib/company-engine.mjs';
import { keepCompanyProfiles, keepAgentProfiles, moveAgentProfiles, releaseKeyWaits, checkAgentTools, keepLeadSouls } from '../lib/company-profiles.mjs';
import { keepSharedSkills, releaseTeamLessons } from '../lib/shared-skills.mjs';
import { cleanUpProfiles } from '../lib/profile-cleanup.mjs';
import { keepMadeAgents } from '../lib/made-agents.mjs';
import { keepKanbanCards } from '../lib/kanban-card-rows.mjs';
import { keepConversationRows } from '../lib/conversation-drift.mjs';
import { keepHeldConversationRuns } from '../lib/conversation-held-runs.mjs';
import { logHeldAgentChanges } from '../lib/agent-change-log.mjs';
import { keepProviderAccounts } from '../lib/provider-switches.mjs';
checkSettings();
// The worker's elevated database client; every loop uses it.
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
let stopping=false;
process.on('SIGTERM',()=>{stopping=true}); process.on('SIGINT',()=>{stopping=true});
// Each kind of work keeps its own loop, so a start that waits on an engine never delays the others; a job Lead handed
// another Agent (#317) is one. Channels are switched off (#922) and the old board's notes left with it (#846): neither
// has a loop. A Conversation's Runs are the Engine's own (#883): the worker only
// lets go of the Runs a row holds once they ended (Held Conversation Runs). A loop waits `every`
// milliseconds between passes, and stops waiting as soon as the worker is asked to stop.
const pause=every=>new Promise(resolve=>{ const end=Date.now()+every; const tick=()=>stopping||Date.now()>=end?resolve():setTimeout(tick,Math.min(1000,end-Date.now())); tick(); });
// The stack starts the worker beside the gateway and PostgREST (after a backup, an update), so the database may not answer
// yet: wait up to a minute for one answer before the first pass. A database that never answers still fails every pass.
for(let tries=60;tries>0&&!stopping;tries--) { const {error}=await db.rpc('setup_is_open').then(answer=>answer,error=>({error})); if(!error) break; await pause(1000); }
// Each pass reads a Company's Engine record once (lib/company-engine.mjs enginePass, #781).
const loop=async(name,work,every=1000)=>{ while(!stopping) { try { await enginePass(work); } catch(error) { console.error(`${name} worker:`,error.message); } await pause(every); } };
// A self-hosted install gives each company its own profile in the bundled Hermes and keeps its tools, and those of each
// Agent's own profile, in step with the company's Agent level (ADR 0014, ADR 0016), gives each company one shared Skills
// folder that every one of its Agent profiles reads, holding its Company knowledge (#122, #344) and lets go of the team's
// lessons a profile held locked (#929), gives a main Agent still holding the old default soul the manager's (#434), and
// moves each Agent still on its company's profile to its own once that profile reads the folder (#121), and starts an
// Agent waiting for a model once its own profile has the Company's Providers (#660); a hosted one has none. Every
// Company and Agent profile is read, so one the Engine lost is made again. gtmworks's plugin and the money rule are no
// part of it: both arrive with the install and the rule lives in the plugin's prompt section (#1056, spec #1054). Each
// call asks the one module for the Engine of the Company it serves (lib/company-engine.mjs), and Runs go to that Engine on
// each Agent's profile (#342, ADR 0018).
const selfHosted=isSelfHosted();
// The first start after the update takes gtmworks's old plugin copy and instructions' section out of every profile once
// (#1056); a profile found clean is not written again, so later starts do nothing. The update starts this worker before
// the app writes the Company's Engine record, and an Engine can be slow or briefly unavailable: cleanup retries those
// profiles within its first two minutes, and keeps trying every minute beside the loops until every profile is clean.
if(selfHosted) {
 const cleanUp=async()=>{
  const done=await cleanUpProfiles(db,{waitMs:120000}).catch(error=>{ console.error('Profile cleanup:',error.message); return {pending:1}; });
  if(done.pending) setTimeout(cleanUp,60000);
 };
 cleanUp();
}
const waiting=new Map(); const moving=new Map(); const keyWaits=new Map(); const providerAccounts=new Map();
await Promise.all([loop('Handovers',()=>driveHandovers(db,{})),
 // Each archived or restored Conversation's session takes the same mark in its Engine once the Engine answers (#674).
 loop('Conversation archive marks',()=>markConversationSessions(db),5000),
 // Each finished run of a Company's Good morning job becomes that morning's message for its Members (#183).
 loop('Good morning',()=>driveGoodMornings(db),30000),
 // Which Routines each Agent runs now, so its face shows it working (#699); the database counts each set two minutes.
 loop('Running Routines',()=>keepRunningRoutines(db),15000),
 selfHosted&&loop('Hermes',async()=>{ await keepCompanyProfiles(db,{waiting}); await keepLeadSouls(db,{}); },2000),
 selfHosted&&loop('Agent profiles',async()=>{ await keepAgentProfiles(db,{}); await moveAgentProfiles(db,{waiting:moving}); await releaseKeyWaits(db,{waiting:keyWaits}); },2000),
 // What gtmworks keeps in each profile (the shared Skills) is written when it changed, with a slow pass for drift, and an
 // Engine that does not answer is left alone a while (#772): its own loop, so a slow write never holds a new Agent's
 // profile or an Agent waiting for a model key. The rule and the plugin are not here: both arrive with the install
 // (#1056), and this pass goes with #1057, when a profile is made with its shared Skills.
 selfHosted&&loop('Shared Skills',async()=>{ await keepSharedSkills(db,{}); await releaseTeamLessons(db,{}); },2000),
 selfHosted&&loop('Agent tools',()=>checkAgentTools(db,{}),300000),
 // A row kept beside a Card whose task is gone from its Company's Engine is forgotten by the slow check for drift, every
 // five minutes and never on a page read (#836, ADR 0031 item 4): any install whose Companies have Engines.
 loop('Card rows',()=>keepKanbanCards(db,{}),60000),
 // A Conversation's row whose session is gone from its Engine, as when its Agent was deleted, is forgotten by the same
 // slow check for drift, every five minutes (#881).
 loop('Conversation rows',()=>keepConversationRows(db,{}),60000),
 // A Run an Engine Conversation's row holds is let go once the Engine says it ended, when nobody had the Conversation open
 // to see its end, so the Agent's face stops showing it working (#882).
 loop('Held Conversation Runs',()=>keepHeldConversationRuns(db,{}),60000),
 // An Agent the main Agent made with the plugin's tool and the Conversation did not see made is added to the Company's
 // list by the slow check for drift, every five minutes (#885, lib/made-agents.mjs).
 selfHosted&&loop('Made Agents',()=>keepMadeAgents(db,{}),60000),
 // Each Company's Engine takes its subscription accounts in the Owner's order, and each move it made from one account to
 // the next is logged once (#621).
 loop('Provider accounts',()=>keepProviderAccounts(db,{memory:providerAccounts}),10000),
 // A memory or skill change whose log the app could not write is logged once by this pass (#370).
 loop('Held changes',()=>logHeldAgentChanges(db),60000)]);
