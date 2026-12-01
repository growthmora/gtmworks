// The tools' keys probe of #1132 (spec #1126, vault decision 0099), on the pinned Engine: what the keys list returns for
// a profile and which of its entries are tools' keys; whether a key written into a profile is read by its tool at the
// next Run with no restart, and only in that profile; and whether any route answers, for a profile, whether image
// generation, web search, video generation and X search can run now. Nothing of production is touched: every key is a
// test value, and no tool reaches a provider (the Engine's network has no route out, and no tool is called).
import {main,makeProfile,manage,must,sleep,startRun,waitRun,fail} from '../engine-stack/engine.mjs';

const first='ag-0000000000000000000000000011320';
const second='ag-0000000000000000000000000011321';
const say=(...parts)=>console.log('tool-keys:',...parts);
const q=profile=>`?profile=${encodeURIComponent(profile)}`;
const keys=profile=>must(`read the keys of ${profile}`,manage(`/api/env${q(profile)}`));
const put=(profile,key,value)=>must(`write ${key} into ${profile}`,manage(`/api/env${q(profile)}`,{method:'PUT',body:{key,value}}));
// A key leaves a profile, or was not there (the Engine's 404); any other answer stops the probe, so no case runs with a
// key a removal left behind.
const remove=async(profile,key)=>{ const answer=await manage(`/api/env${q(profile)}`,{method:'DELETE',body:{key}});
 if(answer.status!==404&&(answer.status<200||answer.status>=300)) fail(`remove ${key} from ${profile}`,`${answer.status} ${answer.text.slice(0,300)}`);
 return answer; };
const imageOrVideo=list=>list.includes('image_generate')||list.includes('video_generate');
// A tool's key as gtmworks reads one (lib/engine/tool-keys.mjs): a secret of category `tool` that the Engine's own
// checklist shows (not `advanced`), owned by no Provider and by no messaging platform's card.
const isToolKey=row=>row?.category==='tool'&&row.is_password===true&&row.advanced!==true&&row.channel_managed!==true&&!row.provider;
// The Engine caches a tool's availability verdict for 30 s (tools/registry.py _CHECK_FN_TTL_SECONDS).
const pastCache=()=>sleep(35000);
// What a Run is offered: the Engine defers image_generate, and the bridge's tool_search names a deferred tool only when its
// availability check passes; web_search is eager, so the model request's own tool list is read for it.
const deferred=['image_generate','video_generate','x_search'];
async function offered(profile) {
 const session=`probe-${Date.now().toString(36)}`;
 const run=await startRun(profile,[`Turn ${session}.`,`CALL tool_search ${JSON.stringify({queries:deferred})}`,'REPLY ok'].join('\n'),{session_id:session});
 await waitRun(profile,run.run_id);
 const page=await must('read the turn',manage(`/api/sessions/${encodeURIComponent(session)}/messages${q(profile)}&order=oldest&limit=60`));
 const answer=JSON.parse(page.messages.filter(message=>message.role==='tool').map(message=>String(message.content)).at(-1)||'{}');
 const kept=await (await fetch(`${process.env.MODEL_ADDRESS}/requests`)).json();
 const eager=kept.findLast(entry=>entry.tools?.length&&String(entry.last?.content).includes(session))?.tools||[];
 return [...deferred.filter(name=>answer.tools?.[name]),...(eager.includes('web_search')?['web_search']:[])].sort();
}
const toolsets=['image_gen','web','video_gen','x_search'];
async function matrix(profile) {
 const out={};
 for(const name of toolsets) {
  const read=await must(`read the ${name} backends of ${profile}`,manage(`/api/tools/toolsets/${name}/config${q(profile)}`));
  out[name]={active:read.active_provider,ready:read.providers.filter(row=>row.status==='ready').map(row=>row.name)};
 }
 return out;
}
const same=(one,other)=>JSON.stringify(one)===JSON.stringify(other);

await main(async()=>{
 await makeProfile(first);
 await makeProfile(second);

 // K1. The keys list for a profile, and which of its entries are tools' keys.
 const listed=await keys(first);
 const counts={};
 for(const row of Object.values(listed)) counts[row.category||'(none)']=(counts[row.category||'(none)']||0)+1;
 say('the keys list of a profile has',Object.keys(listed).length,'entries by category:',JSON.stringify(counts));
 const tools=Object.entries(listed).filter(([,row])=>isToolKey(row));
 if(!tools.length) fail('the keys list names tools\' keys','none');
 for(const [name,row] of tools) if(typeof row.description!=='string'||!row.description||!Array.isArray(row.tools)) fail(`${name} has its purpose and its tools`,JSON.stringify(row));
 say(`${tools.length} are tools' keys:`,tools.map(([name])=>name).join(' '));
 for(const [name,row] of tools) say(' ',name,'|',row.description,'|',row.url||'(no link)','|',row.tools.join(', ')||'(no tool named)');
 const fal=listed.FAL_KEY;
 if(!isToolKey(fal)||!same(fal.tools,['image_generate','video_generate'])) fail('FAL_KEY is a tool\'s key for image and video generation',JSON.stringify(fal));
 const xai=listed.XAI_API_KEY;
 if(xai?.category!=='provider'||xai.provider!=='xai') fail('X search\'s key is a Provider\'s',JSON.stringify(xai));
 say('X search\'s key, XAI_API_KEY, is a Provider row (category provider, provider xai): it is the Provider screen\'s');
 const channel=Object.entries(listed).filter(([,row])=>row.channel_managed===true&&row.category==='tool');
 if(channel.length) fail('no tool row belongs to a messaging platform',channel.map(([name])=>name).join(' '));
 await put(first,'FAL_KEY','probe-fal-key-0123456789');
 const preview=(await keys(first)).FAL_KEY;
 if(preview.is_set!==true||typeof preview.redacted_value!=='string'||preview.redacted_value.includes('0123456789')) fail('a set key reads is_set with a redacted preview',JSON.stringify(preview));
 say('a set key reads is_set true and a redacted preview',JSON.stringify(preview.redacted_value),'(the driver drops it)');
 await remove(first,'FAL_KEY');

 // K2. A key written into a profile is read by its tool at the next Run, with no restart, and only in that profile.
 const before=await offered(first);
 if(before.includes('image_generate')||before.includes('video_generate')) fail('no image or video tool before the key',before.join(' '));
 say('with no key, the next Run is offered',before.join(', ')||'nothing of the four');
 await put(first,'FAL_KEY','probe-fal-key-0123456789');
 await pastCache();
 const after=await offered(first);
 if(!after.includes('image_generate')||!after.includes('video_generate')) fail('the next Run reads the key written',after.join(' '));
 const other=await offered(second);
 if(imageOrVideo(other)) fail('another profile does not read the key',other.join(' '));
 say('with FAL_KEY written into',first,'its next Run, with no restart, is offered',after.join(', '),'; the other profile\'s is offered',other.join(', ')||'nothing of the four');
 await remove(first,'FAL_KEY');
 // A failure within 60 s of the last success is served as the last good verdict (tools/registry.py
 // _CHECK_FN_FAILURE_GRACE_SECONDS), so the first Run past the 30 s cache still has the tool, and the next one does not.
 await pastCache();
 const grace=await offered(first);
 if(!grace.includes('image_generate')) fail('the Run inside the 60 s grace still has the image tool','it had none: the record is out of date');
 await pastCache();
 const removed=await offered(first);
 if(imageOrVideo(removed)) fail('a Run a minute after the removal has no image or video tool',removed.join(' '));
 say('with FAL_KEY removed, a Run 35 s later is still offered',grace.join(', '),'(the Engine\'s 60 s grace after a success), and a Run 70 s later',removed.join(', ')||'nothing of the four');

 // K3. Does a route answer whether each tool can run? The Engine's backend matrix (GET /api/tools/toolsets/<name>/config)
 // is read beside what the Run is offered, for each key alone.
 const cases=[['none',[]],['FAL_KEY',['FAL_KEY']],['KREA_API_KEY',['KREA_API_KEY']],['XAI_API_KEY',['XAI_API_KEY']]];
 const disagree=[];
 for(const [label,set] of cases) {
  for(const key of ['FAL_KEY','KREA_API_KEY','XAI_API_KEY']) await remove(first,key);
  for(const key of set) await put(first,key,`probe-${key.toLowerCase()}-0123456789`);
  // Past the cache, one Run takes the new verdict (the one before may be inside the 60 s grace of the last case's), and
  // past the cache again the next Run answers from it.
  await pastCache();
  await offered(first);
  await pastCache();
  const [runs,rows]=[await offered(first),await matrix(first)];
  say(`with ${label}: the Run is offered`,runs.join(', ')||'nothing of the four','; the matrix reads',JSON.stringify(rows));
  const tool={image_gen:'image_generate',web:'web_search',video_gen:'video_generate',x_search:'x_search'};
  for(const name of toolsets) {
   const said=rows[name].active?rows[name].ready.includes(rows[name].active):rows[name].ready.length>0;
   if(said!==runs.includes(tool[name])) disagree.push(`${label}: ${name} reads ${said?'ready':'not ready'} and the Run is ${runs.includes(tool[name])?'':'not '}offered ${tool[name]}`);
  }
 }
 for(const key of ['FAL_KEY','KREA_API_KEY','XAI_API_KEY']) await remove(first,key);
 if(!disagree.length) fail('the matrix disagrees with the Run at least once','it agreed every time: the record is out of date');
 say('the matrix and the Run disagree:',disagree.join('; '));
 say('VERDICT: no route of the pinned Engine answers, for a profile, whether these tools can run; the screen shows whether each key is set');
});
