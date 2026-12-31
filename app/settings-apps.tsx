'use client';
import './apps.css';
import en from '@/lib/messages/apps.en.json';
import { AppsList, AppDetail, type AppsPlace } from './settings-apps-client';
import { useAppsReader } from './apps-sheet-open';
import { useAppsBusy, useCompanyApps } from './company-apps-read';
import { EditorsAndApi } from './settings-editors';

// Settings, Apps (#30): the apps the Company's Agents can use, and at ?app=<key> one app's page. Every Member who sees the
// section reads it; only the Owner gets the buttons, and the route checks the Owner again. The strings live in their own
// catalogue (apps.en.json). The list is read by the browser after the section is drawn, through the same
// store as the Connect apps sheet (#898, ADR 0030): it shows at once, and each app that is on reads "checking…" until its
// own test answers. "Editors and the API" stands under the list alone, not under each app's page (#4458).
export default function AppsSection({slug,company,owner,app,failed,engineApi}:{slug:string,company:string,owner:boolean,app?:string,failed:boolean,engineApi?:string|null}) {
 const text:Record<string,string>=en;
 const reader=useAppsReader(company); const items=useCompanyApps(reader,{shows:true,tests:true}); const busy=useAppsBusy(reader);
 const place:AppsPlace={kind:'address',slug};
 const item=items?.find(entry=>entry.key===app);
 // Keyed as the sheet's is: a token typed on one App's page is never in the field of the next one opened.
 if(item) return <div className="sov-apps"><AppDetail key={item.key} place={place} company={company} owner={owner} item={item} text={text} failed={failed}/></div>;
 return <div className="sov-apps"><AppsList place={place} company={company} owner={owner} items={items} busy={busy} text={text}/>
  {failed&&<p className="set-err" role="alert">{text.signInFailed}</p>}<EditorsAndApi engineApi={engineApi??null}/></div>;
}
