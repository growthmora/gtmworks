import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

// The Add-on's timers (reminders, rules, emails, reports, what it deletes) and the one owner they have (#4495, ADR 0088).
// While an install's pages switch to a new version, the Add-on's old and new containers run side by side, and a timer's own
// guard against a second pass (`running` below) is inside one process only, so a reminder or an email would go twice.
//
// The owner is the process that holds one advisory lock of the database, on a connection of its own for as long as it
// lives: the database gives it to one, and takes it back the moment that connection ends, however the process went. A
// process that does not hold it asks again every second, so another takes over by itself when the owner is gone.
//
// One told to stand by never asks. PLAN_BOARD_PLACE names a file of the container's own that says so (`timers=standby`),
// written by the Updater before a new version's first start; SIGUSR2 has the process read it again, so the owner is told
// to let go, which it does once the passes under way have ended, and the other to ask (scripts/pages-switch.sh). The
// file outlives a restart of the container, so a version that stands by still does after one. The process writes what it is
// beside it (`<file>.now`: held, waiting or standby), which the Updater reads.
const lock="hashtextextended('plan_board timers',0)";

/** What the file says: whether to stand by. @param {string|undefined} file */
export const standsBy=file=>{ try { return Boolean(file)&&/^timers=standby$/m.test(readFileSync(/** @type {string} */(file),'utf8')); } catch { return false; } };

/**
 * @typedef {{every:number,failed:string,run:()=>Promise<unknown>,passed?:()=>void}} Timer `failed` begins the line a pass that fails logs
 * @param {{url:string,timers:Timer[],place?:string,askEvery?:number,client?:()=>pg.Client}} options `url` is the Add-on role's
 * connection; `client` one connection of its own to the database, a test's stand-in for it
 */
export function timersOwner({url,timers,place,askEvery=1000,client:connection=()=>new pg.Client({connectionString:url,keepAlive:true,application_name:'plan-board timers'})}) {
 let standby=standsBy(place), stopped=false;
 /** @type {pg.Client|null} */
 let holding=null;
 /** @type {NodeJS.Timeout[]} */
 let clocks=[];
 /** @type {Set<Promise<unknown>>} */
 const passes=new Set();
 const say=(/** @type {'held'|'waiting'|'standby'} */ now)=>{ if(place) try { writeFileSync(`${place}.now`,`${now}\n`); } catch { /* the Updater reads the file, and takes none for not told */ } };
 function start() {
  clocks=timers.map(({every,failed,run,passed})=>{
   // One pass at a time: a pass still running when the next is due lets that one go.
   let running=false;
   return setInterval(()=>{
    if(running||!holding) return;
    running=true;
    const pass=run().catch(error=>console.error(`${failed}: ${error.message}`)).finally(()=>{ running=false; passes.delete(pass); passed?.(); });
    passes.add(pass);
   },every);
  });
 }
 const stopClocks=()=>{ for(const clock of clocks) clearInterval(clock); clocks=[]; };
 async function ask() {
  const client=connection();
  // Its connection gone, the database has given the lock up: this process stops at once, and asks again.
  client.on('error',()=>{});
  client.once('end',()=>{ if(holding!==client) return; holding=null; stopClocks(); if(!stopped) { say(standby?'standby':'waiting'); } });
  try {
   await client.connect();
   const {rows:[{own}]}=await client.query(`select pg_try_advisory_lock(${lock}) as own`);
   if(own&&!standby&&!stopped) { holding=client; start(); say('held'); return; }
  } catch(error) { console.error(`Asking for the timers failed: ${/** @type {Error} */(error).message}`); }
  await client.end().catch(()=>{});
 }
 /** The lock given up, once the passes under way have ended. */
 async function letGo() {
  const client=holding;
  stopClocks();
  await Promise.all(passes);
  if(holding===client) holding=null;
  await client?.end().catch(()=>{});
 }
 let turn=Promise.resolve();
 const look=()=>{ turn=turn.then(async()=>{
  if(stopped) return;
  if(standby) { if(holding) await letGo(); say('standby'); } else if(!holding) await ask();
 }); return turn; };
 say(standby?'standby':'waiting');
 void look();
 const asking=setInterval(()=>{ if(!standby&&!holding) void look(); },askEvery);
 return {
  holds:()=>holding!==null,
  /** The file read again: standing by, or asking for the timers. */
  read:()=>{ standby=standsBy(place); return look(); },
  /** The process ends: no pass begins any more, and the lock goes with its connection. */
  stop:()=>{ stopped=true; clearInterval(asking); stopClocks(); void holding?.end().catch(()=>{}); },
 };
}
