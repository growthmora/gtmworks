'use client';
import { useState, useTransition } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { overlayHref } from '@/lib/settings-overlay.mjs';
import { saveTheme } from './theme-actions';
import { saveLanguage } from './language-actions';
import AccountChoicesView from './account-choices-view';
import YourVoice from './settings-your-voice';
import { saveVoicePreferences } from './voice-preferences-actions';
import type { VoicePreferences } from '@/lib/voice-preferences.mjs';
import { setAgentVisible } from './agent-visibility-actions';
import { makeInviteLink, cancelInviteLink } from './invite-link-actions';
import { makePasswordLink } from './password-link-actions';
import { addMemberFromCompany } from './add-member-actions';
import { changeMember } from './member-actions';
import { InviteLinkSection } from './invite-link-section';
import { AddMemberSection } from './add-member-section';
import { TeamTable, PendingLinks, type ChangeMember, type TeamAgent, type TeamCandidate, type TeamEndedInvitation, type TeamLink, type TeamMember } from './team-table';
import { toast } from './toast';
import { useRedrawnSave, useSettingsRedraw } from './settings-redraw';

// "Your account": the look and the interface language, each saved as soon as it is chosen (account-choices-view.tsx), and
// drawn by the page in place once kept (#3121).
export function AccountChoices({theme}:{theme:string}) {
 return <AccountChoicesView theme={theme} saveTheme={useRedrawnSave(saveTheme)} saveLanguage={useRedrawnSave(saveLanguage)}/>;
}

// Your voice (settings-your-voice.tsx), its saves drawn by the page in place once kept, so a section kept from before is
// not shown as it was (#3121). `asked` is when this drawing was read on the server (#3160): a read drawn after the last
// kept save is the one that may replace the choices.
export function OwnVoice({preferences,asked}:{preferences:VoicePreferences,asked:number}) {
 return <YourVoice preferences={preferences} asked={asked} save={useRedrawnSave(saveVoicePreferences)}/>;
}

type Agent={id:string,name:string,is_default:boolean};
async function manage(company:string,agent:string) {
 try {
  const response=await fetch('/api/hermes-agents',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent})});
  if(response.ok) return '';
  return ((await response.json()) as {error?:string}).error||'hermesAgentFailed';
 } catch { return 'hermesAgentFailed'; }
}

// The danger zone's delete (reference: settingsHTML danger): the name typed again confirms it. It removes the Agent
// from this company only; the main Agent cannot be removed here.
export function DeleteAgent({company,slug,agent}:{company:string,slug:string,agent:Agent}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [open,setOpen]=useState(false); const [typed,setTyped]=useState('');
 const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 return <>
  <li className="panel-row"><span className="panel-row__text"><span className="panel-row__t">{t('settingsDelete',agent.name)}</span><span className="panel-row__d">{t('settingsDeleteD')}</span></span>
   <button type="button" className="btn btn--secondary btn--sm" id="danger-delete" aria-expanded={open} onClick={()=>{setOpen(value=>!value);setTyped('');setError('');}}>{t('settingsDeleteButton')}</button></li>
  {open&&<li className="danger-confirm" role="group" aria-label={t('settingsDelete',agent.name)}>
   <p>{t('settingsDeleteConfirm',agent.name)}</p>
   <label className="set-label" htmlFor="del-confirm">{t('settingsDeleteType',agent.name)}</label>
   <input className="set-input" id="del-confirm" type="text" dir="auto" autoComplete="off" value={typed} onChange={event=>setTyped(event.target.value)}/>
   {error&&<p className="set-err" role="alert">{t(error)}</p>}
   <div className="panel-form__row panel-form__row--end"><button type="button" className="btn btn--secondary btn--sm" onClick={()=>setOpen(false)}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" id="del-go" disabled={pending||typed.trim()!==agent.name.trim()} onClick={()=>startTransition(async()=>{ const failure=await manage(company,agent.id); setError(failure); if(!failure) redraw.to(overlayHref(slug,'agents')); })}>{t('settingsDeleteGo')}</button></div>
  </li>}
 </>;
}


// The company name (reference: settings Company, name field) for the Owner. The server checks the Owner again
// (/api/company-name, rename_company), so the field is only a convenience.
export function CompanyName({company,name}:{company:string,name:string}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const [value,setValue]=useState(name); const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 const save=()=>startTransition(async()=>{
  try {
   const response=await fetch('/api/company-name',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,name:value})});
   const body=await response.json() as {name?:string,error?:string};
   if(!response.ok) { setError(body.error||'companyNameInvalid'); return; }
   const renamed=body.name||value;
   setValue(renamed); setError(''); toast(t('settingsCompanyRenamed',renamed)); redraw.inPlace();
  } catch { setError('companyNameInvalid'); }
 });
 const trimmed=value.trim();
 return <form className="co-name-form" onSubmit={event=>{event.preventDefault(); save();}}>
  <div className="co-name"><input className="set-input" id="co-name" name="name" type="text" dir="auto" maxLength={80} required autoComplete="organization" aria-describedby={error?'co-name-status':undefined} value={value} onChange={event=>{setValue(event.target.value); setError('');}}/>
   <button type="submit" className="btn btn--primary btn--sm" disabled={pending||!trimmed||trimmed===name.trim()}>{t('save')}</button></div>
  {error&&<p id="co-name-status" className="set-err" role="alert">{t(error)}</p>}
 </form>;
}

// "Make an invite link" (#950) for a Company worked alone, its make bound to the Administrator's server action. The page
// reads the section again after a successful make, so the new link joins the pending list above it at once (#951).
export function InviteLink({company,agents}:{company:string,agents:TeamAgent[]}) {
 const redraw=useSettingsRedraw();
 const make=async(label:string,role:string,chosen:string[])=>{
  const answer=await makeInviteLink(company,label,role,chosen);
  if(answer.link) redraw.inPlace();
  return answer;
 };
 return <InviteLinkSection company={company} agents={agents.filter(agent=>!agent.is_default)} make={make}/>;
}

// The pending Invite links of a Company worked alone (#951), cancelled through the Administrator's action; the page reads
// the section again after a cancel, or after a press on a link already used or ended (#3401), so the row leaves at once.
export function PendingInviteLinks({company,links}:{company:string,links:TeamLink[]}) {
 const redraw=useSettingsRedraw();
 const cancelLink=async(link:string)=>{
  const answer=await cancelInviteLink(company,link);
  if(!('error' in answer)) redraw.inPlace();
  return answer;
 };
 return <PendingLinks links={links} cancelLink={cancelLink}/>;
}

// A Person from another Company the Administrator administers (#952), added with a Role and Agents and no link, bound
// to the server action that checks the Administrator again.
export function AddMember({company,candidates,agents}:{company:string,candidates:TeamCandidate[],agents:TeamAgent[]}) {
 return <AddMemberSection people={candidates} agents={agents.filter(agent=>!agent.is_default)} add={(person,role,chosen)=>addMemberFromCompany(company,person,role,chosen)}/>;
}

// The Team table (#187), with its switches and its Administrator's Invite links bound to the server actions that check
// the Role again. The same table is drawn by the Team dialog in the account menu (app/team-dialog.tsx). A pending Invite
// link (#951) is made and cancelled through the Administrator's actions; the page reads the table again after either. A
// Person from another Company the Administrator administers is added through its action (#952). A Member's Role is
// changed, or the Member removed, through changeMember (#1351), and the page reads the table and its change log again.
export function SettingsTeamTable({company,members,ended,links,agents,allowed,userId,owner,candidates}:{company:string,members:TeamMember[],ended:TeamEndedInvitation[],links:TeamLink[],agents:TeamAgent[],allowed:ReadonlySet<string>,userId:string,owner:boolean,candidates:TeamCandidate[]}) {
 const redraw=useSettingsRedraw();
 const makeLink=async(label:string,role:string,chosen:string[])=>{
  const answer=await makeInviteLink(company,label,role,chosen);
  if(answer.link) redraw.inPlace();
  return answer;
 };
 const cancelLink=async(link:string)=>{
  const answer=await cancelInviteLink(company,link);
  if(!('error' in answer)) redraw.inPlace();
  return answer;
 };
 const change:ChangeMember=async(person,asked)=>{
  const failure=await changeMember(company,person,asked);
  if(!failure) redraw.inPlace();
  return failure;
 };
 return <TeamTable company={company} members={members} ended={ended} links={links} agents={agents} allowed={allowed} userId={userId} owner={owner} hint={false}
  save={setAgentVisible} makeLink={makeLink} cancelLink={cancelLink} add={(person,role,chosen)=>addMemberFromCompany(company,person,role,chosen)} candidates={candidates} makePasswordLink={person=>makePasswordLink(company,person)} change={change}/>;
}
