import { fittedMessage, pushRequest, pushSend } from '../addons/plan-board/push.mjs';
import { isolated } from '../addons/plan-board/public/page/note-words.js';
import { alertKinds, alertSaid } from './company-alert-words.mjs';
import { i18n } from './i18n.mjs';
import { pushInstall } from './push-devices.mjs';

// An alert on the Administrators' phones and computers, with gtmworks closed (#4439): what the bell says
// (lib/company-alert-words.mjs), sent once to every browser an Administrator of the Company turned notifications on in, and
// opening the page that puts the fault right. The worker asks after each pass that keeps the alerts
// (lib/company-alerts.mjs), so one is sent within the minute it is raised, at any hour.
//
// The database says which open alerts are still to send and to whom, asking each time who is an Administrator now
// (company_alerts_to_send), and is told when one is done (company_alert_sent). A browser whose push service could not be
// reached is tried again each minute for an hour, and what was already sent is kept in the worker's memory meanwhile, so
// no browser is sent one alert twice; a worker started again in that hour may send it once more, under the same tag, which
// takes the first one's place on the device.

/** How long a push service that does not take an alert is asked again. */
const tryFor=60*60*1000;
/** @typedef {{person:string,endpoint:string,p256dh:string,auth:string,made:string}} Browser */
/** @typedef {{id:string,company_id:string,slug:string,company:string,kind:string,subject:string,reason:string,names:string[],raised_at:string,browsers:Browser[]}} Alert */

/**
 * The message a browser is sent: the Company's name, what stopped and what to do, as the bell says them, and nothing the
 * bell does not say, since it can be read on a locked phone. @param {Alert} alert @param {Browser} browser
 * @param {NonNullable<ReturnType<typeof pushInstall>>} install @returns {string|null} null for an alert with no words here
 */
export function alertMessage(alert,browser,install) {
 const kind=alertKinds[alert.kind], words=kind?.reasons[alert.reason];
 if(!words) return null;
 const {t}=i18n();
 return fittedMessage({title:alert.company,body:[t(words[0],...alertSaid({...alert,names:alert.names.map(isolated)})),...words[1]?[t(words[1])]:[]].join('\n'),open:kind.place(alert.slug,alert.subject),tag:`alert-${alert.id}`,lang:'en',
  for:browser.person,neutral:t('bellAlertWaiting'),endpoint:browser.endpoint,made:browser.made,mark:install.mark(alert.company_id,browser.person,browser.endpoint,browser.made)});
}

/**
 * One pass: every alert still to send, sent. @param {any} db the worker's service-role client
 * @param {{sent?:Map<string,Set<string>>,install?:ReturnType<typeof pushInstall>,send?:(url:string,message:ReturnType<typeof pushRequest>&{signal:AbortSignal})=>Promise<{status:number}>,now?:()=>number}} [options]
 * `sent` lives as long as the worker: the browsers each unfinished alert was done with @returns {Promise<number>} how many pushes were taken
 */
export async function pushCompanyAlerts(db,{sent=new Map(),install=pushInstall(),send=pushSend,now=Date.now}={}) {
 if(!install) return 0;
 const {data,error}=await db.rpc('company_alerts_to_send');
 if(error) throw error;
 /** @type {Alert[]} */
 const alerts=data||[];
 for(const id of sent.keys()) if(!alerts.some(alert=>alert.id===id)) sent.delete(id);
 let taken=0;
 await Promise.all(alerts.map(async alert=>{
  const done=sent.get(alert.id)??new Set();
  sent.set(alert.id,done);
  await Promise.all(alert.browsers.filter(browser=>!done.has(browser.endpoint)).map(async browser=>{
   const message=alertMessage(alert,browser,install);
   if(!message) { done.add(browser.endpoint); return; }
   try {
    const {status}=await send(browser.endpoint,{...pushRequest(browser.endpoint,browser,message,install,{urgency:'high'}),signal:AbortSignal.timeout(10000)});
    // Busy or failing: asked again on the next pass.
    if(status===429||status>=500) throw new Error(`it answered ${status}`);
    done.add(browser.endpoint);
    if(status<300) taken++;
    else if(status===404||status===410) {
     const {error:undropped}=await db.rpc('drop_push_subscription',{c:alert.company_id,p:browser.person,address:browser.endpoint,browser_key:browser.p256dh});
     if(undropped) console.error('A browser that is gone was not forgotten:',undropped.message||'unknown error');
    }
    else console.error(`A push service refused an alert: ${status}`);
   } catch(failure) { console.error('An alert was not sent to a browser:',/** @type {any} */(failure)?.message||'unknown error'); }
  }));
  if(alert.browsers.some(browser=>!done.has(browser.endpoint))&&now()-Date.parse(alert.raised_at)<tryFor) return;
  const kept=await db.rpc('company_alert_sent',{alert:alert.id});
  if(kept.error) throw kept.error;
 }));
 return taken;
}
