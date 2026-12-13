import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { engineServing } from './engine-records.mjs';
import { inReadScope, companyEngine } from '../lib/engine/handle.mjs';
import { prefetchReads, deadline } from '../lib/engine/read-batch.mjs';
import { manage } from '../lib/engine/wire.mjs';
import { servedEnvs } from '../lib/served-models.mjs';
import { readPath } from '../lib/engine/read-paths.mjs';

// #2478: one call to gtmworks's plugin answers many of the Engine's own read routes, so a Settings part reads every
// Agent's profile at once. Over the plugin's own Python (the module that decides which paths it answers and how they are
// asked, with a stand-in for the dashboard's application); and over the Hermes wire fake through the driver.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const hex=c=>c.repeat(32);
const script=String.raw`
import asyncio, importlib.util, json, pathlib, sys

spec = importlib.util.spec_from_file_location('profile_reads', pathlib.Path(sys.argv[1]) / 'profile_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
profile = 'ag-' + 'a' * 32
out = {}
good = [
    '/api/profiles', '/api/config/defaults', '/api/providers/oauth', '/api/credentials/pool', '/api/credentials/pool?profile=default',
    f'/api/config?profile={profile}', f'/api/config?profile={profile}&include_defaults=false', f'/api/config/schema?profile={profile}',
    f'/api/env?profile={profile}', f'/api/model/options?profile={profile}', f'/api/tools/toolsets/image_gen/config?profile={profile}',
    f'/api/providers/oauth?profile={profile}', f'/api/mcp/catalog?profile={profile}',
    f'/api/skills?profile={profile}', f'/api/skills/content?profile={profile}&name=social-post-copy', f'/api/learning/graph?profile={profile}', f'/api/cron/jobs?profile={profile}',
] + [f'/api/env/reveal?profile={profile}&key={name}' for name in reads.REVEALED]
out['good'] = reads.check(good) == good
out['revealed'] = list(reads.REVEALED)
bad = [
    '/api/env?profile=x;rm', '/api/env?profile=', '/api/env?profile=A', '/api/plugins/gtmworks/owner-sessions', '/api/env/reveal?profile=x',
    '/api/config/defaults?profile=x', '/api/profiles?x=1', '//api/env', 'api/env', '/api/env?profile=x&include_defaults=false',
    '/api/env/reveal?profile=x&key=API_SERVER_KEY', '/api/env/reveal?profile=x&key=OPENROUTER_API_KEY', '/api/env/reveal?profile=x&key=',
    '/api/env/reveal?key=OPENCODE_GO_API_KEY', '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY&x=1', '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY_2',
    '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY;rm', '/api/env/reveal', '/api/env/reveal?profile=x', '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY\n',
    '/api/mcp/servers?profile=x', '/api/skills/content?profile=x', '/api/skills/content?profile=x&name=../etc', '/api/skills/content?profile=x&name=a&x=1', '/api/model/options?profile=' + 'a' * 65, '/api/env?profile=x#y', 7, None,
]
out['bad'] = []
for path in bad:
    try:
        reads.check([path])
        out['bad'].append(['accepted', str(path)])
    except ValueError:
        pass
for shape in ([], 'x', [good[0]] * 0, ['/api/profiles'] * (reads.MAX + 1)):
    try:
        reads.check(shape)
        out['bad'].append(['accepted', 'shape'])
    except ValueError:
        pass
out['seconds'] = reads.SECONDS
out['dedupe'] = reads.check(['/api/profiles', '/api/config/defaults', '/api/profiles'])

open_now = {'n': 0, 'most': 0}
async def call(path):
    open_now['n'] += 1
    open_now['most'] = max(open_now['most'], open_now['n'])
    await asyncio.sleep(0.01)
    open_now['n'] -= 1
    if 'fails' in path:
        raise RuntimeError('boom')
    if 'slow' in path:
        await asyncio.sleep(5)
    return (404, {'detail': 'x'}) if 'missing' in path else (200, {'path': path})

paths = [f'/api/env?profile=ag-{i:032x}' for i in range(30)]
answers = asyncio.run(reads.read(paths, call))
out['order'] = [one['path'] for one in answers] == paths
out['limit'] = open_now['most']
out['limit_allowed'] = reads.LIMIT
open_now['most'] = 0
async def together():
    return await asyncio.gather(reads.read(paths[:15], call), reads.read(paths[15:], call))
asyncio.run(together())
out['shared'] = open_now['most']
mixed = ['/api/env?profile=fails', '/api/env?profile=slow', '/api/env?profile=missing', '/api/env?profile=fine']
answers = asyncio.run(reads.read(mixed, call, seconds=0.2))
out['mixed'] = [(one['status'], one['body']) for one in answers]

# A reveal is answered from the profile's .env as the Engine's own load_env reads it, never through the reveal route's
# five per 30 seconds (#2478): every one of a Company's profiles is answered, a variable the profile lacks is the route's 404.
envs = {f'ag-{i:032x}': {'OPENCODE_GO_API_KEY': f'sk-go-{i}', 'API_SERVER_KEY': 'never'} for i in range(19)}
read_envs = []
async def env_of(name):
    read_envs.append(name)
    return envs[name]
async def reveal_call(path):
    return await reads.reveal(path, env_of)
revealing = [f'/api/env/reveal?profile={name}&key={key}' for name in envs for key in reads.REVEALED]
answered = asyncio.run(reads.read(revealing, reveal_call))
out['revealed_all'] = [(one['status'], one['body']) for one in answered] == [
    (200, {'key': key, 'value': envs[name][key]}) if key in envs[name] else (404, {'detail': f'{key} not found in .env'})
    for name in envs for key in reads.REVEALED]
out['revealed_reads'] = len(read_envs)
try:
    asyncio.run(reads.reveal(f'/api/env/reveal?profile={profile}&key=API_SERVER_KEY', env_of))
    out['reveal_other'] = 'revealed'
except ValueError:
    out['reveal_other'] = 'refused'
print(json.dumps(out))
`;

test('the plugin answers only the Engine\'s read routes it lists, each once and in order, a few at a time, and one that fails fails alone',()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 const out=JSON.parse(ran.stdout);
 assert.equal(out.good,true,'every read route of the list is accepted');
 assert.deepEqual(out.revealed,servedEnvs(),'a batch reveals the key and the address of each provider that lists its own models, and nothing else (#2499)');
 assert.deepEqual(out.bad,[],'anything else is refused: another query, another route, a route that writes, a variable that is no provider\'s key or address, a path of the plugin\'s own');
 assert.ok(out.seconds*1000<=deadline/2,`a route may take ${out.seconds} s of the call's ${deadline/1000} s: at most half, so a stalled route is a 504 beside the healthy answers (#2521)`);
 assert.deepEqual(out.dedupe,['/api/profiles','/api/config/defaults'],'a path named twice is asked once');
 assert.equal(out.order,true,'the answers are in the order asked');
 assert.ok(out.limit>1&&out.limit<=out.limit_allowed,`at most ${out.limit_allowed} at once (${out.limit})`);
 assert.ok(out.shared>1&&out.shared<=out.limit_allowed,`two batches asked together share the limit of ${out.limit_allowed} (${out.shared} at once)`);
 assert.deepEqual(out.mixed,[[502,null],[504,null],[404,{detail:'x'}],[200,{path:'/api/env?profile=fine'}]],'a route that raises is a 502, one that runs out of time a 504, a refusal its own status, and the others are answered');
 assert.equal(out.revealed_all,true,'every key and address of 19 profiles is answered, the value or the route\'s own 404, none refused as too many (#2478)');
 assert.equal(out.revealed_reads,38,'each from the profile\'s own .env');
 assert.equal(out.reveal_other,'refused','a variable that is no provider\'s key or address is never revealed');
});

const company='10000000-0000-0000-0000-000000002478';
const main=`co-${company.replaceAll('-','')}`, agent=`ag-${hex('c')}`, other=`ag-${hex('d')}`;
const seed=fake=>{ for(const profile of [main,agent,other]) fake.settings.profiles.set(profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{agent:{reasoning_effort:'high'}},credentials:{}}); };
const connectionOf=(fake,profile='default')=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'});
const configOf=profile=>`/api/config?profile=${profile}`;

test('the driver keeps the answers for the read it is in, and a read after a write, or outside a read, is the Engine\'s own',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake); fake.settings.bundledPlugin=true;
  const connection=connectionOf(fake);
  const paths=[configOf(main),configOf(agent),`${configOf(agent)}&include_defaults=false`,'/api/profiles'];
  assert.equal(await prefetchReads(connection,paths),false,'outside a read, nothing is asked or kept');
  assert.deepEqual(fake.settings.batches,[]);
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal(fake.settings.batches.length,1,'one call for every path');
   const calls=fake.settings.managed.length;
   const asked=await manage(connectionOf(fake,agent),configOf(agent));
   assert.equal(asked.response.ok,true);
   assert.equal(asked.result.agent.reasoning_effort,'high','the profile\'s own settings');
   asked.result.agent.reasoning_effort='low';
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).result.agent.reasoning_effort,'high','each read gets its own copy');
   assert.equal(fake.settings.managed.length,calls,'answered from the one call, none made');
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal(fake.settings.batches.length,1,'what is kept is not asked again');
   // A write drops what was kept: the read after it reaches the Engine, which has the change.
   await manage(connectionOf(fake,agent),configOf(agent),{method:'PUT',body:{config:{agent:{reasoning_effort:'low'}}}});
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).result.agent.reasoning_effort,'low','a read after a write is a fresh one');
  });
  // A scope is one read's: the next one starts with nothing kept.
  const calls=fake.settings.managed.length;
  assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true);
  assert.equal(fake.settings.managed.length,calls+1);
 } finally { await fake.close(); }
});

test('a key revealed in the call is kept for the read, a variable the profile lacks is the Engine\'s own 404, and an Engine that fails one reveal leaves it to the read',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake); fake.settings.bundledPlugin=true;
  Object.assign(fake.settings.profiles.get(agent).env??={},{OPENCODE_GO_API_KEY:'sk-go-test-0123456789'});
  const connection=connectionOf(fake);
  const [key,base]=servedEnvs();
  const paths=[readPath.reveal(agent,key),readPath.reveal(agent,base),readPath.reveal(other,key)];
  const reveal=(profile,name)=>manage(connectionOf(fake,profile),'/api/env/reveal',{method:'POST',body:{key:name,profile}});
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal(fake.settings.batches.length,1,'the keys and addresses of every profile in one call');
   const calls=fake.settings.managed.length;
   const held=await reveal(agent,key);
   assert.deepEqual([held.response.status,held.result],[200,{key,value:'sk-go-test-0123456789'}],'the Engine\'s own answer');
   assert.deepEqual([(await reveal(agent,base)).response.status,(await reveal(other,key)).response.status],[404,404],'a variable the profile does not hold is a 404, as asked alone');
   assert.equal(fake.settings.managed.length,calls,'answered from the one call, none made');
   assert.equal((await reveal(agent,'ANTHROPIC_API_KEY')).response.status,404);
   assert.equal(fake.settings.managed.length,calls+1,'a variable the call did not carry is asked of the Engine');
  });
  const calls=fake.settings.managed.length;
  assert.equal((await reveal(agent,key)).response.status,200);
  assert.equal(fake.settings.managed.length,calls+1,'outside a read it is the Engine\'s own call');
  // A reveal the Engine fails is no answer to keep: the read asks it as an ordinary call.
  fake.settings.revealFail.add(key);
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   const before=fake.settings.managed.length;
   assert.equal((await reveal(agent,key)).response.status,500);
   assert.equal(fake.settings.managed.length,before+1,'asked again, alone');
  });
 } finally { await fake.close(); }
});

// #2478, the production reading: the Engine's reveal route admits five reveals per 30 seconds for the whole process, so a
// batch that asked it for every profile's key and address had 33 of 38 refused, and every Settings part that reads a
// served list read it as unread and was asked again after 3, 10 and 30 seconds. The plugin reads them from each profile's
// .env, so a Company's every key is answered in the one call, with the route still refusing a sixth reveal on its own.
test('every profile\'s key and address is revealed in the one call on an Engine whose reveal route admits five per 30 seconds',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake); fake.settings.bundledPlugin=true; fake.settings.revealLimit=true;
  const profiles=Array.from({length:19},(_,at)=>`ag-${String(at).padStart(32,'e')}`);
  for(const [at,name] of profiles.entries()) fake.settings.profiles.set(name,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{OPENCODE_GO_API_KEY:`sk-go-test-${at}-0123456789`}});
  const [key,base]=servedEnvs();
  const reveal=(profile,name)=>manage(connectionOf(fake,profile),'/api/env/reveal',{method:'POST',body:{key:name,profile}});
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connectionOf(fake),profiles.flatMap(name=>[readPath.reveal(name,key),readPath.reveal(name,base)])),true);
   const calls=fake.settings.managed.length;
   for(const [at,name] of profiles.entries()) {
    assert.deepEqual((await reveal(name,key)).result,{key,value:`sk-go-test-${at}-0123456789`},`${name}'s key`);
    assert.equal((await reveal(name,base)).response.status,404,`${name} names no address of its own`);
   }
   assert.equal(fake.settings.managed.length,calls,'answered from the one call, none made');
  });
  const statuses=[];
  for(const name of profiles.slice(0,6)) statuses.push((await reveal(name,key)).response.status);
  assert.deepEqual(statuses,[200,200,200,200,200,429],'asked of the route itself, the sixth within 30 seconds is refused, as the Engine refuses it');
 } finally { await fake.close(); }
});

test('a profile whose route fails has its own status, and an Engine without the route, a wrong key or a failure leaves the read as it was',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const connection=connectionOf(fake);
  const paths=[configOf(main),configOf(agent)];
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),false,'an Engine whose plugin does not serve the route');
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true,'the read goes on, call by call');
   assert.equal(fake.settings.managed.length,calls+1);
  });
  fake.settings.bundledPlugin=true;
  await inReadScope(async()=>{
   assert.equal(await prefetchReads({...connection,key:'wrong-key'},paths),false,'a refused key');
   assert.equal(await prefetchReads({...connection,managementAddress:undefined,address:'http://127.0.0.1:9'},paths),false,'an Engine nothing answers for');
  });
  fake.settings.managedFail=(method,path)=>path.includes(`profile=${agent}`)?500:null;
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal((await manage(connectionOf(fake,main),configOf(main))).response.ok,true);
   const failed=await manage(connectionOf(fake,agent),configOf(agent));
   assert.deepEqual([failed.response.ok,failed.response.status],[false,500],'the profile that failed says so, the others are answered');
  });
  fake.settings.managedFail=null;
  const target=await companyEngine(company);
  assert.equal(typeof target.prefetch,'function','the Company\'s Engine offers it');
  const refused=await fetch(`${fake.managementAddress}/api/plugins/gtmworks/reads?profile=default`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-only-key'},body:JSON.stringify({paths:['/api/plugins/gtmworks/owner-sessions']})});
  assert.equal(refused.status,422,'a path the route does not answer');
 } finally { await fake.close(); }
});

test('an answer asked before a write is not used by a read after it, in this read or another, and showing a key is no write',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake); fake.settings.bundledPlugin=true;
  const connection=connectionOf(fake);
  const write=()=>manage(connectionOf(fake,agent),'/api/gateway/restart',{method:'POST'});
  // Another request's write, after this read kept its answers: the next read of a kept route is the Engine's own.
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,[configOf(agent)]),true);
   await inReadScope(write);
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true);
   assert.equal(fake.settings.managed.length,calls+1,'asked again after another request\'s write');
  });
  // Showing a key's value is a POST that changes nothing: what was kept stays.
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,[configOf(agent)]),true);
   await manage(connectionOf(fake,agent),'/api/env/reveal',{method:'POST',body:{key:'ANTHROPIC_API_KEY',profile:agent}});
   const calls=fake.settings.managed.length;
   await manage(connectionOf(fake,agent),configOf(agent));
   assert.equal(fake.settings.managed.length,calls,'still answered from what was kept');
  });
  // A write that overlaps the call itself: its answers may be from before the write, so none is kept.
  let release=()=>{}; const held=new Promise(resolve=>{ release=resolve; });
  fake.settings.managedDelay=(method,path)=>method==='POST'&&path.startsWith('/api/plugins/gtmworks/reads')?held:null;
  await inReadScope(async()=>{
   const asking=prefetchReads(connection,[configOf(agent)]);
   await new Promise(resolve=>setTimeout(resolve,50));
   await inReadScope(write);
   release();
   assert.equal(await asking,false,'nothing kept from a call a write overlapped');
   fake.settings.managedDelay=null;
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true);
   assert.equal(fake.settings.managed.length,calls+1,'the part reads it as an ordinary call, after the write');
  });
 } finally { await fake.close(); }
});
