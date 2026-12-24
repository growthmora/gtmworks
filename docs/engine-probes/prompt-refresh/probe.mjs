// Probe of #1923 and #1960: does a Company knowledge save, and a Business line added, edited or removed, reach the
// Conversations already open, on two Agents of the Company? It asks a throwaway Engine of `engine-stack/` (#823), started
// by run.sh with this release's managed configuration (skills.auto_load) and gtmworks's plugin. The space, the profiles,
// the Skill's text and the refresh are made by gtmworks's own code (lib/engine/agents.mjs, lib/engine/skills.mjs,
// lib/shared-skills.mjs, lib/company-knowledge-skill.mjs, lib/business-lines-skill.mjs, lib/engine/plugin.mjs), the Engine
// calls saveKnowledge and the Business line changes make after their checks: the Skill written, then the refresh. What
// each session holds is read where the Engine keeps it: the session's stored system prompt in its profile's state.db
// (read-only), and what the fake model was sent. It exits non-zero when an answer differs from the record
// (docs/engine-probes/prompt-refresh.md).
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,startRun,waitRun,docker} from '../engine-stack/engine.mjs';
import {provideProfile} from '../../../lib/engine/agents.mjs';
import {provideCompanySpace,writeSharedSkill} from '../../../lib/engine/skills.mjs';
import {refreshPrompts,removeLineSkill} from '../../../lib/engine/plugin.mjs';
import {profileConfig} from '../../../lib/agent-toolsets.mjs';
import {lockedSkills,sharedSkillNames} from '../../../lib/shared-skills.mjs';
import {knowledgeSkill} from '../../../lib/company-knowledge-skill.mjs';
import {businessLinesName,businessLinesSkill,lineSkill} from '../../../lib/business-lines-skill.mjs';
const [knowledge]=sharedSkillNames;

const hex=c=>c.repeat(32);
const MAIN=`co-${hex('1')}`, SPACE=`cs-${hex('1')}`, AGENT=`ag-${hex('a')}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const hermes=conn('default');
const say=line=>console.log(line);
const record=(question,ok,why)=>{ say(`${ok?'YES':'NO '} ${question}: ${why}`); if(!ok) process.exitCode=1; };
const short=p=>p.length>12?`${p.slice(0,6)}…`:p;
const mentions=async needle=>(await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(needle)}`).then(response=>response.json())).count;
async function turn(profile,session) {
 const run=await startRun(profile,`Turn ${randomUUID().slice(0,8)}.\nREPLY ok`,{session_id:session});
 const done=await waitRun(profile,run.run_id);
 if(done.status!=='completed') fail(`a turn of ${session}`,JSON.stringify(done).slice(0,400));
}
// The session's stored system prompt, as the Engine replays it (sessions.system_prompt_hash -> system_prompts.prompt,
// or the legacy column), and the profile's refresh epochs, read-only from the profile's own state.db.
const read=String.raw`
import json, sqlite3, sys
db = sqlite3.connect('file:/opt/data/profiles/' + sys.argv[1] + '/state.db?mode=ro', uri=True)
row = db.execute("SELECT s.system_prompt, p.prompt FROM sessions s LEFT JOIN system_prompts p ON p.hash = s.system_prompt_hash WHERE s.id = ?", (sys.argv[2],)).fetchone()
meta = db.execute("SELECT key, value FROM state_meta WHERE key LIKE 'prompt_refresh.epoch%' ORDER BY key").fetchall()
print(json.dumps({'prompt': (row[1] or row[0]) if row else None, 'epochs': meta}))
`;
const stored=(profile,session)=>JSON.parse(docker('exec',engine.container,'python3','-c',read,profile,session));
const holds=(prompt,text)=>typeof prompt==='string'&&prompt.includes(text);
// Which version of the audience a session's stored prompt holds.
const version=prompt=>['V3','V2','V1'].find(one=>holds(prompt,`AUDIENCE-${one}`))??'none';
const save=one=>writeSharedSkill(hermes,{space:SPACE,name:knowledge,content:knowledgeSkill({audience:`AUDIENCE-${one}: accounting graduates.`})});

await main(async()=>{
 say(`engine ${engine.image}`);
 const space=await provideCompanySpace(hermes,{name:SPACE,skills:lockedSkills});
 if(space.state!=='provided') fail('make the shared space',space.state);
 for(const name of [MAIN,AGENT]) {
  const made=await provideProfile(hermes,{name,soul:'',config:profileConfig(name),shared:{folder:space.folder,skills:sharedSkillNames}});
  if(made.state!=='configured') fail(`make ${name}`,made.state);
 }
 const v1=await save('V1');
 say(`the space and two Agents (${short(MAIN)}, the main Agent; ${short(AGENT)}) made by gtmworks's code; the audience saved as V1 (${v1.state})`);

 // --- 1. Conversations open before the save --------------------------------------------------------------------------
 const S1=`probe-main-${randomUUID().slice(0,8)}`, S2=`probe-agent-${randomUUID().slice(0,8)}`;
 await turn(MAIN,S1); await turn(AGENT,S2);
 const open={main:version(stored(MAIN,S1).prompt),agent:version(stored(AGENT,S2).prompt)};
 say(`question 1: a Conversation opened on each Agent stores the audience ${open.main} (${short(MAIN)}) and ${open.agent} (${short(AGENT)})`);
 record('question 1',open.main==='V1'&&open.agent==='V1','each session stores its prompt, the auto-loaded Company knowledge in it, at its first turn');

 // --- 2. A save without the refresh: the bug of #1923 ---------------------------------------------------------------
 const v2=await save('V2');
 const b2=await mentions('AUDIENCE-V2');
 await turn(MAIN,S1); await turn(AGENT,S2);
 const kept={main:version(stored(MAIN,S1).prompt),agent:version(stored(AGENT,S2).prompt)};
 const sentV2=await mentions('AUDIENCE-V2')-b2;
 const S3=`probe-new-${randomUUID().slice(0,8)}`; await turn(MAIN,S3);
 const fresh=version(stored(MAIN,S3).prompt);
 say(`question 2: the audience saved as V2 (${v2.state}) with no refresh asked; the next turn of each open Conversation stores ${kept.main} and ${kept.agent}, and the model was sent V2 in ${sentV2} of their requests; a new Conversation stores ${fresh}`);
 record('question 2',kept.main==='V1'&&kept.agent==='V1'&&sentV2===0&&fresh==='V2','without a refresh an open Conversation replays the text replaced before it (the finding of #1923); only a new one reads the save');

 // --- 3. A save with the refresh, as saveKnowledge makes it ---------------------------------------------------------
 const v3=await save('V3');
 // The plugin records a refresh of its own as it first loads its texts in a profile (prompts.py renew), so each count is read before.
 const before={main:stored(MAIN,S1).epochs,agent:stored(AGENT,S2).epochs};
 const refreshed=await refreshPrompts(conn(MAIN));
 const epochs={main:stored(MAIN,S1).epochs,agent:stored(AGENT,S2).epochs};
 say(`question 3: the audience saved as V3 (${v3.state}), then the plugin's route asked through ${short(MAIN)}: ${JSON.stringify({...refreshed,profiles:refreshed.profiles?.map(short)})}; each profile's state.db holds ${JSON.stringify(epochs.main)} and ${JSON.stringify(epochs.agent)}, before it ${JSON.stringify(before.main)} and ${JSON.stringify(before.agent)}`);
 // What each Agent's own turn sent the model, counted around that turn alone.
 const sent=async(profile,session)=>{ const before=await mentions('AUDIENCE-V3'); await turn(profile,session); return await mentions('AUDIENCE-V3')-before; };
 const sentMain=await sent(MAIN,S1), sentAgent=await sent(AGENT,S2);
 const after={main:version(stored(MAIN,S1).prompt),agent:version(stored(AGENT,S2).prompt)};
 const sentV3=`${sentMain} (${short(MAIN)}) and ${sentAgent} (${short(AGENT)})`;
 say(`question 3: the next turn of each Conversation opened before the save stores ${after.main} (${short(MAIN)}) and ${after.agent} (${short(AGENT)}); the model was sent V3 in ${sentV3} of their requests`);
 const profileWide=(one,was)=>JSON.stringify(one)===JSON.stringify([['prompt_refresh.epoch',String(Number(was[0]?.[1]??0)+1)]]);
 record('question 3',refreshed.state==='refreshed'&&[MAIN,AGENT].every(one=>refreshed.profiles.includes(one))&&!refreshed.profiles.includes(SPACE)
  &&profileWide(epochs.main,before.main)&&profileWide(epochs.agent,before.agent)&&after.main==='V3'&&after.agent==='V3'&&sentMain>=1&&sentAgent>=1,
  'one profile-wide epoch in each Agent profile, never the shared space\'s; both Agents\' open Conversations rebuild their prompt with the new text on their next turn');

 // --- 4. Once adopted, the prompt is replayed again ----------------------------------------------------------------
 await turn(MAIN,S1);
 const again=version(stored(MAIN,S1).prompt);
 record('question 4',again==='V3','a later turn with no new save keeps the rebuilt prompt (one rebuild per refresh)');

 // --- 5. The route refuses anything named ---------------------------------------------------------------------------
 const route=`/api/plugins/gtmworks/prompt-refreshes?profile=${MAIN}`;
 const named=await manage(route,{method:'POST',body:{session_id:S1}});
 const listed=await manage(route,{method:'POST',body:['x']});
 const got=await manage(route);
 const nokey=await manage(route,{method:'POST',body:{},key:'wrong'});
 say(`question 5: a body naming a session answers ${named.status}, a list ${listed.status}, a GET ${got.status}, a wrong key ${nokey.status}; ${MAIN}'s epochs after them ${JSON.stringify(stored(MAIN,S1).epochs)}`);
 record('question 5',named.status===422&&listed.status===422&&got.status===404&&nokey.status===401&&profileWide(stored(MAIN,S1).epochs,before.main),
  'only the profile-wide refresh of every Agent profile is recorded; a session named, any other body, method or key is refused and records nothing');

 // --- 6. Business lines (#1960): an add, an edit and a remove reach the same Conversations ---------------------------
 const line=one=>({slug:'rs-learning',name:'RS Learning',description:`LINE-${one}: courses on demand.`});
 // The Engine calls makeBusinessLine, editBusinessLine and removeBusinessLine make after their checks: the line's own
 // Skill and business-lines written, or the own Skill deleted, then the refresh.
 const writeLine=async one=>({
  own:(await writeSharedSkill(hermes,{space:SPACE,name:`line-${line(one).slug}`,content:lineSkill(line(one))})).state,
  lines:(await writeSharedSkill(hermes,{space:SPACE,name:businessLinesName,content:businessLinesSkill(one?[line(one)]:[])})).state});
 const lineHeld=prompt=>['TWO','ONE'].find(one=>holds(prompt,`LINE-${one}`))??'none';
 const noLineHeld=prompt=>typeof prompt==='string'&&prompt.includes('The company has no business lines yet')&&lineHeld(prompt)==='none';
 const added=await writeLine('ONE'); const askedAdd=await refreshPrompts(conn(MAIN));
 await turn(MAIN,S1); await turn(AGENT,S2);
 const heldAdd={main:lineHeld(stored(MAIN,S1).prompt),agent:lineHeld(stored(AGENT,S2).prompt)};
 const edited=await writeLine('TWO'); const askedEdit=await refreshPrompts(conn(MAIN));
 await turn(MAIN,S1); await turn(AGENT,S2);
 const heldEdit={main:lineHeld(stored(MAIN,S1).prompt),agent:lineHeld(stored(AGENT,S2).prompt)};
 const removed=await removeLineSkill(conn(MAIN),{space:SPACE,slug:'rs-learning'});
 const gone=await writeSharedSkill(hermes,{space:SPACE,name:businessLinesName,content:businessLinesSkill([])});
 const askedRemove=await refreshPrompts(conn(MAIN));
 await turn(MAIN,S1); await turn(AGENT,S2);
 const heldRemove={main:noLineHeld(stored(MAIN,S1).prompt),agent:noLineHeld(stored(AGENT,S2).prompt)};
 say(`question 6: line ONE written (${added.own} and ${added.lines}) and refreshed (${askedAdd.state}); edited to TWO (${edited.own} and ${edited.lines}) and refreshed (${askedEdit.state}); removed (${removed.state} and ${gone.state}) and refreshed (${askedRemove.state}); the next turn of the open Conversations stores ${heldAdd.main} and ${heldAdd.agent}, then ${heldEdit.main} and ${heldEdit.agent}, then no line ${heldRemove.main} and ${heldRemove.agent}`);
 record('question 6',added.lines==='written'&&edited.lines==='written'&&gone.state==='written'&&removed.state==='removed'
  &&[askedAdd,askedEdit,askedRemove].every(one=>one.state==='refreshed')
  &&heldAdd.main==='ONE'&&heldAdd.agent==='ONE'&&heldEdit.main==='TWO'&&heldEdit.agent==='TWO'&&heldRemove.main&&heldRemove.agent,
  'a Business line added, edited or removed reaches the Conversations opened before it on their next turn once the plugin\'s route is asked, as the Company knowledge save does');
});
