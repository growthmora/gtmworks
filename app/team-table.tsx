'use client';
import { PersonFace } from './person-face';
import { useEffect, useImperativeHandle, useRef, useState, useTransition, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { useI18n } from '@/lib/i18n-client';
import { AgentFace } from '@/components/agent-face';
import { inviteeName } from '@/lib/invitee-name.mjs';
import { InviteLinkSection, type MakeLink } from './invite-link-section';
import { PasswordLinkButton, PasswordLinkMade, type MakePasswordLink, type MadePasswordLink } from './password-link-section';
import { AddMemberSection, type AddMember } from './add-member-section';
import { toast } from './toast';
import type { CancelAnswer } from '@/lib/invite-link-cancel';
import { AgentSwitch, type SaveSwitch } from './agent-switch';
export type { SaveSwitch } from './agent-switch';
import { roleOrder, type Role } from '@/lib/member-roles.mjs';
import type { MemberRefusal } from '@/lib/member-refusal.mjs';
import { useStaleRow } from './member-row-answer';
import { useMembersList } from './settings-members-list';
import { MemberMeta } from './member-meta';
import { focusBack, whileSaving } from './while-saving';
import { RowChevron, useOpenRow } from './row-opener';
import { named } from '@/lib/bidi';

// The Team table (#15, #185, #187; design-reference: teamTableHTML): one row per Member, which says how many of the
// Agents they work with and opens in place (#4465) to their Role, a password link, Remove and a switch per Agent, the main
// Agent shown to all. Settings, Company and the Team dialog in the account menu draw the same table, so it
// is one component with its saves handed in: the two overlay wrappers bind them to the server actions. An email
// invitation made before Invite links (#953) is listed as ended and can no longer be claimed.
export type TeamAgent={id:string,connection_id?:string,name:string,is_default?:boolean};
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
 const label=`${t('role')} · ${name}`;
 return <span className="ta-change">
  {confirming?<span className="ta-confirm" role="group" aria-label={t('memberRemoveTitle',name)}>
   <span className="ta-confirm__p">{t('memberRemoveConfirm',name)}</span>
   <span className="ta-change__row"><button type="button" className="btn btn--secondary btn--sm" ref={cancelButton} {...whileSaving(pending)} onClick={()=>{ if(pending) return; focusNext.current='remove'; setConfirming(false); setError(''); }}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary btn--sm" {...whileSaving(pending)} onClick={()=>{ if(!pending) run({op:'remove'},t('memberRemoved',name)); }}>{t('memberRemoveGo',name)}</button></span>
  </span>
  :<><span className="ta-change__row">
   <select className="set-input" ref={roleSelect} aria-label={label} value={role} {...whileSaving(pending)} onChange={event=>{ if(pending) return; setRole(event.target.value as Role); setError(''); }}>{roles.map(key=><option key={key} value={key}>{t(key)}</option>)}</select>
   {/* Disabled only while there is no change to save: Save is the control pressed, and keeps the focus while it saves. */}
   <button type="button" className="btn btn--secondary btn--sm" aria-label={`${t('save')} · ${name}`} disabled={!pending&&role===member.role} {...whileSaving(pending)} onClick={()=>{ if(!pending) run({op:'update',role,from:member.role as Role},t('memberRoleChanged',name,t(role))); }}>{t('save')}</button>
   <button type="button" className="link-btn" ref={removeButton} aria-label={`${t('remove')} · ${name}`} {...whileSaving(pending)} onClick={()=>{ if(pending) return; focusNext.current='cancel'; setConfirming(true); setError(''); }}>{t('remove')}</button>
  </span></>}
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
 // A cancelled link takes its row and its button with it: the keyboard goes on to the next waiting link's Cancel, or the
 // one before it, or else the button that makes a link.
 const cancel=(button:HTMLButtonElement)=>startTransition(async()=>{
  setError('');
  const all=[...document.querySelectorAll<HTMLElement>('[data-cancel-link]')], at=all.indexOf(button), next=all[at+1]??all[at-1]??document.getElementById('lnk-toggle');
  const row=button.closest('tr, li');
  const answer:CancelAnswer=await cancelLink(link).catch(()=>({error:'inviteLinkCancelFailed'}));
  if('error' in answer) { setError(answer.error); return; }
  focusBack(next,row);
  if(answer.outcome==='used') toast(t('inviteLinkAlreadyUsed',answer.name||label),{icon:'alert'});
  else if(answer.outcome==='ended') toast(t('inviteLinkAlreadyEnded'),{icon:'alert'});
  else toast(t('inviteLinkCancelled',label),{icon:'x'});
 });
 return <span className="ta-link-act">{error&&<span className="set-err" role="alert">{t(error)}</span>}
  <button type="button" className="link-btn" data-cancel-link="" disabled={pending} aria-label={t('inviteLinkCancelLabel',label)} onClick={event=>cancel(event.currentTarget)}>{t('inviteLinkCancel')}</button></span>;
}

// Who made every one of these links, when one Person did: said once above the list, and on each row only when they differ.
const makerOf=(links:TeamLink[])=>links.length>0&&links.every(link=>link.made_by_name===links[0].made_by_name)?links[0].made_by_name:null;

// The rows of the Team table that are no Members, in a row group of their own under what they are, said once.
const Group=({cols,heading,children}:{cols:number,heading:ReactNode,children:ReactNode})=><tbody><tr className="ta-group"><th scope="rowgroup" colSpan={cols}>{heading}</th></tr>{children}</tbody>;

// A pending Invite link (#951) in the Team table: its label, the Role it gives, who made it and when it ends, with the
// Administrator's Cancel. A used link leaves this list (the Person shows as a Member), and a cancelled or ended one stops
// working at once. The row takes its cancel as a prop, so its component test renders it with no server action.
function InviteLinkRow({link,oneMaker,cancelLink,cols}:{link:TeamLink,oneMaker:boolean,cancelLink:CancelLink,cols:number}) {
 const {t,locale}=useI18n();
 const day=new Date(link.ends_at).toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'});
 return <tr><th scope="row" colSpan={cols}><span className="ta-link">
  <span className="ta-who"><span className="me__av pp-av" aria-hidden="true">{initial(link.label)}</span>
   <span className="od-field"><span className="ta-name"><bdi>{link.label}</bdi></span>
    <span className="ta-role">{t(link.role)}{link.agents?.length?<> · {t('inviteLinkAgentsNamed',link.agents.join(', '))}</>:null}{link.made_by_name&&!oneMaker?<> · {t('inviteLinkMadeBy',link.made_by_name)}</>:null} · {t('inviteLinkEnds',day)}</span></span></span>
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
    <span className="panel-row__d">{t(invitation.role)} · <bdi dir="ltr">{invitation.email}</bdi></span></span>
  </li>;})}
 </ul>;
}

// The same pending links (#951) where no Team table is drawn: a Company worked alone sees its first teammate's link in a
// short list, with the same Cancel, instead of losing track of it until someone joins.
export function PendingLinks({links,cancelLink}:{links:TeamLink[],cancelLink:CancelLink}) {
 const {t,locale}=useI18n(); const maker=makerOf(links), oneMaker=maker!==null;
 return <>{maker&&<p className="set-hint">{named(t,'inviteLinkMadeBy',maker)}</p>}<ul className="panel-card" aria-label={t('inviteLinks')}>
  {links.map(link=>{
   const day=new Date(link.ends_at).toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'});
   return <li className="panel-row" key={link.id}>
    <span className="me__av pp-av" aria-hidden="true">{initial(link.label)}</span>
    <span className="panel-row__text"><span className="panel-row__t"><bdi>{link.label}</bdi></span>
     <span className="panel-row__d">{t(link.role)}{link.agents?.length?<> · {t('inviteLinkAgentsNamed',link.agents.join(', '))}</>:null}{link.made_by_name&&!oneMaker?<> · {t('inviteLinkMadeBy',link.made_by_name)}</>:null} · {t('inviteLinkEnds',day)}</span></span>
    <CancelInviteLink link={link.id} label={link.label} cancelLink={cancelLink}/>
   </li>;
  })}
 </ul></>;
}

// An Agent's name beside its switch, the Agents in columns under their Member (app/settings.css), so a Company with many
// Agents grows down instead of off the side. The switch says the name itself.
const AgentName=({agent}:{agent:TeamAgent})=><span className="ta-ag" aria-hidden="true"><AgentFace agent={agent.id} size={20}/><bdi>{agent.name}</bdi></span>;

// The Role control of a Member's row, reached from outside it: the row opens and its Role select takes the focus (#4796).
type RoleControl={focus:()=>void};

// One Member's row. Closed: who they are, their Role, when they were last active, and how many of the Company's Agents they
// work with (every one for an Administrator; the main Agent counts, as it is shown to all). Opened: whatever the reader may
// change of them. The opened part stays in the page while closed, so a save under way there outlives a close.
function MemberRow({roleRef,company,member,hidden,agents,allowed,self,owner,save,makeLink,made,change}:{roleRef?:Ref<RoleControl>,company:string,member:TeamMember,hidden:boolean,agents:TeamAgent[],allowed:ReadonlySet<string>,self:boolean,owner:boolean,save:SaveSwitch,makeLink?:MakePasswordLink,made:(link:MadePasswordLink)=>void,change?:ChangeMember}) {
 const {t}=useI18n(); const {open,toggle,show,body:opened}=useOpenRow<HTMLTableCellElement>();
 useImperativeHandle(roleRef,()=>({focus:()=>{ flushSync(show); opened.current?.querySelector('select')?.focus(); }}));
 const fullName=member.people?.name||t('member'), name=fullName.split(' ')[0], body=`member-${member.person_id}-body`;
 const others=agents.filter(agent=>!agent.is_default), administrator=member.role==='owner';
 const sees=(agent:TeamAgent)=>administrator||!!agent.is_default||allowed.has(`${member.person_id}:${agent.id}`);
 return <tr id={`member-${member.person_id}`} tabIndex={-1} className="ta-member" hidden={hidden||undefined}>
  <th scope="row" className="ta-names"><button type="button" className="ta-open" aria-expanded={open} aria-controls={body} onClick={toggle}>
   <span className="ta-who"><PersonFace person={member.person_id} name={fullName} className="me__av pp-av"/><span className="od-field"><span className="ta-name" title={fullName}><bdi>{fullName}</bdi>{self&&<> <span className="ch-you">{t('settingsYouMark')}</span></>}</span>
    <span className="ta-sub"><span className="ta-role">{t(member.role)}</span> · <MemberMeta member={member}/></span></span></span>
   <span className="ta-count num">{t('membersAgents',String(agents.filter(sees).length),String(agents.length))}</span><RowChevron/></button></th>
  <td className="ta-body" id={body} ref={opened} hidden={!open}>
   {(makeLink||change)&&<div className="ta-acts">{change&&<MemberControls key={member.role} member={member} name={fullName} owner={owner} change={change}/>}
    {makeLink&&<PasswordLinkButton person={member.person_id} name={fullName} make={makeLink} made={made}/>}</div>}
   {administrator&&others.length>0?<span className="ta-all">{t('settingsOwnerSeesAll')}</span>
   :<ul className="ta-agents">{agents.map(agent=><li key={agent.id}><AgentName agent={agent}/>
    {agent.is_default||administrator?<span className="ta-all">{t('settingsShownToAll')}</span>
    // A Manager's own row (#3465): no switch, as guard_member and set_agent_visible refuse a Manager their own row; what
    // they see is drawn as words, as an Administrator's row is.
    :self&&!owner?<span className="ta-all">{t(sees(agent)?'settingsAgentShownHere':'settingsAgentHiddenHere')}</span>
    :<AgentSwitch company={company} target={member.person_id} agent={agent.id} agentName={agent.name} personName={name} on={sees(agent)} label={`${fullName} · ${agent.name}`} save={save}/>}</li>)}</ul>}
  </td>
 </tr>;
}

export function TeamTable({company,members,ended,links=[],agents,allowed,userId,owner,save,makeLink,cancelLink,add,candidates,makePasswordLink,change}:{company:string,members:TeamMember[],ended:TeamEndedInvitation[],links?:TeamLink[],agents:TeamAgent[],allowed:ReadonlySet<string>,userId:string,owner:boolean,save:SaveSwitch,makeLink?:MakeLink,cancelLink?:CancelLink,add?:AddMember,candidates?:TeamCandidate[],makePasswordLink?:MakePasswordLink,change?:ChangeMember}) {
 const {t}=useI18n();
 const [passwordLink,setPasswordLink]=useState<MadePasswordLink|null>(null);
 // A password link (#954): an Administrator makes one for any other Member, a Manager for any but an Administrator.
 const linkFor=(member:TeamMember)=>member.person_id!==userId&&(owner||member.role!=='owner')?makePasswordLink:undefined;
 // A Member's Role and removal (#1351), offered as the database allows them (guard_member, #774): an Administrator on every
 // row, their own too (the last Administrator stays, and the database says so); a Manager on no Administrator's row and
 // not on their own.
 const changeFor=(member:TeamMember)=>change&&(owner||(member.role!=='owner'&&member.person_id!==userId))?change:undefined;
 const others=agents.filter(agent=>!agent.is_default); const maker=makerOf(links);
 // The search, sort and filter of Settings' long lists (#3427, app/settings-members-list.tsx): the Members it finds, in
 // the order chosen. A Member it leaves out stays drawn, hidden, so a save under way on their row, its answer and a
 // password link being made outlive the search (one link at a time per Member). The ended invitations and the pending Invite links are no Members, so they show only in the whole list.
 const {ordered,hides,narrowed,bar,none,reset}=useMembersList(members);
 // The Company's only Administrator, with another Member to give the Role to, is told to name a second (#4796): alone, their
 // absence stops invites and Apps. The link opens the first other Member's Role control (the page lists the strongest Role
 // first, so a Manager's where there is one), a search or filter emptied first so its row shows; who gets the Role, and
 // saving it, stay theirs.
 const roleControl=useRef<RoleControl>(null);
 const administrators=members.filter(member=>member.role==='owner');
 const candidate=change&&administrators.length===1&&administrators[0].person_id===userId?members.find(member=>member.role!=='owner'):undefined;
 return <>{candidate&&<p className="set-hint ta-second">{t('membersOneAdministrator')} <button type="button" className="link-btn tap44" onClick={()=>{ flushSync(reset); roleControl.current?.focus(); }}>{t('membersOneAdministratorGo')}</button></p>}{bar}<div className="table-wrap"><table className="table ta-table">
  <thead className="sr-only"><tr><th scope="col">{t('settingsMember')}</th><th scope="col">{t('agents')}</th></tr></thead>
  <tbody>{ordered.map(member=><MemberRow key={member.person_id} roleRef={member===candidate?roleControl:undefined} company={company} member={member} hidden={hides(member)} agents={agents} allowed={allowed} self={member.person_id===userId} owner={owner} save={save}
   makeLink={linkFor(member)} made={setPasswordLink} change={changeFor(member)}/>)}</tbody>
  {/* An email invitation from before Invite links (#953), ended by the migration: its name, Role and why it is done. */}
  {!narrowed&&ended.length>0&&<Group cols={2} heading={t('settingsInviteEnded')}>{ended.map(invitation=>{const name=inviteeName(invitation.email); return <tr key={invitation.id}><th scope="row" colSpan={2}><span className="ta-who"><span className="me__av pp-av" aria-hidden="true">{initial(name)}</span><span className="od-field"><span className="ta-name"><bdi>{name}</bdi></span><span className="ta-role">{t(invitation.role)} · <bdi dir="ltr">{invitation.email}</bdi></span></span></span></th></tr>;})}</Group>}
  {/* An Invite link (#951) still waiting for its Person: its label, Role, maker, end, and Cancel. */}
  {!narrowed&&owner&&cancelLink&&links.length>0&&<Group cols={2} heading={<>{t('inviteLinks')}{maker&&<> · {named(t,'inviteLinkMadeBy',maker)}</>}</>}>
   {links.map(link=><InviteLinkRow key={link.id} link={link} oneMaker={maker!==null} cancelLink={cancelLink} cols={2}/>)}</Group>}
  </table></div>
 {none}
 {passwordLink&&<PasswordLinkMade key={passwordLink.link} made={passwordLink} close={()=>setPasswordLink(null)}/>}
 {/* An Invite link (#950): the Administrator's way in for a new Person, with the Agents they will see. */}
 {owner&&makeLink&&<InviteLinkSection company={company} agents={others} make={makeLink}/>}
 {/* A Person from another Company the Administrator administers, with a Role and Agents and no link (#952). */}
 {owner&&add&&candidates&&candidates.length>0&&<AddMemberSection people={candidates} agents={others} add={add}/>}</>;
}
