'use client';
import { useI18n } from '@/lib/i18n-client';
import { byText } from '@/lib/settings-list.mjs';
import { roleOrder } from '@/lib/member-roles.mjs';
import { PersonFace } from './person-face';
import { MemberMeta } from './member-meta';
import { useSettingsList } from './settings-list-bar';

// Settings › Members' search, sort and filter (#3427, app/settings-list-bar.tsx): a Member is found by what their row
// shows, their name and their Role; sorted by name (the list's own order) or by Role, Administrators first; filtered by
// a Role some Member holds. The Team table (app/team-table.tsx) and the list a Member who cannot change it reads draw
// the same bar. A "Last active" order is offered since #3704, when gtmworks began to keep the time each Member was last
// active in the Company (public.member_activity, lib/member-activity.mjs): the most recently active first, a Member never
// noted last.
type Listed={person_id:string,role:string,people:{name:string|null}|null,last_active_at?:string|null,boards?:number|null};

/** A Member's last active time as a number to order by; one never noted is the oldest. */
const lastActive=(member:Listed)=>member.last_active_at?Date.parse(member.last_active_at)||0:0;

export function useMembersList<T extends Listed>(members:readonly T[]) {
 const {t}=useI18n();
 const name=(member:T)=>member.people?.name||t('member');
 const rank=(member:T)=>roleOrder.indexOf(member.role as typeof roleOrder[number]);
 const held=[...roleOrder].reverse().filter(role=>members.some(member=>member.role===role));
 return useSettingsList(members,{id:'members',label:t('membersSearch'),text:member=>`${name(member)} ${t(member.role)}`,
  sorts:[{key:'name',label:t('membersSortName'),compare:byText(name)},{key:'role',label:t('membersSortRole'),compare:(a,b,locale)=>rank(b)-rank(a)||byText(name)(a,b,locale)},
  {key:'last',label:t('membersSortLast'),compare:(a,b,locale)=>lastActive(b)-lastActive(a)||byText(name)(a,b,locale)}],
  filters:held.map(role=>({key:role,label:t(role),keep:(member:T)=>member.role===role}))});
}

// The Members list a Member who cannot change it reads (Contributor, Viewer): each Member's face, name and Role.
export function MembersList({members,userId}:{members:Listed[],userId:string}) {
 const {t}=useI18n();
 const {shown,bar,none}=useMembersList(members);
 return <>{bar}<div className="panel-card">{none??shown.map(member=><div className="panel-row ta-member" id={`member-${member.person_id}`} tabIndex={-1} key={member.person_id}>
  <PersonFace person={member.person_id} name={member.people?.name||t('member')} className="me__av pp-av"/>
  <span className="panel-row__text"><span className="panel-row__t"><bdi>{member.people?.name||t('member')}</bdi>{member.person_id===userId&&<> <span className="ch-you">{t('settingsYouMark')}</span></>}</span>
   <span className="panel-row__d">{t(member.role)} · <MemberMeta member={member}/></span></span></div>)}</div></>;
}
