'use client';
import { readOrder } from '@/lib/read-order';
import './update-ready.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { Dialog, DialogContent, DialogTitle } from '@/components/paperclip/ui/dialog';
import { ShellIcon } from '@/components/shell-icon';
import { unseenEntries, updateKey, type WhatsNewEntry } from '@/lib/updates.mjs';
import { outcomeOf, running, turnOf, type InstallUpdateState } from '@/lib/update-progress.mjs';
import { CopyCommand } from './settings-backup-copy';
import InstallUpdate, { seenEvent, seenKey as resultSeenKey } from './install-update';
import UpdateProgress, { useInstallUpdate } from './update-progress';
import { toast } from './toast';
import { counted } from '@/lib/i18n.mjs';

type Entry=WhatsNewEntry;
type Update={version:string,date:string,entries:Entry[],addon?:string};
// Lines of a newer version shown by title; the rest are counted (#442: "Plus N more").
const shownLines=5;
const updateCommand='gtmworks update', backupCommand='gtmworks backup', statusCommand='gtmworks status';
// An update's turn shows as a toast this long, then leaves by itself (#3409).
const turnToastTime=8000;
// Kept in this browser for each person (#442, Decisions): the update they hid until a newer one, and the entries they saw.
export const hiddenKey=(person:string)=>`gtmworks.update.hidden:${person}`, seenKey=(person:string)=>`gtmworks.whatsNew.seen:${person}`;
// The nightly backup's failure this browser has opened the window on (#4493), by when it failed.
const backupSeenKey='gtmworks.backup.seen';
// What the server says of itself (#5766) this browser has opened the window on: since when its disk is nearly full, and
// when its updater last ran.
const hostSeenKey='gtmworks.host.seen';
const hostNews=(state:InstallUpdateState|null|undefined)=>[state?.disk?.since,state?.updaterStopped].filter(Boolean).join(' ');
// Settings › Add-ons opens the updates window from its own Update (#4535): the updates item, mounted once, hears it.
const openEvent='gtmworks:updates-open';
export const openUpdates=()=>{ window.dispatchEvent(new Event(openEvent)); };
const read=(key:string)=>{ try { return localStorage.getItem(key); } catch { return null; } };
const write=(key:string,value:string)=>{ try { localStorage.setItem(key,value); } catch { /* shown again next time */ } };
// Whether this browser keeps a record at all: one that keeps nothing is shown no What's new dot, rather than the same
// entries at every visit (#442).
const keeps=()=>{ try { localStorage.setItem('gtmworks.keeps','1'); localStorage.removeItem('gtmworks.keeps'); return true; } catch { return false; } };
const seenList=(person:string)=>{ try { const list=JSON.parse(read(seenKey(person))||'null'); return Array.isArray(list)?list as number[]:null; } catch { return null; } };

function Lines({entries,limit=shownLines}:{entries:Entry[],limit?:number}) {
 const {t}=useI18n();
 const rest=entries.length-limit;
 return <ul className="upd-lines">
  {entries.slice(0,limit).map(item=><li key={item.issue}><b>{item.en.title}</b> {item.en.body}</li>)}
  {!entries.length&&<li>{t('updateReadyFixes')}</li>}
  {rest>0&&<li className="upd-more">{t(...counted('updateReadyMore',rest))}</li>}
 </ul>;
}

function ago(date:string,locale:string) {
 const days=Math.round((Date.parse(date)-Date.now())/86400000);
 return new Intl.RelativeTimeFormat(locale,{numeric:'auto'}).format(Math.min(0,days),'day');
}

// The nightly backup that failed (#4493), until a full backup is made again: when, and how old the last good one is.
function BackupFailed({backup}:{backup:NonNullable<InstallUpdateState['backup']>}) {
 const {t,locale}=useI18n();
 const day=(at:string)=>new Intl.DateTimeFormat(locale,{dateStyle:'long',timeStyle:'short'}).format(new Date(at));
 return <section className="upd-sec" aria-labelledby="upd-backup">
  <h3 id="upd-backup" className="upd-sec__title">{t('backupFailedTitle')}</h3>
  <p className="upd-out">{t('backupFailedAt',day(backup.failedAt))} {backup.lastGoodAt?t('backupLastGood',day(backup.lastGoodAt)):t('backupNoneGood')}</p>
  <p className="upd-run">{t('backupFailedNext')}</p>
  <div className="upd-actions"><code className="upd-cmd" dir="ltr" translate="no">{backupCommand}</code><CopyCommand command={backupCommand}/></div>
 </section>;
}

// The server's disk with little room left, and its updater when it has not run for a day (#5766): each until it is so no more.
function Host({id,title,said,next}:{id:string,title:string,said:string,next:string}) {
 return <section className="upd-sec" aria-labelledby={id}>
  <h3 id={id} className="upd-sec__title">{title}</h3>
  <p className="upd-out">{said}</p>
  <p className="upd-run">{next}</p>
  <div className="upd-actions"><code className="upd-cmd" dir="ltr" translate="no">{statusCommand}</code><CopyCommand command={statusCommand}/></div>
 </section>;
}

// The Companies whose Agents still wait for the version the pages run (#4492), in one line: each takes it by itself, so
// nothing is asked of anyone.
const waitWords={working:'agentsWaitWorking',unread:'agentsWaitUnread',backup:'agentsWaitBackup',failed:'agentsWaitFailed'} as const;
function AgentsWaiting({agents}:{agents:NonNullable<InstallUpdateState['agents']>}) {
 const {t}=useI18n();
 return <p className="upd-out">{t('agentsWaiting')} {agents.map(({company,why},index)=><span key={index}>{index>0&&', '}<bdi>{company}</bdi> ({t(why in waitWords?waitWords[why as keyof typeof waitWords]:'agentsWaitUnread')})</span>)}.</p>;
}

// Why the newest version's pages did not go in while people and Agents work (#4495), in one line; nothing is asked of anyone,
// but for old tabs, which only their person can close.
const pagesWords={cutover:'pagesWaitCutover',engine:'pagesWaitEngine',services:'pagesWaitServices',plugin:'pagesWaitPlugin',slow:'pagesWaitSlow',unproven:'pagesWaitUnproven',
 memory:'pagesWaitMemory',disk:'pagesWaitDisk',busy:'pagesWaitBusy',unread:'pagesWaitUnread'} as const;
function PagesWaiting({why}:{why:string}) {
 const {t}=useI18n();
 return <p className="upd-out">{why==='open'?t('pagesHeldOpen'):why==='failed'?t('pagesHeldFailed')
  :<>{t('pagesWaiting')} {t(why in pagesWords?pagesWords[why as keyof typeof pagesWords]:'pagesWaitUnread')}.</>}</p>;
}

// What the window shows, fixed when it opens: the entries not seen until then, and the update's result not closed until
// then, so opening it (which records both as seen) does not take them away while it is open.
// `asked`: opened from Settings › Add-ons, where a hidden update shows too (#4535).
type Opened={fresh:Entry[],older:Entry[],ended:boolean,at:string|null,asked:boolean};

// The one place for updates (#442, #443, #3098, #3409; T3 Code's update notice), the install owner's alone (#917): an item
// at the foot of the rail (`rail`), on a phone at the foot of the drawer (#3701), with its dot, whenever there is something to say: a newer version waits, an update runs,
// the last one failed, the nightly backup failed (#4493), the server's disk is nearly full or its updater stopped (#5766), or What's new holds entries not seen yet; Agents that wait for the
// version that runs keep it with no dot (#4492); with nothing to say there is no item. Pressing it opens
// the updates window: What's new, then the update that runs or how the last one ended, then the newer version with Update
// now and the one command. Nothing opens by itself and nothing sits on the page: an update's start and its end are each a
// toast that leaves after 8 seconds, and pressing it opens the window. Anyone but the install owner sees none of it; a
// failed check shows nothing.
export default function UpdateReady({person,installOwner,rail=false}:{person:string,installOwner:boolean,rail?:boolean}) {
 const {t,locale}=useI18n();
 // The newer version found, and whether this person hid it until the next one: it then shows only in a window asked for.
 const [found,setFound]=useState<Update|null>(null);
 const [hidden,setHidden]=useState(false);
 const take=useCallback((next:Update|null|undefined)=>{ if(next) { setFound(next); setHidden(read(hiddenKey(person))===updateKey(next)); } },[person]);
 const [reads]=useState(readOrder); const [again]=useState(readOrder);
 const [shipped,setShipped]=useState<Entry[]>([]);
 const [fresh,setFresh]=useState<Entry[]>([]);
 const [opened,setOpened]=useState<Opened|null>(null);
 const [resultSeen,setResultSeen]=useState<string|null>(()=>read(resultSeenKey));
 const [backupSeen,setBackupSeen]=useState<string|null>(()=>read(backupSeenKey));
 const [hostSeen,setHostSeen]=useState<string|null>(()=>read(hostSeenKey));
 const {update:state,lost}=useInstallUpdate(installOwner);
 useEffect(()=>{
  if(!installOwner) return;
  return reads.ask(signal=>fetch('/api/update',{cache:'no-store',signal}).then(async response=>response.ok?await response.json() as {joined?:string,update?:Update|null,shipped?:Entry[]}:null),body=>{
   take(body.update);
   // What's new as this build ships it, read by the server from its files (#1231): what this person has not seen yet.
   const list=Array.isArray(body.shipped)?body.shipped:[];
   setShipped(list);
   const unseen=keeps()?unseenEntries(list,seenList(person),body.joined):[];
   // A browser with no record yet records what it is not shown, so entries shipped later are the ones it shows.
   if(keeps()&&seenList(person)===null) write(seenKey(person),JSON.stringify(list.filter(item=>!unseen.includes(item)).map(item=>item.issue)));
   setFresh(unseen);
  });
 },[person,installOwner,take,reads]);
 useEffect(()=>{
  const closed=()=>setResultSeen(read(resultSeenKey));
  window.addEventListener(seenEvent,closed);
  return ()=>window.removeEventListener(seenEvent,closed);
 },[]);
 // A result shown is seen: its dot goes, and Update now may be asked again (app/install-update.tsx).
 const seeResult=(shown:InstallUpdateState|null|undefined)=>{
  if(!shown||!outcomeOf(shown)) return;
  write(resultSeenKey,shown.changedAt); setResultSeen(shown.changedAt); window.dispatchEvent(new Event(seenEvent));
 };
 const openWindow=(asked=false)=>{
  // A failure stays shown until a later attempt; any other result, until it was seen once.
  const unseen=!!state&&!!outcomeOf(state)&&(resultSeen!==state.changedAt||state.state==='failed');
  setOpened({fresh,older:shipped.filter(item=>!fresh.includes(item)),ended:unseen,at:state?.changedAt??null,asked});
  // Opening it is seeing it: the entries, and how the last update ended, so their dot goes.
  if(shipped.length) write(seenKey(person),JSON.stringify(shipped.map(item=>item.issue)));
  setFresh([]);
  seeResult(state);
  if(state?.backup) { write(backupSeenKey,state.backup.failedAt); setBackupSeen(state.backup.failedAt); }
  if(hostNews(state)) { write(hostSeenKey,hostNews(state)); setHostSeen(hostNews(state)); }
 };
 const outcome=state?outcomeOf(state):null;
 // The window shows how an update ended when it had not been seen as the window opened, or ended while it was open.
 const ended=!!opened&&!!state&&!!outcome&&(opened.ended||state.changedAt!==opened.at);
 // An update that ended while the window was open was seen there.
 const closeWindow=()=>{ if(ended) seeResult(state); setOpened(null); };
 // The toast of an update's turn (#3409): when one starts and when it ends, never stacked (a later one replaces it).
 const followed=useRef<InstallUpdateState|null|undefined>(undefined);
 // The toast's action opens the window as it is drawn when pressed.
 const opener=useRef(openWindow);
 useEffect(()=>{ opener.current=openWindow; });
 // Asked for by the Add-ons page: an update this page's own check missed is read again first, as that page has found one.
 const asker=useRef(async()=>{});
 useEffect(()=>{ asker.current=async()=>{
  if(!found) take((await again.take(()=>fetch('/api/update',{cache:'no-store'}).then(async response=>response.ok?await response.json() as {update?:Update|null}:null)))?.answer?.update);
  opener.current(true);
 }; });
 useEffect(()=>{
  if(!installOwner) return;
  const open=()=>void asker.current();
  window.addEventListener(openEvent,open);
  return ()=>window.removeEventListener(openEvent,open);
 },[installOwner]);
 useEffect(()=>{
  const before=followed.current; followed.current=state;
  if(!state||!installOwner) return;
  const turn=turnOf(before,state);
  if(!turn) return;
  const text=turn==='started'?t('updateToastStarted'):turn==='updated'?t('updateToastUpdated'):turn==='current'?t('updateIsNewest'):t('updateToastFailed');
  toast(text,{icon:turn==='failed'?'alert':turn==='started'?'download':'check',time:turnToastTime,action:{label:t('updateToastOpen'),run:()=>opener.current()}});
 },[state,installOwner,t]);
 if(!installOwner) return null;
 const failed=!!state&&state.state==='failed'&&resultSeen!==state.changedAt;
 // An update that did not finish (#3411) waits for the updater or for Update now, newer version or not: the item stays,
 // its outcome stays in the window with Update now, and its dot goes once the window was opened.
 const unfinished=!!state&&state.state==='failed'&&state.reason==='unfinished';
 const runs=!!state&&running(state.state);
 // A nightly backup that failed (#4493) stays in the window until a full one is made; its dot goes once it was opened.
 const backup=state?.backup??null, backupNew=!!backup&&backup.failedAt!==backupSeen;
 // So does what the server says of itself (#5766).
 const disk=state?.disk??null, stopped=state?.updaterStopped??null, host=!!disk||!!stopped, hostNew=host&&hostNews(state)!==hostSeen;
 const hostTitle=disk?t('diskLowTitle'):t('updaterStoppedTitle');
 // Agents that wait keep the item, with no dot: they need nobody (#4492).
 const agents=state?.agents?.length?state.agents:null;
 // So does why the newest version's pages wait (#4495).
 const pages=state?.pages??null;
 const offered=hidden?null:found, update=opened?.asked?found:offered;
 const something=!!offered||runs||failed||hostNew||backupNew||fresh.length>0;
 const label=runs?(state.state==='requested'?t('updateWaitingTitle'):t('updatingTitle')):failed||unfinished?t('updateFailedTitle')
  :hostNew?hostTitle:backupNew?t('backupFailedTitle'):offered?t('updateReady'):host&&!fresh.length?hostTitle:backup&&!fresh.length?t('backupFailedTitle'):(agents||pages)&&!fresh.length?t('updatesTitle'):t('whatsNew');
 const hide=()=>{ if(update) write(hiddenKey(person),updateKey(update)); closeWindow(); setHidden(true); };
 const shownEnded=ended||unfinished;
 const progress=!!state&&!!opened&&(running(state.state)||shownEnded);
 return <>
  {/* In the rail its words are its name and title, its icon and dot what shows (the rail's items are a word or none). */}
  {(something||unfinished||host||backup||agents||pages)&&(rail?<button type="button" className="rail-item rail-update" aria-haspopup="dialog" title={label} onClick={()=>openWindow()}>
   <span className="rail-well"><ShellIcon name="download"/>{something&&<span className="sb-update__dot rail-update__dot"/>}</span>
   <span className="sr-only">{label}{something&&<> {t('updateDotNew')}</>}</span></button>
  :<button type="button" className="sb-item sb-update" aria-haspopup="dialog" onClick={()=>openWindow()}>
   <ShellIcon name="download"/><span className="od-fill">{label}</span>
   {something&&<span className="sb-update__dot"><span className="sr-only"> {t('updateDotNew')}</span></span>}</button>)}
  {opened&&<Dialog open onOpenChange={next=>{ if(!next) closeWindow(); }}>
   <DialogContent showCloseButton={false} aria-describedby={undefined} className="gw modal modal--upd">
    <header className="modal__head">
     <div className="modal__titles"><DialogTitle className="modal__title">{t('updatesTitle')}</DialogTitle></div>
     <button type="button" className="circle-btn" aria-label={t('close')} onClick={closeWindow}><ShellIcon name="x"/></button>
    </header>
    <div className="upd-body">
     {/* What's new first: every entry not seen until now, then the earlier ones counted, as Settings › About words it. */}
     {opened.fresh.length>0&&<section className="upd-sec" aria-labelledby="upd-new">
      <h3 id="upd-new" className="upd-sec__title">{t('whatsNew')}</h3>
      <Lines entries={opened.fresh} limit={opened.fresh.length}/>
      {opened.older.length>0&&<details className="upd-older"><summary>{t(...counted('aboutWhatsNewOlder',opened.older.length))}</summary>
       <ul className="upd-lines">{opened.older.map(item=><li key={item.issue}><b>{item.en.title}</b> {item.en.body}</li>)}</ul></details>}
     </section>}
     {/* The update that runs, or how the last one ended (#3098). */}
     {progress&&<UpdateProgress update={state} lost={lost} ended={shownEnded}/>}
     {disk&&<Host id="upd-disk" title={t('diskLowTitle')} said={t('diskLowLeft',new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(disk.freeMb/1024))} next={t('diskLowNext')}/>}
     {stopped&&<Host id="upd-updater" title={t('updaterStoppedTitle')} said={t('updaterStoppedAt',new Intl.DateTimeFormat(locale,{dateStyle:'long',timeStyle:'short'}).format(new Date(stopped)))} next={t('updaterStoppedNext')}/>}
     {backup&&<BackupFailed backup={backup}/>}
     {agents&&<AgentsWaiting agents={agents}/>}
     {pages&&<PagesWaiting why={pages}/>}
     {/* Update now finishes an update that did not finish, with no newer version offered too (#3411). */}
     {!update&&unfinished&&<InstallUpdate initial={state}/>}
     {/* A newer version: what it brings, the one command, and Update now while the install owner leaves it on (#443). */}
     {update&&<section className="upd-sec" aria-labelledby="upd-ready">
      <h3 id="upd-ready" className="upd-sec__title">{t('updateReady')}</h3>
      <p className="upd-out">{t('updateReadyOut',update.version,ago(update.date,locale))}</p>
      <Lines entries={update.entries}/>
      <p className="upd-run">{t('updateReadyRun')}</p>
      <div className="upd-actions"><code className="upd-cmd" dir="ltr" translate="no">{updateCommand}</code><CopyCommand command={updateCommand}/></div>
      <InstallUpdate initial={state}/>
     </section>}
     {!update&&!progress&&!host&&!backup&&!agents&&!pages&&!opened.fresh.length&&<p className="upd-run">{t('updateNothingNew')}</p>}
    </div>
    {(offered||ended&&outcome?.kind==='updated')&&<footer className="modal__foot upd-foot">
     {offered&&<button type="button" className="btn btn--secondary" onClick={hide}>{t('updateReadyHide')}</button>}
     {ended&&outcome?.kind==='updated'&&<button type="button" className="btn btn--primary" onClick={()=>{ closeWindow(); location.reload(); }}>{t('updateReload')}</button>}
    </footer>}
   </DialogContent>
  </Dialog>}
 </>;
}
