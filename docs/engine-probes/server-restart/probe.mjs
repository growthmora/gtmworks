// Probe of #1108: a command server saved again under its own name with a new key reaches a running Agent without a
// gateway restart, through gtmworks's plugin, and a Run in the middle of a call of the server is not cut. Run it through
// run.sh, which stands up the throwaway Engine of engine-stack/ with the plugin mounted and this folder's server.py.
import { createHash } from 'node:crypto';
import { api, docker, engine, main, manage, must, makeProfile, restartEngine, runs, sleep, startRun, waitRun } from '../engine-stack/engine.mjs';

const profile='alpha';
const scope=`?profile=${profile}`;
const hashOf=value=>createHash('sha256').update(value).digest('hex');
const short=hash=>hash.slice(0,12);
const proofs=()=>docker('exec',engine.container,'sh','-c','cat /tmp/probe-proof.log 2>/dev/null || true').split('\n').filter(Boolean)
 .map(line=>{ const [marker,key,pid]=line.split(' '); return {marker,key:key.slice(4),pid:pid.slice(4)}; });
const proofOf=marker=>proofs().find(one=>one.marker===marker);
// A value under a fresh name, then the entry saved again to read it, as gtmworks's driver saves a replaced key
// (lib/engine/apps.mjs saveCommandServer): the new value first, the entry removed and added, then the old value removed.
let held=null;
async function save(value) {
 const name=`PROBE_${Math.random().toString(16).slice(2,10).toUpperCase()}`;
 await must('write the value',manage(`/api/env${scope}`,{method:'PUT',body:{key:name,value}}));
 if(held) await must('remove the entry',manage(`/api/mcp/servers/proof${scope}`,{method:'DELETE'}));
 await must('add the entry',manage(`/api/mcp/servers${scope}`,{method:'POST',body:{name:'proof',command:'python3',args:['/opt/probe/server.py'],env:{PROBE_KEY:`\${${name}}`},auth:'none',profile}}));
 await must('turn it on',manage(`/api/config${scope}`,{method:'PUT',body:{config:{mcp_servers:{proof:{enabled:true}}}}}));
 if(held) await must('remove the old value',manage(`/api/env${scope}`,{method:'DELETE',body:{key:held}}));
 held=name;
}
const ask=()=>must('ask the restart',manage(`/api/plugins/gtmworks/server-restarts${scope}`,{method:'POST',body:{server:'proof'}}));
const prove=(marker,hold=0)=>startRun(profile,`CALL mcp__proof__prove ${JSON.stringify({marker,hold})}\nREPLY done ${marker}`);
async function proved(marker,hold=0) {
 const run=await prove(marker,hold);
 const ended=await waitRun(profile,run.run_id,{timeout:180000});
 if(ended.status!=='completed') throw new Error(`Run ${marker}: ${JSON.stringify(ended).slice(0,400)}`);
 const proof=proofOf(marker);
 if(!proof) throw new Error(`Run ${marker} called no tool: ${docker('exec',engine.container,'sh','-c','tail -n 30 /opt/data/logs/*.log 2>/dev/null || true')}`);
 return proof;
}
const expect=(what,got,want)=>{ const ok=got===want; console.log(`${ok?'ok ':'NOT'} ${what}: ${got}`); if(!ok) throw new Error(`${what}: expected ${want}`); };

await main(async()=>{
 console.log(`Engine ${engine.image}`);
 await makeProfile(profile);
 // The tool is offered by name, so the fake model calls it directly.
 await must('tool search off',manage(`/api/config${scope}`,{method:'PUT',body:{config:{tools:{tool_search:{enabled:false}}}}}));
 await save('first');
 // The Engine connects every configured server at its start.
 await restartEngine();
 const first=await proved('first');
 expect('a Run reads the first key',short(first.key),short(hashOf('first')));

 // 1. Saved again with a new key and nothing asked: the live server keeps the key it started with.
 await save('second');
 const kept=await proved('kept');
 expect('without the plugin\'s restart, a Run still reads',short(kept.key),short(hashOf('first')));
 expect('the same server process',kept.pid,first.pid);

 // 2. Asked through the plugin's route: the next Run's server is the new one, with no gateway restart.
 const answer=await ask();
 console.log(`ok  the plugin's route answers ${JSON.stringify({...answer,asked:typeof answer.asked})}`);
 const rotated=await proved('rotated');
 expect('after the plugin\'s restart, the next Run reads',short(rotated.key),short(hashOf('second')));
 console.log(`ok  a new server process (${first.pid} -> ${rotated.pid})`);
 if(rotated.pid===first.pid) throw new Error('the server was not restarted');

 // 3. A Run in the middle of a call when the next key is saved and asked: a Run that starts meanwhile does not restart
 // the server under it; the held call ends with its own answer, and the Run after both reads the new key.
 const holding=await prove('holding',8);
 for(let waited=0;waited<60&&!docker('exec',engine.container,'sh','-c','pgrep -f /opt/probe/server.py || true');waited++) await sleep(500);
 await sleep(2000);
 await save('third');
 await ask();
 const during=await proved('during');
 const heldEnd=await waitRun(profile,holding.run_id,{timeout:180000});
 expect('the held Run ends',heldEnd.status,'completed');
 expect('the held call answers from the server it started on',short(proofOf('holding').key),short(hashOf('second')));
 expect('a Run started while another is in progress still reads',short(during.key),short(hashOf('second')));
 const after=await proved('after');
 expect('the next Run once none is in progress reads',short(after.key),short(hashOf('third')));

 // 4. A Run stopped part way has no reply to end it with; the Engine still tells its end (on_session_end), so the next
 // Run reads the next key.
 const stopping=await startRun(profile,'DELAY 20\nREPLY never');
 await sleep(3000);
 await must('stop the Run',api(`${runs(profile)}/${encodeURIComponent(stopping.run_id)}/stop`,{method:'POST'}));
 const stopped=await waitRun(profile,stopping.run_id,{timeout:180000});
 console.log(`ok  the stopped Run ends ${stopped.status}`);
 await save('fourth');
 await ask();
 const next=await proved('next');
 expect('after a stopped Run, the next Run reads',short(next.key),short(hashOf('fourth')));
 console.log('PROBE PASSED');
});
