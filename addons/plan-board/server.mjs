import { isGateKey } from './contract.mjs';
import { boardStore } from './db.mjs';
import { planBoardServer, version } from './app.mjs';
import { wordsOf } from './pages.mjs';
import { pushOut } from './push-out.mjs';
import { pushKeys } from './push.mjs';
import { mailer, mailOut } from './mail-out.mjs';
import { reportMailOut } from './report-mail.mjs';
import { mailSettings } from './smtp.mjs';
import { standsBy, timersOwner } from './timers.mjs';

// The Plan board Add-on's container (ADR 0045, #1366, #1367, #1372): it starts the program (app.mjs) with the install's gate key
// and its own role's connection to gtmworks's database, after its migrations, and refuses to start without either.
//   PLAN_BOARD_KEY=<the install's gate key> PLAN_BOARD_DATABASE_URL=<its role's connection> PORT=8080 node server.mjs
// Which area of the Add-on lives in which file: README.md (#1701).
const key=process.env.PLAN_BOARD_KEY??'';
if(!isGateKey(key)) { console.error('PLAN_BOARD_KEY must be the install\'s gate key: 64 hexadecimal characters.'); process.exit(1); }
const databaseUrl=process.env.PLAN_BOARD_DATABASE_URL??'';
if(!/^postgres(ql)?:\/\//.test(databaseUrl)) { console.error('PLAN_BOARD_DATABASE_URL must be the Add-on role\'s connection to gtmworks\'s database.'); process.exit(1); }
// The install's sending service (#1396, smtp.mjs): the Plan board sends email only once its owner set it.
const mail=mailSettings();
const store=boardStore(databaseUrl,{mail:mail?mailer(mail):null,words:wordsOf});
const port=Number.parseInt(process.env.PORT??'',10)||8080;
const host=process.env.HOST||'0.0.0.0';
// The domain the install receives email at is the gate's to say, on each request (contract.mjs gateHeaders.receiving).
const server=planBoardServer({key,store});
// Its migrations first (db.mjs): a container that cannot bring its schema up to its version does not start.
await store.migrate({beside:standsBy(process.env.PLAN_BOARD_PLACE)});
// Each notification on to the browsers its person allowed to show it (#1377), signed with the install's own push key.
// The install's own address names it to push services (VAPID's contact), when it is on https.
pushOut({store,install:pushKeys(key,process.env.PLAN_BOARD_ORIGIN)});
server.listen(port,host,()=>console.log(`The Plan board Add-on ${version} is listening on ${host}:${port}`));
// The install's address (PLAN_BOARD_ORIGIN): an email's links and a report's (#1393) are to it.
const origin=(()=>{ try { return new URL(process.env.PLAN_BOARD_ORIGIN??'').origin; } catch { return ''; } })();
const seconds=(/** @type {string|undefined} */ named,/** @type {number} */ usual)=>(Number.parseInt(named??'',10)||usual)*1000;
const mailEvery=seconds(process.env.PLAN_BOARD_MAIL_SECONDS,30);
const period=(Number.parseInt(process.env.PLAN_BOARD_EMAIL_PERIOD_MINUTES??'',10)||60)*60000;
// With GTMWORKS_WORKER_PASSES=true (the browser suite's lanes, lib/test-hooks.mjs) the reports say each pass, as the worker's
// loops do, so a test waits a pass, never a fixed time, before saying nothing was sent (#3845).
const reportPassed=process.env.GTMWORKS_WORKER_PASSES==='true'?()=>console.log('worker pass: Plan board reports'):()=>{};
// What the Add-on does on its own clock, by one process of the install at a time (timers.mjs, #4495).
const timers=timersOwner({url:databaseUrl,place:process.env.PLAN_BOARD_PLACE,timers:[
 // The Companies' data an Administrator asked to delete, erased within a few seconds of the request (db.mjs erase).
 {every:2000,failed:"Erasing a Company's boards failed",run:()=>store.erase()},
 // So are the own rows of each person who deleted their account (#2086, erase.mjs erasePeople).
 {every:2000,failed:"Erasing a person's own rows failed",run:()=>store.erasePeople()},
 // The copy (#1814) and comment (#3522) request keys a retry may still name, older than a day, deleted by the Add-on's own pass.
 {every:60*60*1000,failed:'Deleting old request keys failed',run:()=>store.sweepRequestKeys()},
 // The Plan cards' reminders that came due, recorded within half a minute of their time (db.mjs remind, #1372); the local
 // stack looks every 2 seconds (scripts/web.sh), so its tests need not wait.
 {every:seconds(process.env.PLAN_BOARD_REMIND_SECONDS,30),failed:'Recording reminders failed',run:()=>store.remind()},
 // The boards' automation rules (#1392, store/rule-runs.mjs): every 5 seconds, a rule runs a few seconds after what sets it
 // going; the local stack looks every second (scripts/web.sh).
 {every:seconds(process.env.PLAN_BOARD_AUTOMATE_SECONDS,5),failed:"Running the boards' rules failed",run:()=>store.automate({origin})},
 ...mail?[
  // The notifications due by email, sent within half a minute of being due (mail-out.mjs, #1396); a periodic email
  // gathers what came in an hour (PLAN_BOARD_EMAIL_PERIOD_MINUTES). The local stack looks every 2 seconds (scripts/web.sh).
  {every:mailEvery,failed:'Sending notification emails failed',run:()=>mailOut({store,settings:mail,origin,period})},
  // A board's reports by email (#3704, report-mail.mjs), looked for on the same clock: each is due a day, week or month on.
  {every:mailEvery,failed:'Sending report emails failed',run:()=>reportMailOut({store,settings:mail,origin}),passed:reportPassed},
 ]:[],
]});
process.on('SIGUSR2',()=>void timers.read());
for(const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{ timers.stop(); server.close(); server.closeAllConnections(); void store.end(); process.exit(0); });
