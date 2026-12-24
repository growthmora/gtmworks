// What an Engine whose processes were killed in the middle of a turn holds once it is up again: the turn's lease on its
// session, and a folder root made in its volume. Run it through run.sh beside it.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {main,api,runs,makeProfile,sleep,must} from '../engine-stack/engine.mjs';

const {ENGINE_CONTAINER:engine,HOOK:hook}=process.env;
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim();
const inside=(user,...command)=>docker('exec','-u',user,engine,...command);
const leases=()=>JSON.parse(inside('hermes','/opt/hermes/.venv/bin/python','-c',`
import json, sqlite3, time
rows = sqlite3.connect("file:/opt/data/profiles/holder/state.db?mode=ro", uri=True)
print(json.dumps([round(row[0] - time.time()) for row in rows.execute("select expires_at from session_turn_leases")]))`));
const say=line=>console.log(`  ${line}`);

await main(async()=>{
 await makeProfile('holder');
 await must('start a turn',api(runs('holder'),{method:'POST',body:{input:'Wait.\nDELAY 120\nREPLY never seen',session_id:'after-stop'}}));
 for(let tries=0;!leases().length;tries++) { assert.ok(tries<40,'the turn takes its lease'); await sleep(500); }
 inside('0','sh','-c','mkdir -p /opt/data/mcp-tokens && touch /opt/data/mcp-tokens/app.json && chown -R root:root /opt/data/mcp-tokens && chmod 700 /opt/data/mcp-tokens');
 docker('kill',engine); docker('start',engine);
 for(let tries=0;docker('inspect','-f','{{.State.Running}}',engine)!=='true'||(await api('/health').catch(()=>({status:0}))).status!==200;tries++) { assert.ok(tries<120,'the Engine is up again'); await sleep(1000); }
 const held=leases().filter(left=>left>0);
 const wrote=(()=>{ try { inside('hermes','sh','-c','echo {} > /opt/data/mcp-tokens/new.json'); return true; } catch { return false; } })();
 say(`the dead turn's lease on its session: ${held.length?'still held, for up to five minutes':'ended'}`);
 say(`the folder root made: the Engine ${wrote?'writes':'cannot write'} in it`);
 assert.deepEqual([held.length>0,wrote],hook==='with'?[false,true]:[true,false]);
});
