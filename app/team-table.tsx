'use client';
import { useEffect, useRef, useState, useTransition, type FocusEvent, type UIEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { inviteeName } from '@/lib/invitee-name.mjs';
import { SettingsIcon } from './settings-icons';
import { InviteLinkSection, type MakeLink } from './invite-link-section';
import { PasswordLinkButton, PasswordLinkMade, type MakePasswordLink, type MadePasswordLink } from './password-link-section';
import { AddMemberSection, type AddMember } from './add-member-section';
import { toast } from './toast';
import { roleOrder, type Role } from '@/lib/member-roles.mjs';

// The Team table (#15, #185, #187; design-reference: teamTableHTML): one row per Member, the main Agent shown to all,
// and a switch per Agent beside it. Settings, Company and the Team dialog in the account menu draw the same table, so it
// is one component with its saves handed in: the two overlay wrappers bind them to the server actions. An email
// invitation made before Invite links (#953) is listed as ended and can no longer be claimed.
export type TeamAgent={id:string,connection_id:string,name:string,is_default?:boolean};
export type TeamMember={person_id:string,role:string,people:{name:string|null}|null};
export type TeamEndedInvitation={id:string,email:string,role:string};
export type TeamLink={id:string,label:string,role:string,made_by_name:string|null,ends_at:string};
// A Person the Administrator may add from another Company they administer (#952): the Company they come from is shown
// beside their name, as two People may share one.
export type TeamCandidate={person_id:string,name:string,company:string};
export type TeamData={members:TeamMember[],ended:TeamEndedInvitation[],links:TeamLink[],agents:TeamAgent[],allowed:string[],candidates:TeamCandidate[]};
export type SaveSwitch=(company:string,target:string,agent:string,visible:boolean)=>Promise<string>;
export type CancelLink=(link:string)=>Promise<string>;
// A Member's Role changed, or the Member removed (#1351): '' when saved, else the catalogue key of why not
// (app/member-actions.ts). The database stays the only judge of who may.
export type MemberChange={op:'update',role:Role}|{op:'remove'};
export type MemberChangeAnswer=''|'theLastOwnerCannotBeRemovedOrHave'|'couldNotSaveTheChangeCheckPermissionsAnd';
export type ChangeMember=(person:string,change:MemberChange)=>Promise<MemberChangeAnswer>;

const initial=(name:string)=>name.trim().slice(0,1).toUpperCase()||'?';

// One Member × Agent switch, kept as the database holds it. It turns at once and goes back, with the reason, when the
// database refuses or the save cannot be sent.
function AgentSwitch({company,target,agent,agentName,personName,on,label,save}:{company:string,target:string,agent:string,agentName:string,personName:string,on:boolean,label:string,save:SaveSwitch}) {
 const {t}=useI18n(); const router=useRouter();
 const [checked,setChecked]=useState(on); const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 // The table reads its access again after a change, and a refresh can bring another Manager's change: a switch shows the
 // value it is given now, and keeps the one it turned to while its own save is still on its way.
 const given=useRef(on); const waiting=useRef(false);
 useEffect(()=>{
  if(pending) return;
  if(given.current!==on) { given.current=on; waiting.current=true; }
  if(!waiting.current) return;
  waiting.current=false; setChecked(on);
 },[on,pending]);
 return <><button type="button" className="switch" role="switch" aria-checked={checked} aria-label={label} disabled={pending} onClick={()=>startTransition(async()=>{
  const next=!checked; setChecked(next); setError('');
  // A save that throws, rather than answers, turns back here and says so instead of leaving the transition for the
  // app's error page (#1406): one the browser could not send (fetch's TypeError) as no connection, any other as refused.
  const failure=await save(company,target,agent,next).catch((thrown:unknown)=>thrown instanceof TypeError?'agentVisibilityNotSent':'agentVisibilityFailed');
  if(failure) { setChecked(!next); setError(failure); }
  else { toast(t(next?'settingsAgentShown':'settingsAgentHidden',agentName,personName),{icon:next?'check':'x'}); router.refresh(); }
 })}/>{error&&<span className="set-err" role="alert">{t(error)}</span>}</>;
}

// A Member's Role and their removal (#931, #1351), on their row of the Team table for whoever may change it: the Role
// select with Save, and Remove, which asks first in a line that names the Member. An Administrator is offered as a Role
// only to an Administrator (guard_member, #774). A refusal stays on the row with its reason; a save says so and the table
// is read again by the change its wrapper binds.
function MemberControls({member,name,owner,change}:{member:TeamMember,name:string,owner:boolean,change:ChangeMember}) {
 const {t}=useI18n();
 const [role,setRole]=useState(member.role as Role); const [confirming,setConfirming]=useState(false);
 const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 const removeButton=useRef<HTMLButtonElement>(null); const cancelButton=useRef<HTMLButtonElement>(null);
 const focusNext=useRef<'remove'|'cancel'|null>(null);
 useEffect(()=>{ const next=focusNext.current; focusNext.current=null; (next==='cancel'?cancelButton:next==='remove'?removeButton:null)?.current?.focus(); });
 const roles=[...roleOrder].reverse().filter(key=>key!=='owner'||owner||member.role==='owner');
 const run=(asked:MemberChange,done:string)=>startTransition(async()=>{
  setError('');
  const failure:MemberChangeAnswer=await change(member.person_id,asked).catch(()=> 'couldNotSaveTheChangeCheckPermissionsAnd');
  // A refusal closes the line that asked, so the row shows its controls again with the reason beside them.
  if(confirming) focusNext.current='remove';
  setConfirming(false);
  if(failure) { setError(failure); return; }
  toast(done,{icon:asked.op==='remove'?'x':'check'});
 });
 const label=`${t('role')} · ${name}`;
 return <span className="ta-change">
  {confirming?<span className="ta-confirm" role="group" aria-label={t('memberRemoveTitle',name)}>
   <span className="ta-confirm__p">{t('memberRemoveConfirm',name)}</span>
   <span className="ta-change__row"><button type="button" className="btn btn--secondary btn--sm" ref={cancelButton} disabled={pending} onClick={()=>{ focusNext.current='remove'; setConfirming(false); setError(''); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" disabled={pending} onClick={()=>run({op:'remove'},t('memberRemoved',name))}>{t('memberRemoveGo',name)}</button></span>
  </span>
  :<span className="ta-change__row">
   <select className="set-input" aria-label={label} value={role} disabled={pending} onChange={event=>{ setRole(event.target.value as Role); setError(''); }}>{roles.map(key=><option key={key} value={key}>{t(key)}</option>)}</select>
   <button type="button" className="btn btn--secondary btn--sm" aria-label={`${t('save')} · ${name}`} disabled={pending||role===member.role} onClick={()=>run({op:'update',role},t('memberRoleChanged',name,t(role)))}>{t('save')}</button>
   <button type="button" className="link-btn" ref={removeButton} aria-label={`${t('remove')} · ${name}`} disabled={pending} onClick={()=>{ focusNext.current='cancel'; setConfirming(true); setError(''); }}>{t('remove')}</button>
  </span>}
  {error&&<span className="set-err" role="alert">{t(error)}</span>}
 </span>;
}

// The Administrator's Cancel on one pending Invite link (#951): it stops the link at once and says so; a refusal stays
// in place with its reason. Both the Team table's row and a Company worked alone's short list draw it.
function CancelInviteLink({link,label,cancelLink}:{link:string,label:string,cancelLink:CancelLink}) {
 const {t}=useI18n();
 const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 const cancel=()=>startTransition(async()=>{
  setError('');
  const failure=await cancelLink(link).catch(()=> 'inviteLinkCancelFailed');
  if(failure) { setError(failure); return; }
  toast(t('inviteLinkCancelled',label),{icon:'x'});
 });
 return <span className="ta-link-act">{error&&<span className="set-err" role="alert">{t(error)}</span>}
  <button type="button" className="link-btn" disabled={pending} aria-label={t('inviteLinkCancelLabel',label)} onClick={cancel}>{t('inviteLinkCancel')}</button></span>;
}

// A pending Invite link (#951) in the Team table: its label, the Role it gives, who made it and when it ends, with the
// Administrator's Cancel. A used link leaves this list (the Person shows as a Member), and a cancelled or ended one stops
// working at once. The row takes its cancel as a prop, so its component test renders it with no server action.
function InviteLinkRow({link,cancelLink,cols}:{link:TeamLink,cancelLink:CancelLink,cols:number}) {
 const {t,locale}=useI18n();
 const day=new Date(link.ends_at).toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'});
 return <tr><th scope="row" colSpan={cols}><span className="ta-link">
  <span className="ta-who"><span className="me__av pp-av" aria-hidden="true">{initial(link.label)}</span>
   <span className="od-field"><span className="ta-name"><bdi>{link.label}</bdi></span>
    <span className="ta-role">{t(link.role)}{link.made_by_name?<> · {t('inviteLinkMadeBy',link.made_by_name)}</>:null} · {t('inviteLinkEnds',day)}</span>
    <span className="badge ta-pending"><SettingsIcon name="clock"/>{t('inviteLinkBadge')}</span></span></span>
  <CancelInviteLink link={link.id} label={link.label} cancelLink={cancelLink}/>
 </span></th></tr>;
}

// The email invitations ended by #953, where no Team table is drawn (a Company worked alone and its short Team dialog):
// the name made from each email, its Role and that it is done, so the Administrator makes that Person an Invite link.
export function EndedInvitations({ended}:{ended:TeamEndedInvitation[]}) {
 const {t}=useI18n();
 return <ul className="panel-card" aria-label={t('settingsInviteEnded')}>
  {ended.map(invitation=>{const name=inviteeName(invitation.email); return <li className="panel-row" key={invitation.id}>
   <span className="me__av pp-av" aria-hidden="true">{initial(name)}</span>
   <span className="panel-row__text"><span className="panel-row__t"><bdi>{name}</bdi></span>
    <span className="panel-row__d">{t(invitation.role)} · <bdi dir="ltr">{invitation.email}</bdi></span>
    <span className="badge ta-pending"><SettingsIcon name="clock"/>{t('settingsInviteEnded')}</span></span>
  </li>;})}
 </ul>;
}

// The same pending links (#951) where no Team table is drawn: a Company worked alone sees its first teammate's link in a
// short list, with the same Cancel, instead of losing track of it until someone joins.
export function PendingLinks({links,cancelLink}:{links:TeamLink[],cancelLink:CancelLink}) {
 const {t,locale}=useI18n();
 return <ul className="panel-card" aria-label={t('inviteLinks')}>
  {links.map(link=>{
   const day=new Date(link.ends_at).toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'});
   return <li className="panel-row" key={link.id}>
    <span className="me__av pp-av" aria-hidden="true">{initial(link.label)}</span>
    <span className="panel-row__text"><span className="panel-row__t"><bdi>{link.label}</bdi></span>
     <span className="panel-row__d">{t(link.role)}{link.made_by_name?<> · {t('inviteLinkMadeBy',link.made_by_name)}</>:null} · {t('inviteLinkEnds',day)}</span>
     <span className="badge ta-pending"><SettingsIcon name="clock"/>{t('inviteLinkBadge')}</span></span>
    <CancelInviteLink link={link.id} label={link.label} cancelLink={cancelLink}/>
   </li>;
  })}
 </ul>;
}

// A team with more Agents than fit scrolls its table sideways inside its panel (DESIGN.md) and the names column stays at
// its starting edge (#1457): the wrap says when it is scrolled, so the column draws its edge only then, and a switch that
// takes focus under the column is brought out beside it, in either direction.
const scrolledAway=(event:UIEvent<HTMLDivElement>)=>Math.abs(event.currentTarget.scrollLeft)>=1;
function clearOfNames(event:FocusEvent<HTMLDivElement>) {
 const wrap=event.currentTarget, cell=(event.target as Element).closest('td');
 const names=cell?.parentElement?.querySelector('.ta-names');
 if(!cell||!names) return;
 // After the browser's own scroll to the focused switch, which knows nothing of the column above it.
 requestAnimationFrame(()=>{
  const rtl=getComputedStyle(wrap).direction==='rtl', n=names.getBoundingClientRect(), c=cell.getBoundingClientRect();
  const under=rtl?c.right-n.left:n.right-c.left;
  if(under>0) wrap.scrollLeft+=rtl?under:-under;
 });
}

export function TeamTable({company,members,ended,links=[],agents,allowed,userId,owner,save,makeLink,cancelLink,add,candidates,makePasswordLink,change,hint=true}:{company:string,members:TeamMember[],ended:TeamEndedInvitation[],links?:TeamLink[],agents:TeamAgent[],allowed:ReadonlySet<string>,userId:string,owner:boolean,save:SaveSwitch,makeLink?:MakeLink,cancelLink?:CancelLink,add?:AddMember,candidates?:TeamCandidate[],makePasswordLink?:MakePasswordLink,change?:ChangeMember,hint?:boolean}) {
 const {t}=useI18n();
 const [passwordLink,setPasswordLink]=useState<MadePasswordLink|null>(null);
 const [scrolled,setScrolled]=useState(false);
 // A password link (#954): an Administrator makes one for any other Member, a Manager for any but an Administrator.
 const linkFor=(member:TeamMember)=>member.person_id!==userId&&(owner||member.role!=='owner')?makePasswordLink:undefined;
 // A Member's Role and removal (#1351), offered as the database allows them (guard_member, #774): an Administrator on every
 // row, their own too (the last Administrator stays, and the database says so); a Manager on no Administrator's row and
 // not on their own.
 const changeFor=(member:TeamMember)=>change&&(owner||(member.role!=='owner'&&member.person_id!==userId))?change:undefined;
 const who=(member:TeamMember)=>{const label=member.people?.name||t('member'); return <span className="ta-who"><span className="me__av pp-av" aria-hidden="true">{initial(label)}</span><span className="od-field"><span className="ta-name" title={label}><bdi>{label}</bdi>{member.person_id===userId&&<> <span className="ch-you">{t('settingsYouMark')}</span></>}</span><span className="ta-role">{t(member.role)}</span></span></span>;};
 const others=agents.filter(agent=>!agent.is_default);
 return <><div className="table-wrap" data-scrolled={scrolled||undefined} onScroll={event=>setScrolled(scrolledAway(event))} onFocus={clearOfNames}><table className="table ta-table">
  <thead><tr><th scope="col" className="ta-names">{t('settingsMember')}</th>{agents.map(agent=><th scope="col" key={agent.id}><span className="ta-ag"><AgentFace agent={agent.id} size={24}/><bdi>{agent.name}</bdi></span></th>)}</tr></thead>
  <tbody>{members.map(member=>{const fullName=member.people?.name||t('member'), name=fullName.split(' ')[0], make=linkFor(member), changing=changeFor(member); return <tr key={member.person_id}><th scope="row" className="ta-names">{make?<span className="ta-link">{who(member)}<PasswordLinkButton person={member.person_id} name={fullName} make={make} made={setPasswordLink}/></span>:who(member)}
    {changing&&<MemberControls key={member.role} member={member} name={fullName} owner={owner} change={changing}/>}</th>
   {agents.length>0&&<td><span className="ta-all">{t('settingsShownToAll')}</span></td>}
   {member.role==='owner'?(others.length>0&&<td colSpan={others.length}><span className="ta-all">{t('settingsOwnerSeesAll')}</span></td>)
    :others.map(agent=><td key={agent.id}><AgentSwitch company={company} target={member.person_id} agent={agent.id} agentName={agent.name} personName={name} on={allowed.has(`${member.person_id}:${agent.id}`)} label={`${member.people?.name||t('member')} · ${agent.name}`} save={save}/></td>)}
  </tr>;})}
  {/* An email invitation from before Invite links (#953), ended by the migration: its name, Role and why it is done. */}
  {ended.map(invitation=>{const name=inviteeName(invitation.email); return <tr key={invitation.id}><th scope="row" colSpan={agents.length+1}><span className="ta-who"><span className="me__av pp-av" aria-hidden="true">{initial(name)}</span><span className="od-field"><span className="ta-name"><bdi>{name}</bdi></span><span className="ta-role">{t(invitation.role)} · <bdi dir="ltr">{invitation.email}</bdi></span><span className="badge ta-pending"><SettingsIcon name="clock"/>{t('settingsInviteEnded')}</span></span></span></th></tr>;})}
   {/* An Invite link (#951) still waiting for its Person: its label, Role, maker, end, and Cancel. */}
   {owner&&cancelLink&&links.map(link=><InviteLinkRow key={link.id} link={link} cancelLink={cancelLink} cols={agents.length+1}/>)}
  </tbody></table></div>
 {passwordLink&&<PasswordLinkMade key={passwordLink.link} made={passwordLink} close={()=>setPasswordLink(null)}/>}
 {hint&&<p className="set-hint ta-hint">{t('settingsTeamHint')}</p>}
 {/* An Invite link (#950): the Administrator's way in for a new Person, with the Agents they will see. */}
 {owner&&makeLink&&<InviteLinkSection agents={others} make={makeLink}/>}
 {/* A Person from another Company the Administrator administers, with a Role and Agents and no link (#952). */}
 {owner&&add&&candidates&&candidates.length>0&&<AddMemberSection people={candidates} agents={others} add={add}/>}</>;
}
