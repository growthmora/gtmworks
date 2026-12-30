'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { leave } from '@/lib/motion';
import { AppsList, AppDetail, type AppsPlace } from './settings-apps-client';
import { appsTally } from '@/lib/app-catalogue.mjs';
import { readApps, useAppsBusy, useCompanyApps, useHeldApps, useSignedIn } from './company-apps-read';
import en from '@/lib/messages/apps.en.json';
import './sheet.css';
import './settings.css';
import './apps.css';
import { AppsContext, AppsSheetShown, useAppsCompany, useAppsReader, useAppsSheet, type Apps } from './apps-sheet-open';

// Connect apps (#201; design-reference: openApps, renderApps, renderAppsBtn, the open-apps, apps-close, app-open and
// apps-back cases, closeDlg): the apps Settings, Apps holds, drawn by the same components in a sheet docked at the
// inline end over whatever page is open. The sidebar's button and the account menu open it; one app's page opens inside
// it with no change of address. Every Member reads it; only the Owner gets the buttons, and a Viewer sees no count (#3995).
type Sheet={phase:'closed'}|{phase:'open'|'closing',view:string|null,opener:HTMLElement|null,agent?:string,after?:string};
// The Company and how to open its sheet, the same object for the whole visit: the provider wraps the whole page, and a
// new value arriving while a part of the page still streams in would make React draw that part again in the browser
// beside its hidden streamed copy (#172), a Conversation's transcript among them. The apps reach the count through
// their store (app/company-apps-read.ts).

// sheetOut in sheet.css.
const leaveMs=190;

// The apps are read by the browser when the sheet opens (app/company-apps-read.ts), again each time it does, and after an
// app is connected or disconnected; the last good read stays shown meanwhile. A closed sheet reads nothing.
export function AppsSheetProvider({company,slug,person,owner,children}:{company:string,slug?:string,person:string,owner:boolean,children:ReactNode}) {
 const text:Record<string,string>=en;
 const router=useRouter();
 useSignedIn(person);
 const [sheet,setSheet]=useState<Sheet>({phase:'closed'});
 const reader={company,person};
 const items=useHeldApps(reader); const busy=useAppsBusy(reader);
 const box=useRef<HTMLDialogElement>(null); const stopLeaving=useRef(()=>{});
 // Where the keyboard goes once the sheet has drawn the view it moved to; after back, the app's button keeps it.
 const focusNext=useRef<string|null>(null); const kept=useRef<string|null>(null);
 const show=(opener:HTMLElement|null,app?:string,agent?:string,after?:string)=>{ void readApps({company,person},{now:true,tests:true}); focusNext.current=app?'apps-back':'apps-q'; kept.current=null; setSheet({phase:'open',view:app??null,opener,agent,...(after?{after}:{})}); };
 const close=()=>{
  const dialog=box.current; if(!dialog?.open||sheet.phase!=='open') return;
  stopLeaving.current=leave(leaveMs,()=>setSheet(now=>now.phase==='open'?{...now,phase:'closing'}:now),()=>dialog.close());
 };
 // However it closed, the keyboard goes back to what opened it, or to the sidebar's button when that is gone or hidden.
 const closed=()=>{
  stopLeaving.current();
  const before=sheet.phase==='closed'?null:sheet;
  const opener=before?.opener;
  setSheet({phase:'closed'});
  (opener?.isConnected&&opener.offsetParent?opener:document.getElementById('btn-apps'))?.focus();
  if(before?.after) router.replace(before.after);
 };
 const place:AppsPlace={kind:'sheet',slug,close,
  // The Agent the sheet was opened for stays while the person moves between its Apps (#2704): an App opened from the
  // list, or the own-tool form, starts with that Agent ticked.
  open:key=>{ focusNext.current='apps-back'; kept.current=null; setSheet(now=>now.phase==='open'?{...now,view:key}:now); },
  back:from=>{ focusNext.current=kept.current=`app-btn-${from}`; setSheet(now=>now.phase==='open'?{...now,view:null}:now); }};
 useLayoutEffect(()=>{ if(sheet.phase==='open'&&box.current&&!box.current.open) box.current.showModal(); },[sheet.phase]);
 useLayoutEffect(()=>{
  const id=focusNext.current;
  if(id) { focusNext.current=null; (document.getElementById(id)??document.getElementById('apps-q'))?.focus(); }
 });
 // A refresh after a disconnect moves the app to the other group, which draws its button anew.
 useLayoutEffect(()=>{ if(kept.current&&box.current?.open&&!box.current.contains(document.activeElement)) document.getElementById(kept.current)?.focus(); },[items]);
 useEffect(()=>()=>stopLeaving.current(),[]);
 const item=sheet.phase!=='closed'&&sheet.view?items?.find(entry=>entry.key===sheet.view):undefined;
 const opening=useRef(show); useLayoutEffect(()=>{ opening.current=show; });
 const value=useMemo<Apps>(()=>({company,person,slug,owner,open:(opener,app,agent,after)=>opening.current(opener,app,agent,after)}),[company,person,slug,owner]);
 return <AppsContext.Provider value={value}>
  <AppsSheetShown.Provider value={sheet.phase!=='closed'}>{children}</AppsSheetShown.Provider>
  {/* Drawn only while open or leaving, so a page with the sheet closed holds no dialog. It sits beside the frame, as the
   reference's dialog#apps does, so it carries the shell's tokens (.gw) itself. */}
  {sheet.phase!=='closed'&&<div className="gw" style={{display:'contents'}}><AppsRead company={company} person={person}/><dialog ref={box} className={`sheet apps-sheet${sheet.phase==='closing'?' is-closing':''}`} id="apps" aria-labelledby="apps-title"
   onCancel={event=>{ if(event.cancelable) { event.preventDefault(); close(); } }} onClose={closed} onClick={event=>{ if(event.target===event.currentTarget) close(); }}>
   <div className="apps-inner">{item
    ?<AppDetail key={item.key} place={place} company={company} owner={owner} item={item} text={text} failed={false} agent={sheet.agent}/>
    :<AppsList place={place} company={company} owner={owner} items={items} busy={busy} text={text}/>}</div>
  </dialog></div>}
 </AppsContext.Provider>;
}

// The open sheet shows the list and each app's state, so it reads them at once (#3228), each app tested (#3892), and again
// for a tab come back to.
function AppsRead(reader:{company:string,person:string}) { useCompanyApps(reader,{shows:true,tests:true}); return null; }

// "N connected", counting only the apps connected (#1362), once the apps are read, with the apps waiting for a sign-in
// and those needing attention told after it in a few words; left out when the Engine could not be read. While an app is
// still being checked the number is not final, so it is left out and the rest is still told (#2513), as in the "+" menu
// and the Connect apps list's chip. The menu it is in reads the apps as it opens, without asking for a test (#3892), the
// list the web process kept first; pointing at the menu's button asks already (app/shell-rail.tsx).
function AppsCount({company,className}:{company:string,className:string}) {
 return <Count company={company} className={className}/>;
}
function Count({company,className}:{company:string,className:string}) {
 const items=useCompanyApps(useAppsReader(company),{tests:false});
 if(!items) return null;
 const tally=appsTally(items);
 const words:Record<string,string>=en;
 const beside=[tally.waiting>0&&words.countWaitingShort.replace('{0}',String(tally.waiting)),tally.attention>0&&words.countAttentionShort.replace('{0}',String(tally.attention))].filter(Boolean);
 const connected=tally.checking>0?[]:[`${tally.connected} ${words.connected}`];
 return connected.length+beside.length?<span className={className}>{[...connected,...beside].join(' · ')}</span>:null;
}

// What opens the sheet, for the account menu; null where the Shell drew no sheet.
// Connect apps, an item of the rail's More menu (#3701; design-reference: #btn-apps, renderAppsBtn), with what is
// connected beside it. `before` closes the menu first, and the sheet gives the focus back to `opener` (the menu's button),
// since the item goes with the menu.
export function AppsButton({id='btn-apps',before,opener,showCount=true}:{id?:string,before?:()=>void,opener?:()=>HTMLElement|null,showCount?:boolean}) {
 const open=useAppsSheet(); const company=useAppsCompany(); const {t}=useI18n();
 return <button type="button" className="menu__item sb-apps" role="menuitem" id={id} aria-haspopup="dialog" onClick={event=>{ const back=opener?opener():event.currentTarget; before?.(); open?.(back); }}>
  <ShellIcon name="plug"/><span className="menu__t">{t('shellConnectApps')}</span>{showCount&&company&&<AppsCount company={company} className="sb-apps__n num"/>}</button>;
}
