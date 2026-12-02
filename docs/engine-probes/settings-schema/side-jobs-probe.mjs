// The side jobs probe of #1262 (spec #1126, vault decisions 0099 and 0101), on the pinned Engine: which settings the
// Engine's description publishes for a side job's model and provider, what a side job runs on when none is set, whether
// the next use of a side job takes a changed model with no restart, and whether the plugin's own make tool gives a new
// Agent the main Agent's side-job models. A side job's model and provider are written as gtmworks writes them
// (lib/engine-settings.mjs writeSettings): both keys in one PUT /api/config, then the saved values read back
// (include_defaults=false). The side job the Runs show is a Conversation's title, the one every Run makes.
import {execFileSync} from 'node:child_process';
import {docker,engine,fail,main,makeProfile,manage,must,sleep,startRun,waitRun} from '../engine-stack/engine.mjs';

const profile='ag-0000000000000000000000000012620';
const lead='co-0000000000000000000000000012620';
const space='cs-0000000000000000000000000012620';
const say=(...parts)=>console.log('side-jobs:',...parts);
const q=name=>`?profile=${encodeURIComponent(name)}`;
// What the fake model was sent: how many of the requests it kept hold this text (a request's body, compact JSON).
const sent=async text=>(await (await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(text)}`)).json()).count;
const asked=model=>sent(`"model":"${model}"`);
// One side job's provider and model written as gtmworks writes them, and the saved values read back.
async function route(name,job,provider,model) {
 const answer=await manage(`/api/config${q(name)}`,{method:'PUT',body:{config:{auxiliary:{[job]:{provider,model}}}}});
 const saved=(await must('read the saved values',manage(`/api/config${q(name)}&include_defaults=false`))).auxiliary?.[job]??null;
 return {status:answer.status,answer:answer.text.slice(0,80),saved};
}
// A Run, and what its side call (the title) asked for: the models the fake model was sent while it ran, by name.
async function run(label,models) {
 const before=Object.fromEntries(await Promise.all(models.map(async model=>[model,await asked(model)])));
 const titles=await sent('Title');
 const started=await startRun(profile,`REPLY ${label}`);
 const done=await waitRun(profile,started.run_id);
 // The title is asked for after the reply; give it a moment to reach the fake model.
 for(let tries=0;tries<40&&await sent('Title')===titles;tries++) await sleep(250);
 const after=Object.fromEntries(await Promise.all(models.map(async model=>[model,await asked(model)-before[model]])));
 return {status:done.status,title:await sent('Title')-titles,after};
}

await main(async()=>{
 say('engine',engine.image);
 await makeProfile(profile);

 // J1. The settings the description publishes for each side job.
 const {fields}=await must('read the settings description',manage(`/api/config/schema${q(profile)}`));
 const blocks=new Map();
 for(const [key,field] of Object.entries(fields)) {
  const found=/^auxiliary\.([^.]+)\.([^.]+)$/.exec(key);
  if(found) (blocks.get(found[1])??blocks.set(found[1],[]).get(found[1])).push(`${found[2]}:${field.type}`);
 }
 const jobs=[...blocks].filter(([,keys])=>keys.includes('model:string')&&keys.includes('provider:string')).map(([job])=>job);
 say('J1 side jobs with a model and a provider:',jobs.length,jobs.join(' '));
 say('J1 blocks under auxiliary without both:',[...blocks.keys()].filter(job=>!jobs.includes(job)).join(' ')||'none');
 say('J1 the keys of each side job:',JSON.stringify(Object.fromEntries(jobs.map(job=>[job,blocks.get(job).join(' ')]))));
 say('J1 every side job has an address and a key:',jobs.every(job=>blocks.get(job).includes('base_url:string')&&blocks.get(job).includes('api_key:string')));
 say('J1 e.g.',JSON.stringify(fields['auxiliary.title_generation.model']),JSON.stringify(fields['auxiliary.title_generation.provider']));
 say('J1 any side-job model or provider a select:',jobs.some(job=>fields[`auxiliary.${job}.model`].type!=='string'||fields[`auxiliary.${job}.provider`].type!=='string'));

 // J2. What a side job runs on when none is set: the Engine's defaults, and the title a Run asks for with nothing written.
 const defaults=await must('read the defaults',manage('/api/config/defaults'));
 const shapes=new Map();
 for(const job of jobs) { const each=defaults.auxiliary?.[job]; const shape=`${JSON.stringify(each?.provider)}+${JSON.stringify(each?.model)}`; shapes.set(shape,[...(shapes.get(shape)??[]),job]); }
 say('J2 each side job\'s default provider+model:',JSON.stringify(Object.fromEntries(shapes)));
 const plain=await run('nothing set',['fake-model']);
 say('J2 a Run with no side job set:',plain.status,'| title calls',plain.title,'| sent to the main model fake-model',plain.after['fake-model'],'(the Run and its title)');

 // J3. A side job's model written, and the next use of it, with no restart.
 const models=['fake-model','probe-side-a','probe-side-b'];
 for(const [provider,model] of [['custom','probe-side-a'],['custom','probe-side-b'],['auto','']]) {
  const written=await route(profile,'title_generation',provider,model);
  say('J3 written',`${provider}/${model}`,'| answered',written.status,written.answer,'| saved',JSON.stringify(written.saved));
  const next=await run(`after ${provider}/${model}`,models);
  say('J3 the next Run, no restart:',next.status,'| title calls',next.title,'| sent',JSON.stringify(next.after));
 }

 // J4. The plugin's own make tool gives a new Agent the main Agent's side-job models, never its address or key.
 await makeProfile(lead);
 await makeProfile(space);
 docker('exec','-u','0',engine.container,'sh','-c',
  `mkdir -p /opt/data/profiles/${space}/skills/company-knowledge && chown -R 10000:10000 /opt/data/profiles/${space}`);
 await must('give the main Agent side-job models',manage(`/api/config${q(lead)}`,{method:'PUT',body:{config:{auxiliary:{
  vision:{provider:'custom',model:'probe-vision',base_url:'http://probe.invalid/v1',api_key:'probe-not-a-key'},title_generation:{provider:'custom',model:'probe-title'}}}}}));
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
answer = json.loads(plugin.make_agent({'name': 'Probe Side Jobs', 'speciality': 'Checks its side jobs.',
                                      'instructions': 'Do the probe.'}, session_id='probe-owner-session'))
print('MAKE_ANSWER=' + json.dumps(answer))
if not answer.get('success'):
    raise SystemExit(1)
config = read_user_config_raw(Path('/opt/data/profiles') / answer['profile'] / 'config.yaml')
print('SIDE_JOBS=' + json.dumps(config.get('auxiliary')))
`});
 const held=JSON.parse(/^SIDE_JOBS=(.*)$/m.exec(made)?.[1]??'null');
 if(held?.vision?.model!=='probe-vision'||held?.title_generation?.model!=='probe-title') fail("the plugin's make_agent copies the side jobs' models",made.slice(-800));
 say("J4 the plugin's gtmworks_make_agent made an Agent whose saved side jobs are",JSON.stringify(held));
 say('engine',engine.image);
});
