'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { addonCatalogue, addonNext, addonStanding } from '@/lib/addons.mjs';
import { SettingsIcon } from './settings-icons';
import { useSettingsRedraw } from './settings-redraw';
import { SettingsReadAgain } from './settings-read-again';
import { addonsShown } from './sidebar-addons';
import { deleteAddonData, installAddon, removeAddon, updateAddon } from './addons-actions';
import type { AddonRow } from '@/lib/addons.mjs';
import type { CarriedAddon } from '@/lib/updates.mjs';
import { openUpdates } from './update-ready';
import { focusBack, whileSaving } from './while-saving';

// Settings → Add-ons (#1367, spec #1365, ADR 0045 item 3), an Administrator's alone: gtmworks's official catalogue
// (lib/addons.mjs), each Add-on with what it does and its version, and whether it is on for this Company. Install turns
// it on for the Company: on an install that already runs it that is all, and it is ready at once; on one that does not,
// the request waits for the updater on the host, which pulls and starts it within about a minute, and the page reads its
// progress again every few seconds until the updater says how it ended. Remove asks first (#4186), then turns it off for
// everyone in the Company and keeps its data; deleting that data is its own act, confirmed with the Company's name typed again.
// An Add-on is updated by the gtmworks update that carries it (#4535, ADR 0045): the row names the version that runs and
// the one a newer gtmworks brings, and Update opens the updates window (app/update-ready.tsx), for the install owner. Only
// after a start that failed does the page ask the updater again itself.
const poll=4000;
const recent=10*60*1000;

// `bySource`: the install runs from its source files, where no updater carries a request out and a run of the installer
// does (#1367); it has no channel to check, so its Update asks for the Add-on to be built again.
// `installOwner`: whether the reader is the one who updates gtmworks.
// No search, sort or filter bar (#3427): the catalogue is gtmworks's own Add-ons (lib/addons.mjs), one today, shorter
// than one screen; the bar of Settings' long lists (app/settings-list-bar.tsx) is added once the catalogue outgrows it.
export function AddonsSection({company,companyName,initial,available,installOwner=false,bySource=false}:{company:string,companyName:string,initial:AddonRow[]|null,available:boolean,installOwner?:boolean,bySource?:boolean}) {
 const {t}=useI18n();
 const redraw=useSettingsRedraw();
 const [kept,setRows]=useState<AddonRow[]|null>(initial);
 // A page whose first read failed takes the rows of the next one.
 const rows=kept??initial;
 // When the rows were last read: how recently the updater ended a request is judged against it.
 const [readAt,setReadAt]=useState(()=>Date.now());
 const take=(next:AddonRow[])=>{ setRows(next); setReadAt(Date.now()); };
 // The rows are read again on a timer while a change is under way, and each change answers with them: one read before a change
 // was answered never puts the row back as it was (lib/read-order.ts).
 const [reads]=useState(readOrder); const [checking]=useState(readOrder);
 // The sidebar's entries follow each read at once, wherever the page is (app/sidebar-addons.tsx, #3141).
 useEffect(()=>{ if(rows) addonsShown(company,rows); },[company,rows]);
 const busy=(list:AddonRow[])=>list.some(row=>addonStanding(row).working||row.erasing);
 const working=!!rows&&busy(rows);
 // The Add-on the newest gtmworks carries: null until the check answers, and when it failed.
 const [carried,setCarried]=useState<CarriedAddon|null>(null);
 const checks=available&&!bySource&&!!rows?.some(row=>row.on);
 useEffect(()=>{
  if(!checks) return;
  return checking.ask(()=>fetch(`/api/addon-update?company=${encodeURIComponent(company)}`,{cache:'no-store'}).then(async response=>response.ok?await response.json() as {addon?:CarriedAddon|null}:null),
   body=>setCarried(body.addon??null),{failed:()=>setCarried(null)});
 },[checks,company,checking]);
 // While the updater has a request or the Add-on has data to delete, the page reads it again; once it ends, the
 // page under Settings is drawn again too, and the sidebar's entries follow the rows read (#3035, #3141).
 useEffect(()=>{
  if(!working) return;
  const timer=setInterval(()=>void reads.ask(()=>fetch(`/api/addons?company=${company}`,{cache:'no-store'}).then(response=>response.ok?response.json() as Promise<{rows:AddonRow[]}>:null),answer=>{
   take(answer.rows);
   if(!busy(answer.rows)) redraw.inPlace();
  }),poll);
  return ()=>{ reads.fence(); clearInterval(timer); };
 },[working,company,redraw,reads]);
 if(!rows) return <div className="panel-card"><p className="panel-empty" id="addons-unread" role="alert">{t('addonsUnread')} <SettingsReadAgain/></p></div>;
 return <section className="dp-sec" aria-label={t('settingsAddons')}>
  {!available&&<p className="ro-note" id="addons-unavailable"><SettingsIcon name="shield"/><span>{t('addonNotAvailable')}</span></p>}
  <ul className="panel-card addons" id="addons-list">
   {addonCatalogue.map(addon=><AddonItem key={addon.key} company={company} companyName={companyName} addon={addon} available={available} installOwner={installOwner} bySource={bySource} carried={carried}
    row={rows.find(row=>row.addon===addon.key)} readAt={readAt} onRows={next=>{ reads.fence(); take(next); redraw.inPlace(); }} onDone={()=>redraw.inPlace()}/>)}
  </ul>
 </section>;
}

type CatalogueAddon = typeof addonCatalogue[number];
function AddonItem({company,companyName,addon,row,available,installOwner,bySource,carried,readAt,onRows,onDone}:{company:string,companyName:string,addon:CatalogueAddon,row:AddonRow|undefined,available:boolean,installOwner:boolean,bySource:boolean,carried:CarriedAddon|null,readAt:number,onRows:(rows:AddonRow[])=>void,onDone:()=>void}) {
 const {t}=useI18n();
 const [pending,startTransition]=useTransition();
 const [error,setError]=useState('');
 const [deleting,setDeleting]=useState(false);
 const [removing,setRemoving]=useState(false);
 const [typed,setTyped]=useState('');
 const [deleted,setDeleted]=useState(false);
 const standing=addonStanding(row);
 const name=t(addon.name);
 const id=`addon-${addon.key}`;
 type Answer={rows?:AddonRow[],outcome?:string,done?:boolean};
 // The database's reason for a refusal is said (a name typed wrong, the Add-on still on); anything else is a failure. A
 // change made whose rows were not read again after it still draws the page again, so the navigation follows it.
 // The button pressed keeps the keyboard focus while its change is sent (whileSaving, #3518), and a press meanwhile does
 // nothing. The rows drawn from the answer can take it away (Install becomes Remove): the focus then goes to the row's
 // first button, so the next Tab goes on from the row and not from the top of the page.
 const acts=useRef<HTMLSpanElement>(null); const pressed=useRef<string|null>(null);
 useEffect(()=>{
  if(pending||!pressed.current) return;
  const kept=document.getElementById(pressed.current);
  const back=kept instanceof HTMLButtonElement&&!kept.disabled?kept:acts.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
  pressed.current=null;
  focusBack(back);
 });
 const act=(button:string,run:()=>Promise<Answer>,after?:()=>void)=>{ if(!pending) { pressed.current=button; startTransition(async()=>{
  setError(''); setDeleted(false);
  const answer:Answer=await run().catch(()=>({outcome:'addonActionFailed'}));
  if(answer.rows) { onRows(answer.rows); after?.(); }
  else { setError(answer.outcome??'addonActionFailed'); if(answer.done) onDone(); }
 }); } };
 // What the updater is doing or last did: an install when the install has no version yet. How an update ended is said
 // for a few minutes after it, a failure until the next request.
 const installing=!standing.installed;
 const lately=!!row?.changedAt&&readAt-Date.parse(row.changedAt)<recent;
 const progress=standing.state==='requested'?(installing?'addonRequested':'addonUpdateRequested')
  :standing.state==='working'?(installing?'addonInstalling':'addonUpdating')
  :standing.state==='failed'?'addonFailed'
  :standing.on&&lately&&(standing.state==='current'||standing.state==='done')?'addonUpdated':null;
 const version=row?.version??addon.version;
 // What a newer gtmworks brings is told of an Add-on that runs, not while the updater works on it or could not start it.
 const failed=standing.state==='failed';
 const next=standing.on&&!standing.working&&!failed?addonNext(carried,version):null;
 const newer=next?.standing==='newer';
 return <><li className="panel-row addon" id={id} aria-labelledby={`${id}-name`}>
  <span className="panel-row__icon"><SettingsIcon name="box"/></span>
  <span className="panel-row__text">
   <span className="panel-row__t" id={`${id}-name`}>{name}</span>
   <span className="panel-row__d">{t(addon.about)}</span>
   <span className="panel-row__d addon__version" id={`${id}-version`}>{!next?t('addonVersion',version):!newer?t('addonUpToDate',version):next.version?t('addonNewer',version,next.version):t('addonNewerUnnamed',version)}</span>
   {newer&&<span className="panel-row__d" id={`${id}-comes`}>{t(installOwner?'addonComesWithUpdate':'addonServerUpdates')}</span>}
   <span className="panel-row__d" id={`${id}-on`}>{standing.on?t('addonOnHere'):t('addonOffHere')}</span>
   {progress&&<span className={`panel-row__d${failed?' set-err':''}`} role="status" id={`${id}-progress`}>{t(progress,row?.version??'')}</span>}
   {bySource&&standing.state==='requested'&&<span className="panel-row__d" id={`${id}-by-source`}>{t('addonRequestedBySource')}</span>}
   {error&&<span className="set-err" role="alert">{t(error)}</span>}
   {row?.erasing&&<span className="panel-row__d" role="status" id={`${id}-deleted`}>{t('addonDataDeleting')}</span>}
   {deleted&&!row?.erasing&&<span className="panel-row__d" role="status" id={`${id}-deleted`}>{t('addonDataDeleted')}</span>}
   {row?.removed&&<span className="panel-row__d" id={`${id}-kept`}>{t('addonRemovedKept')}</span>}
  </span>
  <span className="addon__acts" ref={acts}>
   {available&&(!standing.on&&!standing.waiting||standing.waiting&&failed)&&<button type="button" className="btn btn--primary btn--sm" id={`${id}-install`} {...whileSaving(pending)} onClick={()=>act(`${id}-install`,()=>installAddon(company,addon.key))}>{t('addonInstall')}</button>}
   {newer&&installOwner&&<button type="button" className="btn btn--primary btn--sm" id={`${id}-update`} aria-haspopup="dialog" onClick={openUpdates}>{t('addonUpdate')}</button>}
   {standing.on&&available&&(failed||bySource)&&<button type="button" className="btn btn--secondary btn--sm" id={`${id}-again`} disabled={!pending&&standing.working} {...whileSaving(pending)} onClick={()=>act(`${id}-again`,()=>updateAddon(company,addon.key))}>{t(failed?'tryAgain':'addonUpdate')}</button>}
   {(standing.on||standing.waiting)&&<button type="button" className="btn btn--secondary btn--sm" id={`${id}-remove`} {...(standing.on?{'aria-expanded':removing}:{})} {...whileSaving(pending)}
    onClick={()=>{ if(pending) return; if(standing.on) { setRemoving(value=>!value); setError(''); } else act(`${id}-remove`,()=>removeAddon(company,addon.key)); }}>{t('addonRemove')}</button>}
   {row?.removed&&!row.erasing&&<button type="button" className="btn btn--secondary btn--sm" id={`${id}-delete`} aria-expanded={deleting} {...whileSaving(pending)} onClick={()=>{ if(pending) return; setDeleting(value=>!value); setTyped(''); setError(''); }}>{t('addonDeleteData')}</button>}
  </span></li>
  {removing&&standing.on&&<li className="danger-confirm" role="group" aria-label={`${t('addonRemove')}: ${name}`}>
   <p>{t('addonRemoveAsk',name,companyName)}</p>
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setRemoving(false); document.getElementById(`${id}-remove`)?.focus(); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" id={`${id}-remove-go`} {...whileSaving(pending)}
     onClick={()=>act(`${id}-remove-go`,()=>removeAddon(company,addon.key),()=>setRemoving(false))}>{t('addonRemoveGo')}</button>
   </div>
  </li>}
  {deleting&&row?.removed&&!row.erasing&&<li className="danger-confirm addon__delete" role="group" aria-label={`${t('addonDeleteData')}: ${name}`}>
   <p>{t('addonDeleteDataHint')}</p>
   <label className="set-label" htmlFor={`${id}-confirm`}>{t('addonDeleteType',companyName)}</label>
   <input className="set-input" id={`${id}-confirm`} type="text" dir="auto" autoComplete="off" value={typed} onChange={event=>setTyped(event.target.value)}/>
   <div className="panel-form__row panel-form__row--end">
    <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ document.getElementById(`${id}-delete`)?.focus(); setDeleting(false); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" id={`${id}-delete-go`} disabled={!pending&&typed.trim()!==companyName.trim()} {...whileSaving(pending)}
     onClick={()=>act(`${id}-delete-go`,()=>deleteAddonData(company,addon.key,typed),()=>{ setDeleting(false); setTyped(''); setDeleted(true); })}>{t('addonDeleteGo')}</button>
   </div>
  </li>}
 </>;
}
