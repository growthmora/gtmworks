// The settings write probe of #1212 (spec #1126, vault decision 0099), on the pinned Engine: what a write of one key of
// a profile's settings does for a setting of each type (text, number, yes/no, choice), for a value of the wrong type or
// outside its choices, and for a key the managed configuration holds; and whether the next Run uses the new value with
// no restart (the time zone with gtmworks's plugin clearing the Engine's cached zone for each new prompt, #1245). A key
// is written as gtmworks writes one (lib/engine-settings.mjs writeSetting): PUT /api/config with the one key alone, then
// the saved values read back (include_defaults=false). Nothing is written but one profile's settings.
import {main,makeProfile,manage,must,startRun,waitRun,restartEngine,engine} from '../engine-stack/engine.mjs';

const profile='ag-0000000000000000000000000012120';
const fresh='ag-0000000000000000000000000012121';
const say=(...parts)=>console.log('settings-write:',...parts);
const q=`?profile=${encodeURIComponent(profile)}`;
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
const bodyOf=(key,value)=>{ const out={}; let into=out; const parts=key.split('.'); parts.forEach((part,index)=>{ if(index===parts.length-1) into[part]=value; else into=into[part]={}; }); return out; };
const saved=async()=>must('read the saved values',manage(`/api/config${q}&include_defaults=false`));
const merged=async()=>must('read the values',manage(`/api/config${q}`));
// One key written alone, as gtmworks writes one: the Engine's answer, then what the saved values and the merged values hold.
async function write(key,value) {
 const answer=await manage(`/api/config${q}`,{method:'PUT',body:{config:bodyOf(key,value)}});
 const [kept,read]=await Promise.all([saved(),merged()]);
 return {status:answer.status,answer:answer.text.slice(0,160),saved:at(kept,key),read:at(read,key)};
}
const line=(label,key,value,result)=>say(label,key,'<-',JSON.stringify(value),'| answered',result.status,result.answer,
 '| saved',JSON.stringify(result.saved),'| read',JSON.stringify(result.read));
// What the fake model was sent: how many of the requests it kept hold this text.
const sent=async text=>(await (await fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(text)}`)).json()).count;
const run=async input=>waitRun(profile,(await startRun(profile,input)).run_id);

await main(async()=>{
 await makeProfile(profile);
 const {fields}=await must('read the settings description',manage(`/api/config/schema${q}`));
 const type=key=>`${fields[key]?.type}${Array.isArray(fields[key]?.options)?`(${fields[key].options.length} choices)`:''}`;

 // W1. One key of each type.
 const each=[['display.personality','pirate'],['memory.memory_char_limit',3100],['memory.memory_enabled',false],['timezone','Pacific/Kiritimati']];
 for(const [key,value] of each) line(`W1 ${type(key)}`,key,value,await write(key,value));
 const all=await saved();
 say('W1 the other saved keys after four writes of one key each:',JSON.stringify(Object.keys(all).sort()));

 // W2. A value of the wrong type, and one outside a setting's choices.
 line(`W2 ${type('memory.memory_char_limit')} given text`,'memory.memory_char_limit','many',await write('memory.memory_char_limit','many'));
 line(`W2 ${type('memory.memory_enabled')} given text`,'memory.memory_enabled','no',await write('memory.memory_enabled','no'));
 line(`W2 ${type('timezone')} outside its choices`,'timezone','Mars/Olympus_Mons',await write('timezone','Mars/Olympus_Mons'));
 line(`W2 ${type('agent.service_tier')} outside its choices`,'agent.service_tier','warp',await write('agent.service_tier','warp'));
 // Put the four back to the W1 values for W4.
 for(const [key,value] of each) await write(key,value);

 // W3. A key the managed configuration holds for every Agent (scripts/engine-managed.yml bot_desktop.auto_start: true).
 const managed=await merged();
 say('W3 bot_desktop.auto_start reads before the write:',JSON.stringify(at(managed,'bot_desktop.auto_start')));
 line(`W3 held ${type('bot_desktop.auto_start')}`,'bot_desktop.auto_start',false,await write('bot_desktop.auto_start',false));

 // W4. Does the next Run use the new value, with no restart? Each of these is in the prompt the Run sends its model:
 // memory on says "You have persistent memory" and memory off "the built-in notes store is disabled"
 // (agent/prompt_builder.py build_memory_guidance), a time zone its name (agent/system_prompt.py _timestamp_line), a
 // personality its words (hermes_cli/personality.py: pirate is "Captain Hermes").
 const on='You have persistent memory'; const off='built-in notes store is disabled';
 const counts=async()=>({on:await sent(on),off:await sent(off),zone:await sent('Pacific/Kiritimati'),pirate:await sent('Captain Hermes')});
 const step=async(label,input)=>{ const before=await counts(); const done=await run(input); const after=await counts();
  say(label,done.status,'| the Run sent: memory on',after.on-before.on,'memory off',after.off-before.off,'the time zone',after.zone-before.zone,'the personality',after.pirate-before.pirate); };
 await write('memory.memory_enabled',true); await write('display.personality',''); await write('timezone','');
 await step('W4 a Run with memory on, no personality, no time zone:','REPLY one');
 await write('memory.memory_enabled',false); await write('display.personality','pirate'); await write('timezone','Pacific/Kiritimati');
 await step('W4 the next Run after memory off, pirate and Pacific/Kiritimati are written, no restart:','REPLY two');
 await write('memory.memory_enabled',true);
 await step('W4 the next Run after memory on again, no restart:','REPLY three');
 // #1245: one zone to another after a Run has read the first, which the Engine's per-process cache held before the
 // plugin cleared it for each new prompt.
 await write('timezone','Africa/Cairo');
 const cairo=await sent('Africa/Cairo'); const kiritimati=await sent('Pacific/Kiritimati');
 const zoned=await run('REPLY three b');
 say('W4 the next Run after Africa/Cairo is written over Pacific/Kiritimati, no restart:',zoned.status,'| the Run sent Africa/Cairo',
  await sent('Africa/Cairo')-cairo,'Pacific/Kiritimati',await sent('Pacific/Kiritimati')-kiritimati);
 await write('timezone','Pacific/Kiritimati');
 // W5. The time zone after a restart of the Engine, and on a profile whose first Run comes after the write.
 await restartEngine();
 await step('W5 the first Run after a restart:','REPLY four');
 await makeProfile(fresh);
 const {status}=await manage(`/api/config?profile=${encodeURIComponent(fresh)}`,{method:'PUT',body:{config:{timezone:'Pacific/Kiritimati'}}});
 const before=await sent('Pacific/Kiritimati');
 await waitRun(fresh,(await startRun(fresh,'REPLY five')).run_id);
 say('W5 a fresh profile given the time zone before its first Run (written',status,'): the Run sent the time zone',await sent('Pacific/Kiritimati')-before);
 say('engine',engine.image);
});
