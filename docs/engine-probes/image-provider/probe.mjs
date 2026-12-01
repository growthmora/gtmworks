// The image-backend probe of #1131 (spec #1126, vault decision 0099), on the pinned Engine: with only gtmworks's plugin
// enabled, the Engine's own image backend route names the ChatGPT sign-in row, its picker writes `image_gen.provider`
// into a profile and the read-back names it, and the row reports `needs_auth` without a sign-in and `ready` with a test
// credential, for every Agent profile. An Agent's `image_generate` is not offered before the setting is written, is
// offered after it, and answers that its backend has no credential until the sign-in is there. Nothing of production is
// touched and no image is requested from a real provider.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {docker,engine,fail,main,makeProfile,manage,must,sleep,startRun,waitRun} from '../engine-stack/engine.mjs';

const first='ag-0000000000000000000000000011310';
const second='ag-0000000000000000000000000011311';
const lead='co-0000000000000000000000000011310';
const space='cs-0000000000000000000000000011310';
const selected='OpenAI (Codex auth)';
const signIn='openai_codex';
const say=(...parts)=>console.log('image-provider:',...parts);
const matrix=profile=>must(`read the image backend of ${profile}`,manage(`/api/tools/toolsets/image_gen/config?profile=${encodeURIComponent(profile)}`));
const rowOf=listing=>listing.providers.find(provider=>provider.post_setup===signIn);
const pick=(profile,provider)=>must(`pick ${provider} for ${profile}`,manage(`/api/tools/toolsets/image_gen/provider?profile=${encodeURIComponent(profile)}`,{method:'PUT',body:{provider}}));
const saved=profile=>must(`read the saved config of ${profile}`,manage(`/api/config?profile=${encodeURIComponent(profile)}&include_defaults=false`));
const credentialFile=()=>{
 const folder=mkdtempSync(join(tmpdir(),'gw1131-'));
 const file=join(folder,'auth.json');
 writeFileSync(file,JSON.stringify({version:1,providers:{'openai-codex':{tokens:{access_token:'gw1131-test-token',refresh_token:'gw1131-test-refresh'},
  last_refresh:'2026-12-01T00:00:00Z'}}}));
 return {folder,file};
};
const withCredential=async work=>{
 const credential=credentialFile();
 try {
  execFileSync('docker',['cp',credential.file,`${engine.container}:/opt/data/auth.json`]);
  execFileSync('docker',['exec','-u','0',engine.container,'chown','10000:10000','/opt/data/auth.json']);
  return await work();
 } finally {
  execFileSync('docker',['exec','-u','0',engine.container,'sh','-c','rm -f /opt/data/auth.json'],{stdio:'ignore'});
  rmSync(credential.folder,{recursive:true,force:true});
 }
};
// One Run asks the Agent to call `tool_call image_generate`; the fake model keeps the request that carries the tool's
// answer as its last message, so the newest such request is this call's answer.
async function imageCall(profile) {
 const started=await startRun(profile,'CALL tool_call {"name":"image_generate","arguments":{"prompt":"a red cube"}}\nREPLY ok');
 await waitRun(profile,started.run_id);
 const kept=await (await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json();
 const answer=kept.findLast(entry=>entry.last?.role==='tool');
 if(!answer) fail(`a tool answer for ${profile}`,'the fake model kept none');
 return String(answer.last.content);
}
// The deferred tool catalog a Run's `tool_search` answers from: `image_generate` is always deferred (the Engine's
// tools.tool_search.defer), so this is the one place its availability shows (`check_image_generation_requirements`).
async function toolSearch(profile) {
 const started=await startRun(profile,'CALL tool_search {"queries":["image_generate"]}\nREPLY ok');
 await waitRun(profile,started.run_id);
 const kept=await (await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json();
 const answer=kept.findLast(entry=>entry.last?.role==='tool'&&String(entry.last.content).includes('image_generate'));
 return answer?JSON.parse(String(answer.last.content)):null;
}

await main(async()=>{
 say('engine',engine.image);
 say('managed configuration enables only gtmworks\'s plugin: plugins.enabled [gtmworks]');
 await makeProfile(first);
 await makeProfile(second);
 // The main Agent's own profile and the Company's shared Skills folder, for the plugin's make_agent path below (#1057).
 await makeProfile(lead);
 await makeProfile(space);
 docker('exec','-u','0',engine.container,'sh','-c',
  `mkdir -p /opt/data/profiles/${space}/skills/company-knowledge && chown -R 10000:10000 /opt/data/profiles/${space}`);

 // 1. No setting and no sign-in: the Engine lists the ChatGPT row, no profile uses it, and the tool is not offered.
 const before=await matrix(first);
 if(rowOf(before).status!=='needs_auth') fail('the ChatGPT row needs a sign-in',rowOf(before).status);
 if(before.active_provider!==null) fail('a profile uses no backend before one is picked',JSON.stringify(before.active_provider));
 say('no setting, no sign-in: the ChatGPT row is',rowOf(before).status,'and the active backend is',JSON.stringify(before.active_provider));
 const off=await imageCall(first);
 if(!off.includes('not available in this execution context')) fail('image_generate is not offered before the setting is written',off);
 if((await toolSearch(first))?.tools?.image_generate) fail('tool_search is offered image_generate before the setting is written','it named the tool');
 say('no setting: image_generate answered',JSON.stringify(off.slice(0,90)));

 // 2. The Engine's picker writes the setting, and the read-back names the row.
 await pick(first,selected);
 await pick(second,selected);
 const config=await saved(first);
 if(config.image_gen?.provider!=='openai-codex') fail('the picker writes image_gen.provider',JSON.stringify(config.image_gen));
 const secondConfig=await saved(second);
 if(secondConfig.image_gen?.provider!=='openai-codex') fail('the picker writes image_gen.provider to the second profile',JSON.stringify(secondConfig.image_gen));
 const afterPick=await matrix(first);
 if(afterPick.active_provider!==selected) fail('the read-back names the picked row',JSON.stringify(afterPick.active_provider));
 const secondPick=await matrix(second);
 if(secondPick.active_provider!==selected) fail("the second profile's read-back names the picked row",JSON.stringify(secondPick.active_provider));
 if(rowOf(afterPick).status!=='needs_auth') fail('the ChatGPT row still needs its sign-in',rowOf(afterPick).status);
 say('the picker wrote image_gen.provider to both profiles and each read-back named',JSON.stringify(afterPick.active_provider),'and',JSON.stringify(secondPick.active_provider));
 // The plugin's own creation path, not a search of its source: a marked Owner's session calls gtmworks_make_agent in the
 // Engine, and the profile it makes has the main Agent's saved image_gen.provider.
 await pick(lead,selected);
 const made=execFileSync('docker',['exec','-i','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-'],{encoding:'utf8',
  input:`import importlib.util, json, sys
sys.dont_write_bytecode = True
from pathlib import Path
from hermes_constants import set_hermes_home_override
from hermes_cli.config import read_user_config_raw
set_hermes_home_override('/opt/data/profiles/${lead}')
spec = importlib.util.spec_from_file_location('gtmworks', '/opt/hermes/plugins/gtmworks/__init__.py',
                                             submodule_search_locations=['/opt/hermes/plugins/gtmworks'])
plugin = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = plugin
spec.loader.exec_module(plugin)
plugin.marks.mark('probe-owner-session', 'Probe Person')
answer = json.loads(plugin.make_agent({'name': 'Probe Made Agent', 'speciality': 'Makes one test image.',
                                      'instructions': 'Do the probe.'}, session_id='probe-owner-session'))
print('MAKE_ANSWER=' + json.dumps(answer))
if not answer.get('success'):
    raise SystemExit(1)
config = read_user_config_raw(Path('/opt/data/profiles') / answer['profile'] / 'config.yaml')
print('IMAGE_PROVIDER=' + str((config.get('image_gen') or {}).get('provider')))
`});
 const provider=/^IMAGE_PROVIDER=(.*)$/m.exec(made)?.[1];
 if(provider!=='openai-codex') fail("the plugin's make_agent copies the image backend",made.slice(-800));
 say("the plugin's gtmworks_make_agent made an Agent whose saved image backend is",provider);
 // The row is still not ready, so the Engine's own tool availability check leaves the tool out of the context: the setting
 // alone does not offer it, and the row's `ready` is what does (step 3).
 const waiting=await imageCall(first);
 if(!waiting.includes('not available in this execution context')) fail('image_generate waits for the sign-in',waiting);
 if((await toolSearch(first))?.tools?.image_generate) fail('tool_search is offered image_generate only once the sign-in is there','it named the tool without one');
 say('with the setting and no sign-in: the ChatGPT row reports',rowOf(afterPick).status,'and image_generate answered',
  JSON.stringify(waiting.slice(0,90)));

 // 3. A test credential in the root profile makes the ChatGPT row ready for every Agent, with no image requested.
 await withCredential(async()=>{
  // The Engine caches a tool's availability probe for 30 s (tools/registry.py _CHECK_FN_TTL_SECONDS), and the Run above
  // just recorded the "no credential" verdict; the next probe, inside a new turn, sees the sign-in after that.
  await sleep(35000);
  const [ready,other]=await Promise.all([matrix(first),matrix(second)]);
  if(rowOf(ready).status!=='ready'||rowOf(other).status!=='ready') fail('the ChatGPT row is ready for every Agent',JSON.stringify([rowOf(ready).status,rowOf(other).status]));
  if(ready.active_provider!==selected||other.active_provider!==selected) fail('both profiles keep the picked row',JSON.stringify([ready.active_provider,other.active_provider]));
  say('with a test credential in the root profile: the ChatGPT row is ready for',first,'and',second,'and both name the active backend',
   JSON.stringify(ready.active_provider));
  const search=await toolSearch(first);
  const found=search?.tools?.image_generate;
  if(!found) fail('tool_search offers image_generate with the sign-in',JSON.stringify(search));
  say('with the sign-in, tool_search offers image_generate:',JSON.stringify(found.source_name),'(no image was requested)');
 });

 // 4. The credential gone, the row needs its sign-in again; nothing is cached between Runs.
 const gone=await matrix(first);
 if(rowOf(gone).status!=='needs_auth') fail('the ChatGPT row needs a sign-in again once it is removed',rowOf(gone).status);
 say('with the credential removed: the ChatGPT row is',rowOf(gone).status,'again');
});
