import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkUpdate, updateSource } from '@/lib/updates.mjs';
import { shippedWhatsNew } from '@/lib/whats-new.mjs';

// The newest gtmworks on this install's channel, and the Add-on it carries (lib/updates.mjs, checkUpdate). One check serves
// every reader, Update ready (app/api/update) and Settings › Add-ons (app/api/addon-update, #4535) alike: an answer is kept
// an hour and a failed check five minutes, so GitHub is asked rarely and an offline install does not wait on every page; a
// failure answers nothing of either. A source the install names (GTMWORKS_UPDATE_SOURCE, the browser suite's fake) is asked
// every time, so no answer outlives it.
type Check=Awaited<ReturnType<typeof checkUpdate>>;
const hour=3600_000, fiveMinutes=300_000;
// Held for the whole server: each route's own bundle may hold its own copy of this module.
const kept=((globalThis as {[key:symbol]:unknown})[Symbol.for('gtmworks.updateCheck')]??={}) as {check?:{until:number,answer:Promise<Check>}};
// The Plan board Add-on this build pins (#1546), written beside its release sources (Dockerfile): a main build whose only
// difference is another Add-on is still an update (#3410). A build with none (a source checkout) names nothing.
const ownAddon=()=>{ try { return readFileSync(join(process.cwd(),'release-source','plan-board-image'),'utf8').trim(); } catch { return ''; } };
export function newestBuild():Promise<Check> {
 const named=!!process.env.GTMWORKS_UPDATE_SOURCE;
 if(!kept.check||Date.now()>=kept.check.until) {
  const checked=checkUpdate({installed:process.env.GTMWORKS_VERSION,local:shippedWhatsNew(),source:updateSource(process.env.GTMWORKS_UPDATE_SOURCE),addon:ownAddon()});
  const mine=kept.check={until:named?0:Date.now()+hour,answer:checked.catch(()=>({update:null,addon:null}))};
  checked.catch(()=>{ mine.until=named?0:Date.now()+fiveMinutes; });
 }
 return kept.check.answer;
}
