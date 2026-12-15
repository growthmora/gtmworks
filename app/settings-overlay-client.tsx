'use client';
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
// the Role again. A pending Invite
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
