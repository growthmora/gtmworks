// The pressure on the host while a load level runs (#3080): the 1-minute load average, the share of memory free, the
// lane's app server's resident memory, and the pinned Engine container's CPU and memory, read every second; the level
// reports the worst of each, and the hard stop (guard.mjs) reads the latest.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism, freemem, loadavg, totalmem } from 'node:os';

export const cores=availableParallelism();

/** The resident memory in MiB of the process listening on the app's port (found by lsof), or null where it cannot be read. */
function serverMemory(port) {
 try {
  const pid=execFileSync('lsof',['-t',`-iTCP:${port}`,'-sTCP:LISTEN'],{encoding:'utf8'}).trim().split('\n')[0];
  if(!pid) return null;
  const kb=Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`,'utf8'))?.[1]);
  return Number.isFinite(kb)?Math.round(kb/1024):null;
 } catch { return null; }
}

/** Read the host every second until stopped; `latest` and `worst` give what was read. */
export function watchResources({port,engine}) {
 const worst={load:0,freeRatio:1,serverMiB:null,engineCpu:null,engineMemory:null};
 let latest={load:0,freeRatio:1};
 let busy=false;
 const read=async()=>{
  if(busy) return; busy=true;
  try {
   const now={load:loadavg()[0],freeRatio:freemem()/totalmem(),serverMiB:serverMemory(port),...await engine.resources()};
   latest=now;
   worst.load=Math.max(worst.load,now.load); worst.freeRatio=Math.min(worst.freeRatio,now.freeRatio);
   if(now.serverMiB!==null) worst.serverMiB=Math.max(worst.serverMiB??0,now.serverMiB);
   if(typeof now.engineCpu==='number') worst.engineCpu=Math.max(worst.engineCpu??0,now.engineCpu);
   if(now.engineMemory) worst.engineMemory=now.engineMemory;
  } finally { busy=false; }
 };
 void read();
 const timer=setInterval(read,1000);
 return {
  latest:()=>latest,
  stop() {
   clearInterval(timer);
   return {'load average at most':`${worst.load.toFixed(2)} on ${cores} cores`,'memory free at least':`${Math.round(100*worst.freeRatio)}%`,
    'app server memory at most':worst.serverMiB===null?'unavailable':`${worst.serverMiB} MiB`,
    ...(worst.engineCpu!==null?{'Engine CPU at most':`${worst.engineCpu.toFixed(1)}%`,'Engine memory last':worst.engineMemory??'unavailable'}:{})};
  },
 };
}
