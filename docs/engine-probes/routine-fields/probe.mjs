// The probe of #1258 (spec #1126, vault decisions 0099 and 0101), on the pinned Engine: which fields of a cron job the
// Engine takes for a Routine's text and name, its model and its Skills (PUT /api/cron/jobs/<id> {updates}); what a run
// of that job then uses, shown by the run itself (the fake model's record of the request it was sent), not read from the
// job; and what the Engine answers for a model or a Skill the profile does not have. Nothing of production is touched:
// the only model is the probes' fake one, on a network with no route out.
import {main,makeProfile,manage,must,fail} from '../engine-stack/engine.mjs';

const PROFILE='ag-00000000000000000000000000012580';
const SKILL='probe-routine-skill';
const SKILL_MARK='SKILLBODY-1258';
const say=(...parts)=>console.log('routine-fields:',...parts);
const q=`?profile=${encodeURIComponent(PROFILE)}`;
const requests=async()=>(await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json();
const containing=async needle=>(await (await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(needle)}`)).json()).count;
const put=(id,updates)=>manage(`/api/cron/jobs/${id}${q}`,{method:'PUT',body:{updates}});
const read=id=>must('read the job',manage(`/api/cron/jobs/${id}${q}`));
let runs=0;
// Run the job now and give back the model request its run sent (the newest that names this run's mark, made after the
// trigger, so an earlier run's request is never taken for this one's), and the job.
async function runNow(id,mark) {
 runs++;
 const started=Date.now()-1000;
 await must(`run ${id} now`,manage(`/api/cron/jobs/${id}/trigger${q}`,{method:'POST',timeout:60000}));
 const job=await read(id);
 const sent=(await requests()).filter(entry=>entry.at>=started&&entry.tools?.length&&entry.users.some(text=>text.includes(mark))).at(-1)??null;
 return {job,sent};
}

await main(async()=>{
 await makeProfile(PROFILE);
 const skill=`---\nname: ${SKILL}\ndescription: A Skill the probe of #1258 attaches to a Routine.\n---\n\n# Probe\n\nWhen this Skill is loaded, say ${SKILL_MARK}.\n`;
 await must('write a Skill into the profile',manage(`/api/skills${q}`,{method:'POST',body:{name:SKILL,content:skill}}));
 const job=await must('make a Routine',manage(`/api/cron/jobs${q}`,{method:'POST',body:{name:'First name',prompt:'First text MARK-A.\nREPLY first',schedule:'every 12h',deliver:'local'}}));
 say('a new job holds',JSON.stringify({name:job.name,prompt:job.prompt,model:job.model,provider:job.provider,skills:job.skills,skill:job.skill}));

 // 1. The text and the name.
 const renamed=await put(job.id,{name:'Second name',prompt:'Second text MARK-B.\nREPLY second'});
 if(renamed.status!==200||renamed.json?.name!=='Second name'||!String(renamed.json?.prompt).includes('MARK-B')) fail('the text and the name are updated',`${renamed.status} ${renamed.text.slice(0,300)}`);
 const text=await runNow(job.id,'MARK-B');
 if(!text.sent) fail('the run after the edit sends the new text','no request names MARK-B');
 say(`1. PUT {updates:{name,prompt}}: ${renamed.status}, read back ${JSON.stringify({name:renamed.json.name,prompt:renamed.json.prompt})}; the next run (last_status ${text.job.last_status}) sent the new text, and no request holds the old one: ${await containing('MARK-A')===0}`);
 const blank=await put(job.id,{prompt:''});
 say(`1. PUT {updates:{prompt:""}} on a job with no Skill: ${blank.status} ${blank.text.slice(0,160)}`);

 // 2. The model.
 const own=await runNow(job.id,'MARK-B');
 say(`2. with no model on the job, its run asked for "${own.sent?.model}" (the profile's own model)`);
 const pinned=await put(job.id,{model:'probe-other-model'});
 if(pinned.status!==200||pinned.json?.model!=='probe-other-model') fail('the model is updated',`${pinned.status} ${pinned.text.slice(0,300)}`);
 const other=await runNow(job.id,'MARK-B');
 say(`2. PUT {updates:{model:"probe-other-model"}}: ${pinned.status}, read back model ${JSON.stringify(pinned.json.model)} provider ${JSON.stringify(pinned.json.provider)}; its run asked for "${other.sent?.model}" (last_status ${other.job.last_status})`);
 if(other.sent?.model!=='probe-other-model') fail('a run of a job with a model uses it',other.sent?.model);
 const back=await put(job.id,{model:null});
 const again=await runNow(job.id,'MARK-B');
 say(`2. PUT {updates:{model:null}}: ${back.status}, read back model ${JSON.stringify(back.json?.model)}; its run asked for "${again.sent?.model}"`);
 if(back.json?.model!==null||again.sent?.model!==own.sent?.model) fail('a job given no model runs on the profile\'s','');
 const empty=await put(job.id,{model:''});
 say(`2. PUT {updates:{model:""}}: ${empty.status}, read back model ${JSON.stringify(empty.json?.model)}`);

 // 3. The Skills.
 const plain=await runNow(job.id,'MARK-B');
 const indexed=plain.sent?(await containing(SKILL))>0:false;
 say(`3. with no Skill on the job, its run loaded the Skill's body: ${(await containing(SKILL_MARK))>0}; the profile's Skills index named it: ${indexed}`);
 const attached=await put(job.id,{skills:[SKILL]});
 if(attached.status!==200||JSON.stringify(attached.json?.skills)!==JSON.stringify([SKILL])) fail('the Skills are updated',`${attached.status} ${attached.text.slice(0,300)}`);
 const before=await containing(SKILL_MARK);
 const loaded=await runNow(job.id,'MARK-B');
 const after=await containing(SKILL_MARK);
 say(`3. PUT {updates:{skills:["${SKILL}"]}}: ${attached.status}, read back skills ${JSON.stringify(attached.json.skills)} skill ${JSON.stringify(attached.json.skill)}; its run (last_status ${loaded.job.last_status}) carried the Skill's body: ${after>before}`);
 if(after<=before) fail('a run of a job with a Skill loads it','no request holds its body');
 const detached=await put(job.id,{skills:[]});
 const before2=await containing(SKILL_MARK);
 await runNow(job.id,'MARK-B');
 const after2=await containing(SKILL_MARK);
 say(`3. PUT {updates:{skills:[]}}: ${detached.status}, read back skills ${JSON.stringify(detached.json?.skills)}; its run carried the Skill's body: ${after2>before2}`);
 if(detached.status!==200||JSON.stringify(detached.json?.skills)!=='[]'||after2>before2) fail('a job given no Skill runs with the Agent\'s own',`${detached.status} ${detached.text.slice(0,300)}`);

 // 4. What the Engine answers for a model or a Skill the profile does not have.
 const nomodel=await put(job.id,{model:'no-such-model-1258'});
 const nm=await runNow(job.id,'MARK-B');
 say(`4. PUT {updates:{model:"no-such-model-1258"}}: ${nomodel.status}, kept ${JSON.stringify(nomodel.json?.model)}; its run sent the name to the provider as it is ("${nm.sent?.model}"), last_status ${nm.job.last_status}: the provider decides`);
 await put(job.id,{model:null});
 const noprovider=await put(job.id,{provider:'no-such-provider-1258'});
 let np=null;
 if(noprovider.status===200) { np=await must('run now',manage(`/api/cron/jobs/${job.id}/trigger${q}`,{method:'POST',timeout:60000})); np=await read(job.id); }
 say(`4. PUT {updates:{provider:"no-such-provider-1258"}}: ${noprovider.status} ${noprovider.status===200?'':noprovider.text.slice(0,160)}; ${np?`its run: last_status ${np.last_status}, last_error ${JSON.stringify(String(np.last_error).slice(0,200))}`:''}`);
 await put(job.id,{provider:null});
 const noskill=await put(job.id,{skills:['no-such-skill-1258']});
 const ns=await runNow(job.id,'MARK-B');
 const notice=(ns.sent?.users??[]).some(text=>text.includes('no-such-skill-1258'));
 say(`4. PUT {updates:{skills:["no-such-skill-1258"]}}: ${noskill.status}, kept ${JSON.stringify(noskill.json?.skills)}; its run: last_status ${ns.job.last_status}, the request names the skipped Skill: ${notice}`);
 const skillsOnly=await put(job.id,{prompt:'',skills:[SKILL]});
 say(`4. a job with no text and one Skill: ${skillsOnly.status}`);
 say(`ran the job ${runs} times`);
});
