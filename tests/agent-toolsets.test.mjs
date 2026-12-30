import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { sharedSkillNames } from '../lib/shared-skills.mjs';
import { disabledToolsets, eventToolsets, everyAgentGets, noAgentGets, refusedTools, heldSetting, managedPlatforms, managedSettings, managedToolsets, fixedToolsets, profileConfig, profileSettingsDiffer, appToolset, forbiddenOf, companyProfile, isAgentProfile, isMainAgentProfile, mainAgentToolset, workFolder } from '../lib/agent-toolsets.mjs';

// The 33 toolsets the pinned release names for a session (tools/toolsets.py, TOOLSETS keys of v1.1.0, without the `hermes-*`
// entries, which are whole Hermes surfaces rather than a session's toolset), so a misspelt name fails here instead of
// being ignored by Hermes, and a new one of the pin cannot go unnamed in ADR 0042.
const pinnedToolsets=['web','search','x_search','vision','video','image_gen','video_gen','computer_use','terminal','skills','browser','cronjob','file','tts','todo','memory','context_engine',
 'session_search','connections','project','bot_room','desktop_ui','onboarding','catalog','clarify','code_execution','delegation','kanban','debugging','safe','coding',
 'discord','discord_admin'];

test('every Agent gets the terminal, files, code and sub-agents in the work sandbox, its own Screen, the board and its App sign-ins', () => {
  // ADR 0018: web, vision, image generation, skills, the task list, memory, session search, the question tool,
  // scheduled work, the work sandbox's terminal, files and code execution (#393), its Screen (#711), the Engine's
  // Kanban board (spec #831) and sub-agents (#29, #1055), read as one literal list so a change is seen here; since
  // #1120 X search, video analysis and video generation, which ADR 0042 records as running in the Engine's container
  // and writing only under its own cache; and since #1133 Hermes's own connections tool, which starts an App's sign-in
  // for an Administrator's Conversation (ADR 0020).
  assert.deepEqual([...everyAgentGets],['web','x_search','vision','video','image_gen','video_gen','skills','todo','memory','session_search','clarify','cronjob',
   'terminal','file','code_execution','computer_use','kanban','delegation','connections']);
  for(const name of [...everyAgentGets,...noAgentGets]) assert.ok(pinnedToolsets.includes(name),name);
  assert.deepEqual(fixedToolsets(),[...everyAgentGets]);
  assert.ok(fixedToolsets().includes('delegation'),'every Agent has sub-agents');
  // What is an Agent's own, written when its profile is made: its start folder. The tools, approvals and Screen are the
  // managed configuration's (scripts/engine-managed.yml, ADR 0040), so no profile write states them.
  assert.equal(workFolder,'/work');
  assert.deepEqual(profileConfig('ag-a0000000000000000000000000000001'),{terminal:{cwd:'/work/ag-a0000000000000000000000000000001'}});
  assert.equal(Object.hasOwn(profileConfig('ag-a0000000000000000000000000000001'),'platform_toolsets'),false);
});

test('the install\'s managed configuration is this module\'s list, for the Run API, a board worker and team chat turn, and a Routine', () => {
  // ADR 0040: the Engine holds every Agent's tools once, in the file every Engine mounts. A managed list is every
  // profile's list and a profile's own write cannot change it (docs/engine-probes/profile-setup.md, question 1).
  const managed=load(readFileSync('scripts/engine-managed.yml','utf8'));
  // #1355: a Routine's run is the Engine's `cron` platform, which falls back to Hermes's default (no `kanban`, no video
  // tools, no X search, no plugin toolset) unless the managed file names it: every Agent gets the same list there too.
  assert.deepEqual(managed.platform_toolsets,{api_server:[...managedToolsets],cli:[...managedToolsets],cron:[...managedToolsets],webhook:[...eventToolsets]});
  // #4203: a Run an outside event started has no App and no plugin tool.
  assert.deepEqual(eventToolsets,['web','vision','clarify','no_mcp']);
  assert.deepEqual(managed.known_plugin_toolsets,{webhook:[mainAgentToolset]});
  assert.deepEqual([...managedPlatforms,'webhook'],Object.keys(managed.platform_toolsets),'the module names every platform the file holds');
  assert.deepEqual(managedToolsets,[...everyAgentGets,mainAgentToolset]);
  assert.deepEqual(managed.agent.disabled_toolsets,[...disabledToolsets]);
  // #5402: `browser` is not disabled as a whole, which would take the plugin's browser_vault away too: it is in no list, and its
  // other tools are refused by name.
  assert.deepEqual(noAgentGets.filter(name=>!disabledToolsets.includes(name)),['browser']);
  assert.deepEqual(managed.approvals.tools,Object.fromEntries(refusedTools.map(tool=>[tool,'deny'])));
  assert.ok(Object.values(managed.platform_toolsets).every(list=>!list.includes('browser')));
  assert.equal(managed.approvals.unattended_mode,'approve','code runs unattended');
  assert.equal(managed.approvals.single_query_mode,'approve','a board worker\'s dangerous command runs');
  assert.equal(managed.bot_desktop.auto_start,true,'the Screen starts by itself');
  // #1155: every locked shared Skill of the Company's shared space loads in every session, the Company knowledge first,
  // and the plugin's make-Agent tool locks the same list on the profile it makes.
  assert.deepEqual(managed.skills.auto_load,[...sharedSkillNames],'the locked shared Skills load in every session');
  // #2959: the rule that a draft has one copy, its Task's description, loads in every session too.
  assert.deepEqual(managed.skills.auto_load,['company-knowledge','business-lines','task-drafts']);
  // #1211: every key the file holds is described once, with its reason, for an Agent's Advanced settings to draw as held.
  const leaves=(value,at='')=>value&&typeof value==='object'&&!Array.isArray(value)?Object.entries(value).flatMap(([key,each])=>leaves(each,at?`${at}.${key}`:key)):[at];
  assert.deepEqual(leaves(managed).sort(),Object.keys(managedSettings).sort(),'the managed file\'s keys are the ones the module describes');
  assert.equal(managedSettings['bot_desktop.auto_start'],'heldScreen');
  // #5582 (ADR 0105, item 9): a Routine's flagged command passes as a Task's, for every Agent; how far a goal and a sub-agent
  // go is Hermes's own, and one Agent's to lower.
  assert.equal(managed.approvals.cron_mode,'approve');
  assert.equal(heldSetting('approvals.cron_mode'),'heldApprovals');
  assert.deepEqual([managed.goals,managed.delegation,heldSetting('goals.max_turns'),heldSetting('delegation.max_iterations')],[undefined,undefined,null,null]);
  // #1483: every Agent learns by itself; both write approvals stay off for every profile, and a profile's own value is
  // held as a managed key, drawn with its reason and refused on every write path.
  assert.equal(managed.memory.write_approval,false,'no note waits for an approval');
  assert.equal(managed.skills.write_approval,false,'no Skill waits for an approval');
  assert.equal(managedSettings['memory.write_approval'],'heldLearning');
  assert.equal(managedSettings['skills.write_approval'],'heldLearning');
  // #1492: every Agent hears of a person's reaction to its message at the start of its next Turn.
  assert.equal(managed.display.message_reactions,true);
  assert.equal(managedSettings['display.message_reactions'],'heldReactions');
  const plugin=readFileSync('lib/engine/gtmworks-plugin/__init__.py','utf8');
  assert.deepEqual(JSON.parse(`[${/^SHARED_SKILLS = \(([^)]*)\)$/m.exec(plugin)?.[1]}]`),[...sharedSkillNames],'the make-Agent tool locks every shared Skill');
});

test('every Agent\'s Screen wakes when the Agent needs it and sleeps after the Engine\'s idle time', () => {
  // #711: computer_use is offered on every profile, browser (its browser_exec runs in the Engine's container) never is,
  // and the managed Screen starts by itself; the idle stop is the Engine's own default, which gtmworks does not write.
  const own='ag-a0000000000000000000000000000001';
  assert.ok(fixedToolsets().includes('computer_use'));
  assert.ok(!noAgentGets.includes('computer_use'));
  assert.ok(noAgentGets.includes('browser'));
  // A saved config whose Screen would not start by itself, or starts in another folder, is not this profile's.
  const kept={terminal:{cwd:`/work/${own}`},approvals:{unattended_mode:'approve'},bot_desktop:{auto_start:true}};
  assert.equal(profileSettingsDiffer(kept,own),false);
  assert.equal(profileSettingsDiffer({...kept,bot_desktop:{auto_start:false}},own),true,'a Screen that does not wake by itself');
  assert.equal(profileSettingsDiffer({...kept,bot_desktop:{}},own),true,'the Engine\'s default, off');
});

test('a profile starts in its own folder in the work folder and needs no approval for code, or it is not this profile\'s', () => {
  const own='ag-a0000000000000000000000000000001';
  const other='co-10000000000000000000000000000002';
  // Two profiles, two start folders: each Agent's commands start in the folder named for its own profile (#393).
  assert.deepEqual(profileConfig(own).terminal,{cwd:`/work/${own}`});
  assert.deepEqual(profileConfig(other).terminal,{cwd:`/work/${other}`});
  assert.notEqual(profileConfig(own).terminal.cwd,profileConfig(other).terminal.cwd);
  assert.equal(profileSettingsDiffer({terminal:{cwd:`/work/${own}`},approvals:{unattended_mode:'approve'},bot_desktop:{auto_start:true}},own),false);
  assert.equal(profileSettingsDiffer({terminal:{cwd:`/work/${other}`},approvals:{unattended_mode:'approve'},bot_desktop:{auto_start:true}},own),true,'another profile\'s folder');
  assert.equal(profileSettingsDiffer({terminal:{cwd:'/work'},approvals:{unattended_mode:'approve'},bot_desktop:{auto_start:true}},own),true,'the work folder itself');
  assert.equal(profileSettingsDiffer({terminal:{cwd:'.'},approvals:{unattended_mode:'approve'},bot_desktop:{auto_start:true}},own),true,'the Engine\'s own disk');
  assert.equal(profileSettingsDiffer({terminal:{cwd:`/work/${own}`},bot_desktop:{auto_start:true}},own),true,'a profile that would ask a person to approve each call');
  assert.equal(profileSettingsDiffer({approvals:{unattended_mode:'deny'},terminal:{cwd:`/work/${own}`},bot_desktop:{auto_start:true}},own),true);
});

test('no Agent gets a switch for browser, speech, project, desktop, catalog or onboarding', () => {
  // #1133: Hermes's connections tool left this list — every Agent is offered it, and an Administrator's Conversation is
  // what may start a sign-in (the plugin refuses any other session).
  assert.deepEqual([...noAgentGets],['browser','tts','project','desktop_ui','catalog','onboarding']);
  for(const name of noAgentGets) {
   assert.ok(!fixedToolsets().includes(name),`${name} is never offered`);
   assert.ok(!everyAgentGets.includes(name),`${name} is no Agent's`);
  }
  assert.deepEqual(forbiddenOf(['web','browser','terminal','tts','project']),['browser','tts','project']);
});

test('every toolset of the pinned Engine has its state, its reason and its way back in ADR 0042', () => {
 // #1120, ADR 0042: the record is the table, the module holds the two lists, and neither may drift. The 33 are the
 // pinned Engine's static toolsets (tools/toolsets.py of v1.1.0) without the hermes-* bundles, which are whole Hermes surfaces.
 const record=readFileSync('docs/adr/0042-every-toolset-has-its-state-and-its-reason-written.md','utf8');
 const rows=[...record.matchAll(/^\| `([a-z_]+)` \| (on|off|not offered) \| (.+?) \| (.+?) \|$/gm)]
  .map(([,name,state,why,would])=>({name,state,why,would}));
 assert.deepEqual(rows.map(row=>row.name).sort(),[...pinnedToolsets].sort(),'the record names every toolset of the pinned Engine, once');
 for(const row of rows) {
  const expected=everyAgentGets.includes(row.name)?'on':noAgentGets.includes(row.name)?'off':'not offered';
  assert.equal(row.state,expected,`${row.name} is ${expected} in the module and ${row.state} in the record`);
  if(row.state!=='on') {
   assert.notEqual(row.why,'—',`${row.name} says why it is not on`);
   assert.notEqual(row.would,'—',`${row.name} says what would let it on`);
  }
 }
 // A toolset kept off is the module's disabled list, not merely one that is not offered.
 assert.deepEqual(rows.filter(row=>row.state==='off').map(row=>row.name).sort(),[...noAgentGets].sort());
});

test('a Company\'s own App is beside the fixed set, and a toolset the Engine adds later is not', () => {
  // An App (#30) is an MCP server gtmworks wrote into the profile's config, which an Engine may report as a toolset of
  // its own under the server's name or the registry's `mcp-<server>`; a managed list does not erase it (probe, question 1).
  assert.equal(appToolset('klaviyo',['klaviyo']),true);
  assert.equal(appToolset('mcp-klaviyo',['klaviyo']),true);
  assert.equal(appToolset('klaviyo',[]),false,'an App toolset the Company does not have');
  assert.equal(appToolset('acme',['klaviyo']),false,'a toolset the Engine added later');
  // An App named like a fixed toolset is its own `mcp-` toolset: the fixed one is never mistaken for it.
  assert.equal(appToolset('web',['web']),false,'the fixed web is no App');
  assert.equal(appToolset('mcp-web',['web']),true,'an App called web is its mcp-web');
  // A toolset no Agent gets is never let through, whatever an App is called.
  for(const name of noAgentGets) assert.equal(appToolset(name,[name]),false,`${name} is no App`);
});

test('a profile name is the Company\'s and an Agent\'s, and nothing else is one', () => {
  assert.equal(companyProfile('10000000-0000-0000-0000-000000000002'),'co-10000000000000000000000000000002');
  assert.match(companyProfile('ABCDEF01-2345-4678-9abc-def012345678'),/^[a-z0-9][a-z0-9_-]{0,63}$/);
  for(const bad of ['default','',null,'10000000-0000-0000-0000-00000000000']) assert.throws(()=>companyProfile(bad),/companyInvalid/);
  assert.ok(isAgentProfile('ag-a0000000000000000000000000000001'));
  for(const bad of ['default','co-a0000000000000000000000000000001','ag-1','']) assert.equal(isAgentProfile(bad),false,bad);
  assert.equal(isMainAgentProfile('co-10000000000000000000000000000002'),true);
  for(const other of ['ag-a0000000000000000000000000000001','cs-10000000000000000000000000000002','default','co-x',null]) assert.equal(isMainAgentProfile(other),false);
});

const sources=(directory,pattern=/\.(mjs|js|ts|tsx)$/)=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
 if(entry.name==='node_modules'||entry.name==='ci-logs'||entry.name.startsWith('.')) return [];
 const path=`${directory}/${entry.name}`;
 if(entry.isDirectory()) return sources(path,pattern);
 return pattern.test(entry.name)?[path]:[];
});

test('no level route, level function, policy copy or level setting is left in the code', () => {
 const gone=[
  [/set_agent_level/, 'set_agent_level'],
  [/engine_tool_policy/, 'engine_tool_policy'],
  [/\bagent_level\b(?!_changed)/, 'the agent_level column'],
  [/agent-levels\.mjs/, 'lib/agent-levels.mjs'],
  [/agent-level\/route/, 'the level route'],
  [/\b(levelConfig|levelToolsets|agentLevels|toolPolicy|riskyToolsets|riskyOf)\b/, 'the level table'],
  [/agentLevel(Title|Hint|OwnerOnly|NotAllowed|Invalid)/, 'the level setting'],
  [/agentLevelPending/, 'the level-pending error'],
 ];
 // Both message catalogues are read as text, so a level setting that only survives in one language fails here too.
 const files=[...sources('app'),...sources('lib'),...sources('scripts'),...sources('worker'),...sources('tests'),
  ...sources('lib/messages',/\.json$/),...sources('supabase/tests',/\.sql$/)]
  // The staged removal's own test names what the first step keeps and the cutover removes (ADR 0023).
  .filter(file=>!file.endsWith('tests/agent-toolsets.test.mjs')&&!file.endsWith('tests/staged-migrations.test.mjs')&&file!=='supabase/tests/company_profiles.sql');
 for(const file of files) {
  const text=readFileSync(file,'utf8');
  for(const [pattern,name] of gone) assert.doesNotMatch(text,pattern,`${file} still names ${name}`);
 }
});

test('the sub-agents switch, its route and its stored choices are gone from the product', () => {
 // #1055, ADR 0040: every Agent has sub-agents. The database keeps the previous release's function and columns (ADR
 // 0023, no migration drops them), but no product code names them.
 const gone=[
  [/set_agent_subagents/, 'set_agent_subagents'],
  [/subagents_written/, 'the subagents_written parameter'],
  [/changeAgentSubagents/, 'the sub-agents setting'],
  [/\bsubagents\s*:/, 'a subagents setting'],
  [/settingsSubagents(Off|On|Hint|OwnerOnly)?\b/, 'the sub-agents switch\'s words'],
 ];
 const files=[...sources('app'),...sources('lib'),...sources('scripts'),...sources('worker'),...sources('lib/messages',/\.json$/)];
 for(const file of files) {
  const text=readFileSync(file,'utf8');
  for(const [pattern,name] of gone) assert.doesNotMatch(text,pattern,`${file} still names ${name}`);
 }
});

test('the main Agent\'s profile also offers gtmworks\'s own toolset, which its plugin brings, and no other profile does', () => {
  // #884: the plugin of the main Agent's profile registers one tool in the toolset `gtmworks`; the managed list names
  // it, and the plugin's tool is registered on the main Agent's profile alone (probe, question 3).
  const main='co-10000000000000000000000000000002', own='ag-a0000000000000000000000000000001';
  assert.equal(mainAgentToolset,'gtmworks');
  assert.ok(managedToolsets.includes(mainAgentToolset));
  assert.ok(!fixedToolsets().includes(mainAgentToolset),'an Agent\'s Run does not get it from the list');
  assert.equal(isMainAgentProfile(main),true);
  for(const other of [own,'cs-10000000000000000000000000000002','default','co-x',null]) assert.equal(isMainAgentProfile(other),false);
});
