'use client';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import type { Press, SavedFigure, WaitingVersion } from '@/lib/engine/figures.mjs';
import type { CompanyFigures } from '@/lib/numbers-figures.mjs';
import { AgentsOlder } from '@/app/agents-older';
import { whileSaving } from '@/app/while-saving';
import { ShellIcon } from '@/components/shell-icon';
import { browserZone } from '@/lib/time-zone.mjs';
import { FeedWhen } from '../log/log-client';
import { ask, type AppRead } from './app-read';
import { CheckedBy, FigureChart, Windows } from './saved-parts';
import { agentName, amount, dayOf, daysLeft, doubtLine, pressedBy, whyUnread } from './saved-words';
import { press, Targets, told, type TargetsOfPage } from './target';
import { dateRange } from './tile';

// The Company's Saved figures on Numbers (#5940, ADR 0102 item 1): each with its value now, its source, what it counts and leaves out, its
// Target, its windows before and who stands behind it. One that waits, or a correction that does, shows what an Administrator decides
// on. They are money as the page's other figures are, so Administrators and Managers alone are drawn them, and the route answers nobody
// else.
type Page=NonNullable<TargetsOfPage>;

export function SavedFigures({company,page,read}:{company:string,page:TargetsOfPage,read:AppRead<CompanyFigures>}) {
 const {t}=useI18n(); const state=read.read?.state;
 return <section className="panel" aria-labelledby="h-saved" aria-busy={read.reading}><div className="panel__h"><h2 id="h-saved">{t('numbersSavedTitle')}</h2></div>
  {page?page.figures.figures.length?<div className="figs">{page.figures.figures.map(one=><Card key={one.key} figure={one} page={page}/>)}</div>:<p className="figs__none">{t('numbersSavedNone')}</p>
   :state==='older'?<AgentsOlder company={company} onUpdated={()=>read.again(false)}/>
   :state==='unread'?<p className="figs__none" role="alert">{t('numbersSavedUnread')} <button type="button" className="link-btn" disabled={read.reading} onClick={()=>read.again(false)}>{t('tryAgain')}</button></p>
   :<div className="sk figs__wait"><span className="sr-only">{t('numbersReading')}</span></div>}</section>;
}

function Card({figure,page}:{figure:SavedFigure,page:Page}) {
 const {t,locale}=useI18n(); const id=useId(); const [reading,setReading]=useState(false); const [ending,setEnding]=useState(false);
 const {value,in_use:used,waiting,window,unit}=figure, now=value?.state==='read'?value.values[0]:null, {figures}=page;
 const readAgain=async()=>{ setReading(true); await ask(`/api/numbers/figures?company=${page.company}&fresh=${figure.key}&tz=${encodeURIComponent(browserZone()??'')}`); setReading(false); page.again(); };
 return <article className="fig" aria-labelledby={id} data-figure={figure.key} aria-busy={reading}>
  <header className="fig__h"><h3 id={id}><bdi>{figure.name}</bdi></h3>{figure.doubts.length>0&&<span className="fig__mark"><ShellIcon name="alert"/>{t('numbersSavedDoubtful')}</span>}</header>
  {used&&value&&<><p className={`kpi__val num${now?'':' kpi__val--none'}`} aria-label={now?undefined:t('unavailable')}>{now?<bdi>{amount(now.value,now.unit,locale)}</bdi>:'—'}</p>
   {value.state==='unread'&&<p className="fig__why" role="alert">{t('numbersSavedNotReadSince',value.began?when(value.began,locale):t('unavailable'),whyUnread(value,used.app,agentName(figures,used.reader,t),t))}</p>}
   <p className="fig__line">{t(window.kind==='week'?'numbersSavedWeek':'numbersSavedMonth')} · {dateRange(window,locale)} · {daysLeft(window.days_left,t)}</p>
   <p className="fig__line"><bdi>{figure.source}</bdi>{value.state==='read'&&<> · {t('numbersReadAt')} <FeedWhen value={value.at} className="kpi__when"/></>}</p>
   <p className="fig__sentence" dir="auto">{figure.sentence}</p>
   {used.leaves_out&&<p className="fig__line"><bdi>{value.state==='read'&&value.left_out?t('numbersSavedLeavesOutCount',amount(value.left_out,null,locale),used.leaves_out.words):t('numbersSavedLeavesOut',used.leaves_out.words)}</bdi></p>}
   {figure.doubts.map(one=><div key={one.by} className="fig__doubt"><p>{doubtLine(one,figures,unit,t,locale)} <q dir="auto">{one.words}</q></p>{one.holds&&figure.targets.some(target=>target.target)&&<p>{t('numbersSavedDoubtHolds')}</p>}</div>)}
   <Targets figure={figure} name={figure.name} page={page} value={false}/>
   <FigureChart figure={figure}/>
   <How figure={figure} page={page}/>
   <span className="kpi__acts"><button type="button" className="link-btn" disabled={reading} onClick={()=>void readAgain()}>{t('numbersReadAgain')}</button>
    {page.owner&&<button type="button" className="link-btn" aria-haspopup="dialog" onClick={()=>setEnding(true)}>{t('numbersSavedSwitchOff')}</button>}</span>
   {ending&&<Confirm page={page} title={t('numbersSavedSwitchOffTitle',figure.name)} text={t('numbersSavedSwitchOffText')} yes={t('numbersSavedSwitchOff')} act={{do:'take_off',key:figure.key,version:used.version}} closed={()=>setEnding(false)}/>}</>}
  {waiting&&<Waiting figure={figure} waiting={waiting} page={page}/>}
 </article>;
}
const when=(at:string,locale:string)=>new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).format(new Date(at));

/** The question whole, and who stands behind it. */
function How({figure,page:{figures}}:{figure:SavedFigure,page:Page}) {
 const {t,locale}=useI18n(); const version=figure.in_use; if(!version) return null;
 const by=pressedBy(figures,version.press,t), at=version.press&&figures.presses[version.press]?.at;
 return <details className="fig__how"><summary>{t('numbersSavedHow')}</summary><dl>
  <dt>{t('numbersSavedQuestion')}</dt><dd><code dir="ltr">{JSON.stringify(version.question)}</code></dd>
  {version.path&&<><dt>{t('numbersSavedPath')}</dt><dd><code dir="ltr">{version.path.join(' › ')}</code></dd></>}
  <dt>{t('numbersSavedReader')}</dt><dd><bdi>{t('numbersSavedSignIn',agentName(figures,version.reader,t))}</bdi></dd>
  <dt>{t('numbersSavedLooksAfter')}</dt><dd><bdi>{agentName(figures,figure.looks_after,t)}</bdi></dd>
  <dt>{t('numbersSavedProposed')}</dt><dd><bdi>{agentName(figures,version.by,t)}</bdi></dd>
  {by&&<><dt>{t('numbersSavedSwitchedOn')}</dt><dd><bdi>{at?t('numbersSavedOn',by,when(at,locale)):by}</bdi></dd></>}
  {version.placed_on&&<><dt>{t('numbersSavedMeaning')}</dt><dd>{dayOf(version.placed_on,locale)}</dd></>}
  <dt>{t('numbersSavedVersion')}</dt><dd>{version.version}</dd></dl>
  <CheckedBy version={version} unit={figure.unit} figures={figures}/></details>;
}

/** A figure or a correction that waits: what it counts, its last eight windows, who checked it, and an Administrator's press. */
function Waiting({figure,waiting,page}:{figure:SavedFigure,waiting:WaitingVersion,page:Page}) {
 const {t,locale}=useI18n(); const [saving,setSaving]=useState(false); const [ending,setEnding]=useState(false);
 const fix=!!figure.in_use, wants=waiting.wants&&t(({unchecked:'numbersSavedWantsUnchecked',doubted:'numbersSavedWantsDoubted',second:'numbersSavedWantsSecond'} as const)[waiting.wants]);
 const use=async()=>{ setSaving(true); const said=await press(page.company,{do:fix?'put_in_place':'switch_on',key:figure.key,version:waiting.version}); setSaving(false); told(said,t); if(said.state!=='unread') page.again(); };
 return <section className="fig__waits" aria-label={t(fix?'numbersSavedWaitsFix':'numbersSavedWaits')}><p className="fig__waits-h"><ShellIcon name="clock"/>{t(fix?'numbersSavedWaitsFix':'numbersSavedWaits')}</p>
  <p className="fig__sentence" dir="auto">{waiting.sentence}</p>
  {waiting.why&&<p className="fig__line">{t('numbersSavedWaitsWhy',agentName(page.figures,waiting.by,t))}<q dir="auto">{waiting.why}</q></p>}
  <p className="fig__line"><bdi>{waiting.app} · {waiting.tool}</bdi> · {t('numbersSavedProposed')} <bdi>{agentName(page.figures,waiting.by,t)}</bdi></p>
  {waiting.leaves_out&&<p className="fig__line"><bdi>{t('numbersSavedLeavesOut',waiting.leaves_out.words)}</bdi></p>}
  <div className="chart-table"><Windows rows={waiting.windows} unit={figure.unit}/></div>
  <CheckedBy version={waiting} unit={figure.unit} figures={page.figures}/>
  {waiting.doubts.map(one=><p key={one.by} className="fig__doubt">{doubtLine(one,page.figures,figure.unit,t,locale)} <q dir="auto">{one.words}</q></p>)}
  <details className="fig__how"><summary>{t('numbersSavedHow')}</summary><code dir="ltr">{JSON.stringify(waiting.question)}</code></details>
  {wants?<p className="fig__why">{wants}</p>:!page.owner&&<p className="fig__line">{t('numbersSavedAdmin')}</p>}
  {page.owner&&<div className="fig__press">{!waiting.wants&&<button type="button" className="btn btn--primary btn--sm" {...whileSaving(saving)} onClick={()=>{ if(!saving) void use(); }}>{t(fix?'numbersSavedPutInPlace':'numbersSavedSwitchOn')}</button>}
   <button type="button" className="btn btn--secondary btn--sm" aria-haspopup="dialog" onClick={()=>setEnding(true)}>{t('numbersSavedDecline')}</button></div>}
  {ending&&<Confirm page={page} title={t('numbersSavedDeclineTitle',figure.name)} text={t(fix?'numbersSavedDeclineFixText':'numbersSavedDeclineText')} yes={t('numbersSavedDecline')} act={{do:'take_off',key:figure.key,version:waiting.version}} closed={()=>setEnding(false)}/>}
 </section>;
}

/** What cannot be had back by another press is asked once more. */
function Confirm({page,title,text,yes,act,closed}:{page:Page,title:string,text:string,yes:string,act:Press,closed:()=>void}) {
 const {t}=useI18n(); const id=useId(); const box=useRef<HTMLDialogElement>(null); const [saving,setSaving]=useState(false);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const go=async()=>{ setSaving(true); const said=await press(page.company,act); told(said,t); if(said.state==='unread') { setSaving(false); return; } page.again(); box.current?.close(); };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg" aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`} onClose={closed}><div className="modal__inner">
  <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}><bdi>{title}</bdi></h2></div><button type="button" className="ibtn" aria-label={t('close')} onClick={()=>box.current?.close()}><ShellIcon name="x"/></button></header>
  <div className="modal__body"><p id={`${id}-text`}>{text}</p></div>
  <footer className="modal__foot modal__foot--end"><button type="button" className="btn btn--secondary" onClick={()=>box.current?.close()}>{t('cancel')}</button>
   <button type="button" className="btn btn--danger" {...whileSaving(saving)} onClick={()=>{ if(!saving) void go(); }}>{yes}</button></footer></div></dialog>;
}
