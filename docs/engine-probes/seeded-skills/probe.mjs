// An Agent whose profile the Engine made without its built-in Skills, given them back through the Engine's own install route
// (#5072; docs/engine-probes/kanban-board.md, "A review whose Agent fails"). Run it on a throwaway Engine with gtmworks's
// managed settings and plugin; a step that gets another answer exits non-zero:
//
//   STACK_MOUNTS="$PWD/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
//   $PWD/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
//    sh docs/engine-probes/engine-stack/stack.sh run seeded-skills node docs/engine-probes/seeded-skills/probe.mjs
import {engine,main,manage,must,docker,fail,timed} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {restoreBuiltInSkills} from '../../../lib/engine/skill-hub.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';

const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const listed=async name=>(await must(`list ${name}`,manage(`/api/skills?profile=${name}`))).filter(skill=>skill.provenance==='bundled').map(skill=>skill.name).sort();
const same=(what,got,wanted)=>{ if(JSON.stringify(got)!==JSON.stringify(wanted)) fail(what,JSON.stringify(got)); console.log('ok',what); };

await main(async()=>{
 const name=`ag-${'a'.repeat(32)}`;
 const make=()=>provideProfile(connection,{name,soul:'An Agent.',config:profileConfig(name)});
 same('an Agent is made',await make(),{state:'configured'});
 const shipped=await listed('default');
 same('with every Skill the Engine ships',await listed(name),shipped);

 // As a seeding that failed leaves it: no Skill, no manifest, no marker.
 docker('exec',engine.container,'sh','-c',`find /opt/data/profiles/${name}/skills -mindepth 1 -delete`);
 same('emptied',await listed(name),[]);
 const finished=await timed(make);
 same('the next call finishes it',finished.value,{state:'configured'});
 same(`with every one of the ${shipped.length} back, in ${Math.round(finished.seconds)} s`,await listed(name),shipped);

 docker('exec',engine.container,'sh','-c',`rm -r /opt/data/profiles/${name}/skills/devops/sdlc-review /opt/data/profiles/${name}/skills/devops/$(ls /opt/data/profiles/${name}/skills/devops | grep -v -e sdlc-review -e '\\.md$' | head -1) 2>/dev/null || true`);
 const cut=await listed(name);
 const one=await timed(()=>restoreBuiltInSkills({...connection,profile:name}));
 same(`the one reviews need alone is given back, in ${Math.round(one.seconds)} s`,[one.value,await listed(name)],[{state:'restored'},[...cut,'sdlc-review'].sort()]);
});
