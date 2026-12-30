// CI runs this on stdin inside /app in the installed web container, after the conversation check. It proves, on the
// pinned release, that the engine contract creates an Agent as a profile in the bundled Engine through its management
// listener (ADR 0011) with the install key, reads it back, that a Run then starts for it (gtmworks's own start of a
// session's Run, lib/engine/runs.mjs) and is read back through the contract, and that the contract removes the profile
// again (ADR 0016) so it reads back as missing, while the default profile is never removed.
// Removing an Agent in Settings deletes its profile with this same call (#1099, the Engine handle's agents.remove): the
// Engine then lists no such profile, and a second removal of a profile already gone answers missing, which removes the
// Agent's row all the same.
// It prints states and names only, never the key.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
const {hermesEngine:engineFor}=await import(`${process.cwd()}/lib/engine/contract.mjs`);
const {startRun}=await import(`${process.cwd()}/lib/engine/runs.mjs`);
const {listProfiles}=await import(`${process.cwd()}/lib/engine/agents.mjs`);

assert.ok(process.env.ENGINE_KEY,'the install key is in the web container');
const connection={address:process.env.HERMES_ADDRESS||'http://gtmworks-engine-first:8642',profile:'default',key:process.env.ENGINE_KEY};
const engine=engineFor(connection);
const name=`install-check-${randomBytes(4).toString('hex')}`;
const instructions='You write short launch posts for the install check.';

const created=await engine.createAgent({name,instructions});
assert.equal(created.state,'created');
assert.equal((await engine.createAgent({name,instructions:'Other.'})).state,'exists');
const found=await engine.readAgent(name);
assert.equal(found.state,'found');
assert.equal(found.agent.instructions,instructions);
assert.equal(found.agent.ready,true);
assert.equal((await engine.readAgent(`${name}-missing`)).state,'missing');
assert.equal((await engineFor({...connection,key:randomBytes(32).toString('hex')}).readAgent(name)).state,'refused');

// One Agent is one profile: a Run for it uses the Agent's name as the profile, with the same key, and a session key of
// its own as a Conversation's first start names one.
const agent=engineFor({...connection,profile:name});
const run=await startRun({...connection,profile:name,input:'Café opening: write one short headline.',sessionKey:randomUUID(),idempotencyKey:randomUUID()});
assert.equal(typeof run,'string','a Run started for the new Agent');
// The Engine knows the Run under that profile; it is read until it ends or a minute passes. Unreachable is the contract's
// "could not be asked this time, the run may still finish" (lib/engine.mjs), so it is read again like a running Run, and
// a Run still unreachable when the minute ends fails the check.
let read;
for(let left=60;left>0;left--) {
 read=await agent.read(run);
 assert.ok(['running','unreachable','completed','failed','stopped'].includes(read.state),`run read back as ${read.state}`);
 if(read.state!=='running'&&read.state!=='unreachable') break;
 await new Promise(resolve=>setTimeout(resolve,1000));
}
assert.notEqual(read.state,'unreachable','the Engine answers for the Run within a minute');
// The profile's gateway may still hold it just after its Run: the Engine then answers 500, read as unreachable, and the
// removal is asked again for up to half a minute.
let removed;
for(let left=30;left>0;left--) {
 removed=await engine.removeAgent(name);
 if(removed.state!=='unreachable') break;
 await new Promise(resolve=>setTimeout(resolve,1000));
}
assert.equal(removed.state,'removed');
assert.equal((await engine.readAgent(name)).state,'missing');
const listed=await listProfiles(connection);
assert.equal(listed.state,'found');
assert.equal(listed.names.includes(name),false,'the Engine lists the removed profile no more');
assert.equal((await engine.removeAgent(name)).state,'missing');
assert.equal((await engine.removeAgent('default')).state,'refused');
console.log(JSON.stringify({agent:name,created:created.state,read:found.state,ready:found.agent.ready,run,runState:read.state,removed:removed.state}));
