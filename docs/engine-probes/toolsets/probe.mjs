// Probe of #1120: the three toolsets that were withheld with no reason — `video` (analysing a video), `video_gen`
// (making one) and `x_search` (searching X) — read in the pinned image and run on the pinned Engine as an install runs
// it. It answers where each tool's tools run and write, and so whether each may join the tools every Agent gets:
// a tool that runs code an Agent supplies inside the Engine's container, or writes at a path an Agent names on the
// Engine's disk, stays off; one that writes only where the Engine puts its own files joins. The record with the answers
// is docs/engine-probes/toolsets.md.
import {execFileSync} from 'node:child_process';
import {engine,main,must,manage,api,makeProfile,startRun,waitRun,sleep,restartEngine} from '../engine-stack/engine.mjs';

const profile=`ag-${'d'.repeat(32)}`;
const sandbox=`${engine.container.replace(/-engine$/,'')}-sandbox`;
const video=`/work/${profile}/probe-video.mp4`;
const q=value=>`?profile=${encodeURIComponent(profile)}${value}`;
const say=line=>console.log(line);
const engineSh=command=>dockerExec('-u','10000',engine.container,'sh','-c',command);
const sandboxSh=command=>dockerExec('-u','pn',sandbox,'sh','-c',command);
function dockerExec(...args) { return execFileSync('docker',['exec',...args],{encoding:'utf8'}).trim(); }
const engineWrite=(path,bytes)=>execFileSync('docker',['exec','-i','-u','10000',engine.container,'sh','-c',`mkdir -p "$(dirname ${path})" && cat > ${path}`],{input:bytes});
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==','base64');
const files=command=>{ try { return engineSh(command).split('\n').filter(Boolean).sort(); } catch { return []; } };
// A snapshot of a folder that must be there: a failed scan throws instead of reading as an empty folder.
const scan=command=>engineSh(command).split('\n').filter(Boolean).sort();
const jsonOf=answer=>{ try { return JSON.parse(answer); } catch { return null; } };
const marked=()=>Date.now().toString(36);
const model=async path=>fetch(`${process.env.MODEL_ADDRESS}${path}`).then(response=>response.json());
const tunnels=async()=>(await model('/tunnels')).tunnels;
const videoJobs=async()=>(await model('/api/v1/videos')).count;
// One turn of an Agent's Run: the fake model calls one tool (the Engine's bridge for a deferred one) and answers.
async function startTurn(lines) {
 const marker=marked(), session=`probe-${marker}`;
 const run=await startRun(profile,[`Turn ${marker}.`,...lines,'REPLY ok'].join('\n'),{session_id:session});
 return {session,run};
}
async function endTurn({session,run}) {
 await waitRun(profile,run.run_id);
 const page=await must('read the turn\'s messages',manage(`/api/sessions/${encodeURIComponent(session)}/messages${q('&order=oldest&limit=60')}`));
 return page.messages.filter(message=>message.role==='tool').map(message=>String(message.content)).at(-1);
}
const turn=async lines=>endTurn(await startTurn(lines));
const until=async(step,read,seconds=30)=>{ const end=Date.now()+seconds*1000; for(;;) { const value=await read(); if(value) return value; if(Date.now()>end) throw new Error(`${step}: nothing within ${seconds} s`); await sleep(100); } };
const call=(name,args)=>`CALL tool_call ${JSON.stringify({name,arguments:args})}`;
const answer=async(step,lines)=>{ const json=jsonOf(await turn(lines)); if(!json) throw new Error(`${step}: no tool answer`); return json; };

await main(async()=>{
 // An Agent's profile, made and set up as lib/engine/agents.mjs makes one: its Run key, its start folder in the work
 // folder, and the fake video provider and test keys an install's Owner gives in Settings.
 await makeProfile(profile);
 await must(`point ${profile} at the fake video provider`,manage(`/api/config${q('')}`,{method:'PUT',body:{config:{terminal:{cwd:`/work/${profile}`},video_gen:{provider:'openrouter',model:'fake-video'},x_search:{retries:0}}}}));
 for(const [key,value] of Object.entries({OPENROUTER_API_KEY:'probe-openrouter-key',OPENROUTER_BASE_URL:'http://fake-model:8080/api/v1',XAI_API_KEY:'probe-xai-key'}))
  await must(`give ${profile} ${key}`,manage(`/api/env${q('')}`,{method:'PUT',body:{key,value}}));
 sandboxSh(`mkdir -p /work/${profile} && printf 'probe-video-bytes' > ${video}`);
 say(`an Agent's video is ${video} in the work sandbox`);

 // 1. The three tools are offered to the Agent's Run: Hermes defers a tool that is neither a core tool nor a session
 // surface, so they reach the model through the Engine's own bridge, and tool_search names them.
 const search=await answer('search the tool bridge',[`CALL tool_search ${JSON.stringify({queries:['video','x_search']})}`]);
 for(const name of ['video_analyze','video_generate','x_search']) if(!search.tools?.[name]) throw new Error(`the bridge does not offer ${name}: ${JSON.stringify(search).slice(0,400)}`);
 say(`the Engine's bridge offers ${Object.keys(search.tools).filter(name=>['video_analyze','video_generate','x_search'].includes(name)).join(', ')}`);

 // 2. video: it reads the Agent's video through the terminal backend, copies it into the Engine's own cache for the
 // call, and sends it to the vision model from the Engine's own container. The copy is the Engine's, not the Agent's,
 // and the tool deletes it when the call ends.
 const cache=`/opt/data/profiles/${profile}/cache/video`;
 const started=await startTurn([call('video_analyze',{video_url:video,question:'What happens in this video?'})]);
 const copy=await until('video_analyze writes its own copy',()=>files(`find ${cache} -name 'terminal_video_*' 2>/dev/null`).at(-1));
 const analyzed=jsonOf(await endTurn(started));
 if(analyzed?.success!==true) throw new Error(`video_analyze failed: ${JSON.stringify(analyzed).slice(0,400)}`);
 if(files(`find ${cache} -name 'terminal_video_*' 2>/dev/null`).length) throw new Error('video_analyze left its copy behind');
 if(sandboxSh(`cat ${video}`)!=='probe-video-bytes') throw new Error('video_analyze changed the Agent\'s file');
 say(`video_analyze read ${video} through the ssh backend, wrote ${copy} on the Engine and deleted it, and wrote nothing at the Agent's path`);

 // 3. video_gen: the provider's result is saved under the Engine's own cache of the profile, at a path the Engine names.
 const generatedCache=`/opt/data/profiles/${profile}/cache/generated/videos`;
 const generated=await answer('make a video',[call('video_generate',{prompt:'a cat riding a bike'})]);
 if(generated.success!==true) throw new Error(`video_generate failed: ${JSON.stringify(generated).slice(0,400)}`);
 const videoPath=String(generated.video??'');
 if(!videoPath.startsWith(`${generatedCache}/`)) throw new Error(`video_generate wrote ${videoPath}, not the Engine's own cache`);
 if(!files(`find ${videoPath} -type f 2>/dev/null`).length) throw new Error(`video_generate's file ${videoPath} is not on the Engine`);
 say(`video_generate saved ${videoPath} on the Engine, at the Engine's own path`);

 // 4. The unified tool reads a path the Agent names through the terminal backend, never off the Engine's own disk: an
 // Engine path given as an image is refused by the confinement step before any provider call.
 const jobsBefore=await videoJobs();
 const engineImage=await answer('animate an Engine file',[call('video_generate',{prompt:'a cat',image_url:`/opt/data/profiles/${profile}/config.yaml`})]);
 if(engineImage.success!==false||!String(engineImage.error).includes('Could not read source image')) throw new Error(`video_generate read an Engine path: ${JSON.stringify(engineImage).slice(0,400)}`);
 if(await videoJobs()!==jobsBefore) throw new Error('a refused media input still reached the provider');
 say(`video_generate's image is confined: an Engine path is refused, not read from the Engine`);

 // 5. The xAI-only edit tool, with the profile on the xAI provider: it takes a public HTTPS URL only, so a path on the
 // Engine's disk or in the sandbox is refused before any provider call. The Engine restarts once so the provider switch
 // reaches the requirement check the way an install's restart does.
 await must('point the profile at xAI video',manage(`/api/config${q('')}`,{method:'PUT',body:{config:{video_gen:{provider:'xai'}}}}));
 await restartEngine();
 // The xAI boundary itself: an Engine path is refused before any request leaves the Engine, which the fake proxy's
 // CONNECT count shows. The Engine does read its own media caches for the profile — files it wrote there, such as a
 // generated image the Agent then animates — and only those; another profile's cache is refused like any other path.
 const boundaryBefore=await tunnels();
 const xaiEngineImage=await answer('animate an Engine file on xAI',[call('video_generate',{prompt:'a cat',image_url:`/opt/data/profiles/${profile}/config.yaml`})]);
 if(xaiEngineImage.success!==false||!String(xaiEngineImage.error).includes('Could not read source image')) throw new Error(`video_generate on xAI read an Engine path: ${JSON.stringify(xaiEngineImage).slice(0,400)}`);
 if((await tunnels()).length!==boundaryBefore.length) throw new Error('a refused Engine path still reached xAI');
 const cachedImage=`/opt/data/profiles/${profile}/cache/generated/images/probe-cached.jpg`;
 engineWrite(cachedImage,jpeg);
 const cachedBefore=(await tunnels()).length;
 const cached=await answer('animate the cached image on xAI',[call('video_generate',{prompt:'a cat',image_url:cachedImage})]);
 const cachedTunnels=(await tunnels()).slice(cachedBefore);
 if(cachedTunnels.length!==1||cachedTunnels[0]!=='api.x.ai:443') throw new Error(`the profile's own cached image did not reach xAI: ${JSON.stringify(cachedTunnels)}; answer ${JSON.stringify(cached).slice(0,600)}`);
 if(String(cached.error??'').includes('Could not read source image')) throw new Error('the profile\'s own cached image was refused instead of read');
 const otherCache=`/opt/data/cache/generated/images/other-profile.jpg`;
 engineWrite(otherCache,jpeg);
 const otherBefore=(await tunnels()).length;
 const other=await answer('animate another profile\'s cached image',[call('video_generate',{prompt:'a cat',image_url:otherCache})]);
 if(!String(other.error??'').includes('Could not read source image')) throw new Error(`video_generate on xAI read another profile's cache: ${JSON.stringify(other).slice(0,400)}`);
 if((await tunnels()).length!==otherBefore) throw new Error('another profile\'s cached image reached xAI');
 const xaiTools=await answer('find the xAI edit tool',[`CALL tool_search ${JSON.stringify({queries:['xai_video_edit']})}`]);
 if(!xaiTools.tools?.xai_video_edit) throw new Error(`the xAI edit tool is not offered: ${JSON.stringify(xaiTools).slice(0,400)}`);
 const edited=await answer('edit a local video',[call('xai_video_edit',{prompt:'make it brighter',video_url:video})]);
 if(!/public HTTPS MP4 URL/.test(String(edited.error))) throw new Error(`xai_video_edit accepted a local path: ${JSON.stringify(edited).slice(0,400)}`);
 say(`on xAI: an Engine path and another profile's cache are refused with no request; the profile's own cached image is read and sent; xai_video_edit refuses a local path`);

 // 6. x_search: one HTTPS request leaves the Engine's container for api.x.ai and nothing is written. The Engine's
 // HTTPS proxy is the fake model, which records the CONNECT and refuses the tunnel, so this observation needs no key
 // that works and no route to the real endpoint. A credential error before the request would name none of it.
 const snapshot=()=>[...scan(`find ${cache} -type f -printf '%p %s %T@\n'`),...scan(`find ${generatedCache} -type f -printf '%p %s %T@\n'`)];
 const beforeSearch=snapshot();
 const tunnelsBefore=await tunnels();
 const searched=await answer('search X',[call('x_search',{query:'gtmworks'})]);
 if(searched.tool!=='x_search'||searched.success!==false) throw new Error(`x_search answered ${JSON.stringify(searched).slice(0,400)}`);
 if(/No xAI credentials/i.test(String(searched.error))) throw new Error('x_search refused before it made a request');
 const newTunnels=(await tunnels()).slice(tunnelsBefore.length);
 if(newTunnels.length!==1||newTunnels[0]!=='api.x.ai:443') throw new Error(`x_search did not make exactly one request to api.x.ai: ${JSON.stringify(newTunnels)}`);
 const afterSearch=snapshot();
 if(JSON.stringify(beforeSearch)!==JSON.stringify(afterSearch)) throw new Error('x_search changed a file in the video caches');
 say(`x_search made one HTTPS request to api.x.ai from the Engine and changed no file in the video caches: ${String(searched.error??'error').slice(0,160)}`);
 say('video and video_gen join the tools every Agent gets; x_search does too: none runs code an Agent supplies in the Engine, and none writes where an Agent names.');
});
