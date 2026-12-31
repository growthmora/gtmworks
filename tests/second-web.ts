import { spawn } from 'node:child_process';
import { laneEngineRecords } from './spec-engine-records';
import { appOrigin, hermesHostOf, ownAddress, planBoardHostOf, planBoardKey, updateHostOf, webOriginOf } from './lane.mjs';
import { ownerKey, ownerKeyHeader } from '../lib/open-turns-read.mjs';

// A second web server of a lane, beside its own (#4494): the same build and settings, started as a page process
// (lib/web-role.mjs), so a spec can have one take over from the other (lib/takeover.mjs). The lane's gateway goes on
// sending every request to the lane's own server, which passes on what is the holder's, so an open page needs no new address.

export async function secondWeb() {
 laneEngineRecords();
 const {host,port,address:at}=ownAddress(); let said='';
 const child=spawn(process.execPath,['scripts/web-server.mjs'],{stdio:['ignore','pipe','pipe'],env:{...process.env,PORT:String(port),GTMWORKS_WEB_HOST:host,GTMWORKS_WEB_ROLE:'page',APP_ORIGIN:appOrigin,
  NEXT_PUBLIC_SUPABASE_URL:appOrigin,SUPABASE_PUBLIC_URL:appOrigin,GTMWORKS_SELF_HOSTED:'true',NODE_ENV:'production',KEEP_ALIVE_TIMEOUT:'0',GTMWORKS_VERSION:'0.0.1',GTMWORKS_UPDATE_SOURCE:`http://${updateHostOf()}:8643`,
  BUNDLED_HERMES_URL:`http://${hermesHostOf()}:8642`,HERMES_API_KEY:'test-only-key',PLAN_BOARD_ADDRESS:`http://${planBoardHostOf()}:8644`,PLAN_BOARD_KEY:planBoardKey}});
 const ended=new Promise<void>(resolve=>child.once('exit',()=>resolve()));
 await new Promise<void>((resolve,reject)=>{
  const heard=(chunk:Buffer)=>{ said+=chunk; if(said.includes('gtmworks is listening')) resolve(); };
  child.stdout.on('data',heard); child.stderr.on('data',heard);
  child.once('exit',code=>reject(new Error(`the second web server stopped (${code}): ${said}`)));
 });
 const ask=async(to:string,body:object)=>(await fetch(`${to}/api/holding`,{method:'POST',headers:{[ownerKeyHeader]:await ownerKey()??'','content-type':'application/json'},body:JSON.stringify(body)})).json();
 const lane=webOriginOf();
 return {
  /** This one takes over from the lane's own; answers the outcome. */
  take:async()=>(await ask(at,{ask:'take',from:lane,me:at})).outcome as string,
  /** The lane's own takes back from this one. */
  giveBack:async()=>(await ask(lane,{ask:'take',from:at,me:lane})).outcome as string,
  /** The updater's word to the lane's own web server: the open pages of another build are told that `build` serves (#5814). */
  serves:async(build:string)=>{ await ask(lane,{ask:'serves',build}); },
  /** The lane's own holds again, with nothing beside it, as a switch that is over leaves it. */
  settle:async()=>{ await ask(lane,{ask:'take',from:at,me:lane}); await ask(lane,{ask:'settled'}); },
  phases:async()=>[(await ask(lane,{ask:'state'})).phase,(await ask(at,{ask:'state'})).phase] as string[],
  stop:async()=>{ child.kill('SIGTERM'); await ended; },
  said:()=>said,
 };
}
