import { isGateKey } from './contract.mjs';
import { boardStore } from './db.mjs';
import { planBoardServer, version } from './app.mjs';
import { wordsOf } from './pages.mjs';
import { pushOut } from './push-out.mjs';
import { pushKeys } from './push.mjs';
import { mailer, mailOut } from './mail-out.mjs';
import { reportMailOut } from './report-mail.mjs';
import { mailSettings } from './smtp.mjs';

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
await store.migrate();
// Each notification on to the browsers its person allowed to show it (#1377), signed with the install's own push key.
// The install's own address names it to push services (VAPID's contact), when it is on https.
pushOut({store,install:pushKeys(key,process.env.PLAN_BOARD_ORIGIN)});
server.listen(port,host,()=>console.log(`The Plan board Add-on ${version} is listening on ${host}:${port}`));
// The Companies' data an Administrator asked to delete, erased within a few seconds of the request (db.mjs erase).
// So are the own rows of each person who deleted their account (#2086, erase.mjs erasePeople), one pass at a time.
let erasingPeople=false;
const erasing=setInterval(()=>{
 void store.erase().catch(error=>console.error(`Erasing a Company's boards failed: ${error.message}`));
 if(erasingPeople) return;
 erasingPeople=true;
 void store.erasePeople().catch(error=>console.error(`Erasing a person's own rows failed: ${error.message}`)).finally(()=>{ erasingPeople=false; });
},2000);
// The copy (#1814) and comment (#3522) request keys a retry may still name, older than a day, deleted by the Add-on's own pass.
const sweeping=setInterval(()=>void store.sweepRequestKeys().catch(error=>console.error(`Deleting old request keys failed: ${error.message}`)),60*60*1000);
// The Plan cards' reminders that came due, recorded within half a minute of their time (db.mjs remind, #1372); the local
// stack looks every 2 seconds (scripts/web.sh), so its tests need not wait.
const remindEvery=(Number.parseInt(process.env.PLAN_BOARD_REMIND_SECONDS??'',10)||30)*1000;
// One pass at a time: a pass still running when the next is due lets that one go.
let remindingNow=false;
const reminding=setInterval(()=>{
 if(remindingNow) return;
 remindingNow=true;
 void store.remind().catch(error=>console.error(`Recording reminders failed: ${error.message}`)).finally(()=>{ remindingNow=false; });
},remindEvery);
// The install's address (PLAN_BOARD_ORIGIN): an email's links and a report's (#1393) are to it.
const origin=(()=>{ try { return new URL(process.env.PLAN_BOARD_ORIGIN??'').origin; } catch { return ''; } })();
// The boards' automation rules (#1392, store/rule-runs.mjs), on the Add-on's own clock: every 5 seconds, a rule runs a
// few seconds after what sets it going; the local stack looks every second (scripts/web.sh). One pass at a time.
const automateEvery=(Number.parseInt(process.env.PLAN_BOARD_AUTOMATE_SECONDS??'',10)||5)*1000;
let automatingNow=false;
const automating=setInterval(()=>{
 if(automatingNow) return;
 automatingNow=true;
 void store.automate({origin}).catch(error=>console.error(`Running the boards' rules failed: ${error.message}`)).finally(()=>{ automatingNow=false; });
},automateEvery);
// The notifications due by email, sent within half a minute of being due (mail-out.mjs, #1396); a periodic email
// gathers what came in an hour (PLAN_BOARD_EMAIL_PERIOD_MINUTES). The local stack looks every 2 seconds (scripts/web.sh).
const mailEvery=(Number.parseInt(process.env.PLAN_BOARD_MAIL_SECONDS??'',10)||30)*1000;
const period=(Number.parseInt(process.env.PLAN_BOARD_EMAIL_PERIOD_MINUTES??'',10)||60)*60000;
let mailingNow=false;
const mailing=mail?setInterval(()=>{
 if(mailingNow) return;
 mailingNow=true;
 void mailOut({store,settings:mail,origin,period}).catch(error=>console.error(`Sending notification emails failed: ${error.message}`)).finally(()=>{ mailingNow=false; });
},mailEvery):undefined;
// A board's reports by email (#3704, report-mail.mjs), looked for on the same clock: each is due a day, week or month on.
// With GTMWORKS_WORKER_PASSES=true (the browser suite's lanes, lib/test-hooks.mjs) it says each pass, as the worker's loops
// do, so a test waits a pass, never a fixed time, before saying nothing was sent (#3845).
const reportPassed=process.env.GTMWORKS_WORKER_PASSES==='true'?()=>console.log('worker pass: Plan board reports'):()=>{};
let reportingNow=false;
const reporting=mail?setInterval(()=>{
 if(reportingNow) return;
 reportingNow=true;
 void reportMailOut({store,settings:mail,origin}).catch(error=>console.error(`Sending report emails failed: ${error.message}`)).finally(()=>{ reportingNow=false; reportPassed(); });
},mailEvery):undefined;
for(const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{ clearInterval(erasing); clearInterval(sweeping); clearInterval(reminding); clearInterval(automating); clearInterval(mailing); clearInterval(reporting); server.close(); server.closeAllConnections(); void store.end(); process.exit(0); });
