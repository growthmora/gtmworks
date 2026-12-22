'use client';
import { PersonFace } from './person-face';
import { useEffect, useRef, useState, useTransition, type FocusEvent, type UIEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { inviteeName } from '@/lib/invitee-name.mjs';
import { SettingsIcon } from './settings-icons';
import { InviteLinkSection, type MakeLink } from './invite-link-section';
import { PasswordLinkButton, PasswordLinkMade, type MakePasswordLink, type MadePasswordLink } from './password-link-section';
import { AddMemberSection, type AddMember } from './add-member-section';
import { toast } from './toast';
import type { CancelAnswer } from '@/lib/invite-link-cancel';
import { AgentSwitch, type SaveSwitch } from './agent-switch';
export type { SaveSwitch } from './agent-switch';
import { roleDescription, roleOrder, type Role } from '@/lib/member-roles.mjs';
import type { MemberRefusal } from '@/lib/member-refusal.mjs';
import { useStaleRow } from './member-row-answer';
import { useMembersList } from './settings-members-list';
import { MemberMeta } from './member-meta';
import { whileSaving } from './while-saving';

// The Team table (#15, #185, #187; design-reference: teamTableHTML): one row per Member, the main Agent shown to all,
// and a switch per Agent beside it. Settings, Company and the Team dialog in the account menu draw the same table, so it
// is one component with its saves handed in: the two overlay wrappers bind them to the server actions. An email
// invitation made before Invite links (#953) is listed as ended and can no longer be claimed.
export type TeamAgent={id:string,connection_id:string,name:string,is_default?:boolean};
// `last_active_at` and `boards` are Settings › Members' Last active and Boards (n) (#3704, app/member-meta.tsx).
export type TeamMember={person_id:string,role:string,people:{name:string|null}|null,last_active_at?:string|null,boards?:number|null};
export type TeamEndedInvitation={id:string,email:string,role:string};
export type TeamLink={id:string,label:string,role:string,made_by_name:string|null,ends_at:string,agents:string[]};
// A Person the Administrator may add from another Company they administer (#952): the Company they come from is shown
// beside their name, as two People may share one.
export type TeamCandidate={person_id:string,name:string,company:string};
export type CancelLink=(link:string)=>Promise<CancelAnswer>;
// A Member's Role changed, or the Member removed (#1351): '' when saved, else the catalogue key of why not
// (app/member-actions.ts). The database stays the only judge of who may. A Role change names the Role the row was drawn
// with (`from`, #3465), so it never replaces one another tab changed meanwhile.
export type MemberChange={op:'update',role:Role,from?:Role}|{op:'remove'};
export type MemberChangeAnswer=''|'theLastOwnerCannotBeRemovedOrHave'|'memberChangeFailed'|MemberRefusal;
export type ChangeMember=(person:string,change:MemberChange)=>Promise<MemberChangeAnswer>;

const initial=(name:string)=>name.trim().slice(0,1).toUpperCase()||'?';

// A Member's Role and their removal (#931, #1351), on their row of the Team table for whoever may change it: the Role
// select with Save, and Remove, which asks first in a line that names the Member. An Administrator is offered as a Role
// only to an Administrator (guard_member, #774). A refusal stays on the row with its reason; one that means the row is
// stale (the Member gone, the reader's Role lowered, the Role changed in another tab: #3465) is told in a toast naming
// the Member while the table is drawn again, and a save that could not be sent says there is no connection. A save says
// so and the table is read again by the change its wrapper binds.
// The controls keep the keyboard focus while a change is saved (whileSaving, #3485). A saved Role puts it on the row's
// Role select; the table read again then draws the row's controls anew for the new Role (their key), which drops the
// focus to the page, and the new select takes it back. Kept a short while only: a read that never comes leaves no later
// drawing of the row taking the focus.
let focusRoleOf:string|null=null;
const focusRoleAfterRedraw=(person:string)=>{ focusRoleOf=person; setTimeout(()=>{ if(focusRoleOf===person) focusRoleOf=null; },10000); };
function MemberControls({member,name,owner,change}:{member:TeamMember,name:string,owner:boolean,change:ChangeMember}) {
 const {t}=useI18n(); const stale=useStaleRow();
 const [role,setRole]=useState(member.role as Role); const [confirming,setConfirming]=useState(false);
 const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 const removeButton=useRef<HTMLButtonElement>(null); const cancelButton=useRef<HTMLButtonElement>(null); const roleSelect=useRef<HTMLSelectElement>(null);
 const focusNext=useRef<'remove'|'cancel'|'select'|null>(null);
 useEffect(()=>{
  if(focusRoleOf!==member.person_id) return;
  focusRoleOf=null;
  if(!document.activeElement||document.activeElement===document.body) roleSelect.current?.focus();
 },[member.person_id]);
 useEffect(()=>{ const next=focusNext.current; focusNext.current=null; (next==='cancel'?cancelButton:next==='remove'?removeButton:next==='select'?roleSelect:null)?.current?.focus(); });
 const roles=[...roleOrder].reverse().filter(key=>key!=='owner'||owner||member.role==='owner');
 const run=(asked:MemberChange,done:string)=>startTransition(async()=>{
  setError('');
  const failure:MemberChangeAnswer|'memberNotSent'=await change(member.person_id,asked).catch((thrown:unknown)=>thrown instanceof TypeError?'memberNotSent':'memberChangeFailed');
  // A refusal closes the line that asked, so the row shows its controls again with the reason beside them.
  if(confirming) focusNext.current='remove';
  setConfirming(false);
  if(failure) { if(!stale(failure,name)) setError(failure); return; }
  if(asked.op==='update') { focusNext.current='select'; focusRoleAfterRedraw(member.person_id); }
  toast(done,{icon:asked.op==='remove'?'x':'check'});
 });
 const label=`${t('role')} · ${name}`; const roleHint=`role-hint-${member.person_id}`;
 return <span className="ta-change">
  {confirming?<span className="ta-confirm" role="group" aria-label={t('memberRemoveTitle',name)}>
   <span className="ta-confirm__p">{t('memberRemoveConfirm',name)}</span>
   <span className="ta-change__row"><button type="button" className="btn btn--secondary btn--sm" ref={cancelButton} {...whileSaving(pending)} onClick={()=>{ if(pending) return; focusNext.current='remove'; setConfirming(false); setError(''); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(!pending) run({op:'remove'},t('memberRemoved',name)); }}>{t('memberRemoveGo',name)}</button></span>
  </span>
  :<><span className="ta-change__row">
   <select className="set-input" ref={roleSelect} aria-label={label} aria-describedby={roleHint} value={role} {...whileSaving(pending)} onChange={event=>{ if(pending) return; setRole(event.target.value as Role); setError(''); }}>{roles.map(key=><option key={key} value={key}>{t(key)}</option>)}</select>
   {/* Disabled only while there is no change to save: Save is the control pressed, and keeps the focus while it saves. */}
   <button type="button" className="btn btn--secondary btn--sm" aria-label={`${t('save')} · ${name}`} disabled={!pending&&role===member.role} {...whileSaving(pending)} onClick={()=>{ if(!pending) run({op:'update',role,from:member.role as Role},t('memberRoleChanged',name,t(role))); }}>{t('save')}</button>
   <button type="button" className="link-btn" ref={removeButton} aria-label={`${t('remove')} · ${name}`} {...whileSaving(pending)} onClick={()=>{ if(pending) return; focusNext.current='cancel'; setConfirming(true); setError(''); }}>{t('remove')}</button>
  </span><span className="set-hint ta-role-d" id={roleHint}>{t(roleDescription[role])}</span></>}
  {error&&<span className="set-err" role="alert">{t(error,name)}</span>}
 </span>;
}

// The Administrator's Cancel on one pending Invite link (#951): it stops the link at once and says so; a refusal stays
// in place with its reason. A link its Person had already joined with, or that had already ended, says that instead
// (#3401), so a press on a row the table had not yet redrawn never reads as a cancel. Both the Team table's row and a
// Company worked alone's short list draw it.
function CancelInviteLink({link,label,cancelLink}:{link:string,label:string,cancelLink:CancelLink}) {
 const {t}=useI18n();
 const [pending,startTransition]=useTransition(); const [error,setError]=useState('');
 const cancel=()=>startTransition(async()=>{
  setError('');
  const answer:CancelAnswer=await cancelLink(link).catch(()=>({error:'inviteLinkCancelFailed'}));
  if('error' in answer) { setError(answer.error); return; }
  if(answer.outcome==='used') toast(t('inviteLinkAlreadyUsed',answer.name||label),{icon:'alert'});
  else if(answer.outcome==='ended') toast(t('inviteLinkAlreadyEnded'),{icon:'alert'});
  else toast(t('inviteLinkCancelled',label),{icon:'x'});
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
    <span className="ta-role">{t(link.role)}{link.agents?.length?<> · {t('inviteLinkAgentsNamed',link.agents.join(', '))}</>:null}{link.made_by_name?<> · {t('inviteLinkMadeBy',link.made_by_name)}</>:null} · {t('inviteLinkEnds',day)}</span>
    <span className="badge ta-pending"><SettingsIcon name="clock"/>{t('inviteLinkBadge')}</span></span></span>
  <CancelInviteLink link={link.id} label={link.label} cancelLink={cancelLink}/>
 </span></th></tr>;
}

// The email invitations ended by #953, where no Team table is drawn (a Company worked alone):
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
     <span className="panel-row__d">{t(link.role)}{link.agents?.length?<> · {t('inviteLinkAgentsNamed',link.agents.join(', '))}</>:null}{link.made_by_name?<> · {t('inviteLinkMadeBy',link.made_by_name)}</>:null} · {t('inviteLinkEnds',day)}</span>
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
 const who=(member:TeamMember)=>{const label=member.people?.name||t('member'); return <span className="ta-who"><PersonFace person={member.person_id} name={label} className="me__av pp-av"/><span className="od-field"><span className="ta-name" title={label}><bdi>{label}</bdi>{member.person_id===userId&&<> <span className="ch-you">{t('settingsYouMark')}</span></>}</span><span className="ta-role">{t(member.role)}</span><MemberMeta member={member}/></span></span>;};
 const others=agents.filter(agent=>!agent.is_default);
 // The search, sort and filter of Settings' long lists (#3427, app/settings-members-list.tsx): the Members it finds, in
 // the order chosen. A Member it leaves out stays drawn, hidden, so a save under way on their row, its answer and a
 // password link being made outlive the search (one link at a time per Member). The ended invitations and the pending Invite links are no Members, so they show only in the whole list.
 const {ordered,hides,narrowed,bar,none}=useMembersList(members);
 return <>{bar}<div className="table-wrap" data-scrolled={scrolled||undefined} onScroll={event=>setScrolled(scrolledAway(event))} onFocus={clearOfNames}><table className="table ta-table">
  <thead><tr><th scope="col" className="ta-names">{t('settingsMember')}</th>{agents.map(agent=><th scope="col" key={agent.id}><span className="ta-ag"><AgentFace agent={agent.id} size={24}/><bdi>{agent.name}</bdi></span></th>)}</tr></thead>
  <tbody>{ordered.map(member=>{const fullName=member.people?.name||t('member'), name=fullName.split(' ')[0], make=linkFor(member), changing=changeFor(member); return <tr key={member.person_id} id={`member-${member.person_id}`} tabIndex={-1} className="ta-member" hidden={hides(member)||undefined}><th scope="row" className="ta-names">{make?<span className="ta-link">{who(member)}<PasswordLinkButton person={member.person_id} name={fullName} make={make} made={setPasswordLink}/></span>:who(member)}
    {changing&&<MemberControls key={member.role} member={member} name={fullName} owner={owner} change={changing}/>}</th>
   {agents.length>0&&<td><span className="ta-all">{t('settingsShownToAll')}</span></td>}
   {member.role==='owner'?(others.length>0&&<td colSpan={others.length}><span className="ta-all">{t('settingsOwnerSeesAll')}</span></td>)
    // A Manager's own row (#3465): no switch, as guard_member and set_agent_visible refuse a Manager their own row; what
    // they see is drawn as words, as an Administrator's row is.
    :member.person_id===userId&&!owner?others.map(agent=><td key={agent.id}><span className="ta-all">{t(allowed.has(`${member.person_id}:${agent.id}`)?'settingsAgentShownHere':'settingsAgentHiddenHere')}</span></td>)
    :others.map(agent=><td key={agent.id}><AgentSwitch company={company} target={member.person_id} agent={agent.id} agentName={agent.name} personName={name} on={allowed.has(`${member.person_id}:${agent.id}`)} label={`${member.people?.name||t('member')} · ${agent.name}`} save={save}/></td>)}
  </tr>;})}
  {/* An email invitation from before Invite links (#953), ended by the migration: its name, Role and why it is done. */}
  {!narrowed&&ended.map(invitation=>{const name=inviteeName(invitation.email); return <tr key={invitation.id}><th scope="row" colSpan={agents.length+1}><span className="ta-who"><span className="me__av pp-av" aria-hidden="true">{initial(name)}</span><span className="od-field"><span className="ta-name"><bdi>{name}</bdi></span><span className="ta-role">{t(invitation.role)} · <bdi dir="ltr">{invitation.email}</bdi></span><span className="badge ta-pending"><SettingsIcon name="clock"/>{t('settingsInviteEnded')}</span></span></span></th></tr>;})}
   {/* An Invite link (#951) still waiting for its Person: its label, Role, maker, end, and Cancel. */}
   {!narrowed&&owner&&cancelLink&&links.map(link=><InviteLinkRow key={link.id} link={link} cancelLink={cancelLink} cols={agents.length+1}/>)}
  </tbody></table></div>
 {none}
 {passwordLink&&<PasswordLinkMade key={passwordLink.link} made={passwordLink} close={()=>setPasswordLink(null)}/>}
 {hint&&<p className="set-hint ta-hint">{t('settingsTeamHint')}</p>}
 {/* An Invite link (#950): the Administrator's way in for a new Person, with the Agents they will see. */}
 {owner&&makeLink&&<InviteLinkSection company={company} agents={others} make={makeLink}/>}
 {/* A Person from another Company the Administrator administers, with a Role and Agents and no link (#952). */}
 {owner&&add&&candidates&&candidates.length>0&&<AddMemberSection people={candidates} agents={others} add={add}/>}</>;
}
