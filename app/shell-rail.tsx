'use client';
import { useId, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { openWork } from '@/lib/plan-board-open';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { railMore, railPlaces, switchedSection, tabMorePlaces, tabPlaces } from '@/lib/navigation';
import { useMoreMenu } from './more-menu';
import { SidebarEntry } from './sidebar-entry';
import { SidebarShown, useSidebarView } from './sidebar-view';
import { AppsButton } from './apps-sheet';
import { useAppsCompany, useAppsReader } from './apps-sheet-open';
import { warmApps } from './company-apps-read';
import { PersonFace } from './person-face';
import { useRisePop, useWaitingCount } from './approvals-count-pill';
import { useEveryBoardCards } from './board-read';
import { SidebarCompanyMenu } from '@/components/paperclip/SidebarCompanyMenu';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { useShellPlace } from './shell-place';
import { WorkList, type WorkDoors } from './work-list';

// The rail (#3701; design-reference-layout/system/shell.js rail(), the final round's places): the Company, the main places
// (Chats, Agents, Work, Inbox with what waits on the reader, Numbers), More, and at its foot Help, Settings and You. It
// replaces the sidebar's top, entries and foot (inventory FEATURES §1): what had no place of its own is in More, and the
// person row and the gear are You and Settings. Every place is a link, marked while its page is shown (app/sidebar-entry);
// More and You are menus, with the keys of every "More" menu (app/more-menu). On a phone the rail is the tab bar below.

type RailPerson={id:string,name:string,role:string};
type Rail={slug:string,company:string,companies:{slug:string,name:string}[],lead?:string,role:string,count?:number,person:RailPerson,installOwner:boolean,update?:ReactNode,work:string};
// `work`: where Work opens, the Plan board while the Company has it, else the Kanban board (app/c/[slug]/[[...section]]
// sends /work on the same way), so a press goes straight to the page: with the Plan board, to the board the person viewed
// last (#4547, lib/plan-board-open).
// `update`: the updates item (app/update-ready), at the rail's foot while it is always there to read an update by itself.

// Where each place opens: Chats the main Agent's Team chat (or a new chat while there is none), the others their page.
const placeHref=(slug:string,path:string,lead?:string)=>path==='chat'?(lead?`/c/${slug}/team/${lead}`:`/c/${slug}/chat`):`/c/${slug}/${path}`;
// What marks each place as the page shown (app/sidebar-entry): Chats any chat or Conversation and the main Agent's Team chat.
const placeEntry=(key:string,path:string,lead?:string)=>key==='chats'?(lead?`chat team/${lead}`:'chat'):key==='inbox'?'approvals':key==='agents'?'agents':path;

// The count of what waits on this person, orange only while something does (design-reference-layout: orange is waiting).
// It holds the count from the first read, nothing before it and 0 hidden, so a reader of the page finds the number the
// Inbox's name says.
// It pops once when more waits than before during a visit (useRisePop, #131).
export function InboxBadge({company,count}:{company:string,count?:number}) {
 const waiting=useWaitingCount(company,count);
 const pop=useRisePop(waiting);
 return <span className={`rail-badge${pop?' is-pop':''}`} aria-hidden="true" hidden={!waiting}>{waiting??''}</span>;
}

// How many Tasks Agents work on now and how many start next, on every board of the Company (#4908; Hermes Desktop's
// KanbanCount), from the read the Inbox's count already makes: quiet on Work, and nothing at zero.
function useGoing(company:string) {
 const cards=useEveryBoardCards(company).cards??[]; const on=(column:string)=>cards.filter(card=>card.column===column).length;
 return {running:on('running'),ready:on('ready')};
}

const kanban='work/kanban';
function Place({slug,company,keyName,path,label,icon,lead,count,work,person,tab=false}:{slug:string,company:string,person?:string,keyName:string,path:string,label:string,icon:ShellIconName,lead?:string,count?:number,work:string,tab?:boolean}) {
 const {t}=useI18n(); const waiting=useWaitingCount(company,count); const {running,ready}=useGoing(company); const going=keyName==='work'?running+ready:0;
 const named=keyName==='inbox'&&waiting?t('railInboxWaiting',waiting):going?t('railWorkGoing',running,ready):t(label);
 const plan=keyName==='work'&&work!==kanban;
 // Another person signed in, or the Plan board turned off, starts its list anew: nothing read before is shown to them.
 // Beside the rail's Work its list opens (#5147), which says what the tooltip does, and the tooltip would lie over it.
 const entry=(doors?:WorkDoors)=><SidebarEntry className={tab?'tab-item':'rail-item'} href={placeHref(slug,keyName==='work'&&!plan?work:path,lead)} {...plan?{open:openWork(slug),opening:placeHref(slug,work)}:{}} entry={placeEntry(keyName,path,lead)} aria-label={named} title={going&&!doors?.['aria-expanded']?named:undefined} data-place={keyName} {...doors}>
  <span className="rail-well"><ShellIcon name={icon}/>{keyName==='inbox'&&<InboxBadge company={company} count={count}/>}{going>0&&<span className="rail-badge rail-badge--quiet" aria-hidden="true">{going}</span>}</span><span className="rail-name">{t(label)}</span>
 </SidebarEntry>;
 return keyName==='work'&&person?<WorkList key={`${slug} ${person} ${plan}`} slug={slug} company={company} person={person} plan={plan} going={going?named:undefined}>{entry}</WorkList>:entry();
}

/** A menu the rail opens beside it (More, You), or above the tab bar on a phone: a button, then its items while open. */
function RailMenu({id,label,name,icon,face,className,warm,children}:{id:string,label:string,name:string,icon?:ShellIconName,face?:ReactNode,className:string,warm?:()=>void,children:(close:()=>void)=>ReactNode}) {
 const menu=useId();
 const {open,box,button,pop,close,keys,toggle,under}=useMoreMenu();
 return <div ref={box} className="rail-menu">
  <button ref={button} type="button" className={className} id={id} aria-label={label} aria-haspopup="menu" aria-expanded={under} aria-controls={open?menu:undefined} onClick={toggle} onPointerEnter={warm} onFocus={warm}>
   <span className="rail-well">{face??(icon&&<ShellIcon name={icon}/>)}</span><span className="rail-name">{name}</span>
  </button>
  {open&&<div ref={pop} className="menu more-menu__pop rail-pop" id={menu} role="menu" aria-label={label} onKeyDown={keys}>{children(()=>{ close(); })}</div>}
 </div>;
}

/** More (FEATURES §1 Foot and entries): the pages the rail has no place for, Connect apps and Customize; on a phone, the
 * rail's places its tab bar has no room for come first. */
export function RailMore({slug,role,tab=false}:{slug:string,role:string,tab?:boolean}) {
 const {t}=useI18n(); const {customize}=useSidebarView();
 const company=useAppsCompany()??''; const reader=useAppsReader(company); const counts=roleAtLeast(role,'contributor');
 return <RailMenu id={tab?'tab-more':'btn-more'} label={t('shellMoreButton')} name={t('shellMore')} icon="grid" className={tab?'tab-item':'rail-item'} warm={company&&counts?()=>warmApps(reader):undefined}>{close=><>
  {[...(tab?tabMorePlaces:[]),...railMore(role)].map(([path,label,icon])=><SidebarEntry key={path} className="menu__item" role="menuitem" entry={path} href={`/c/${slug}/${path}`} onClick={()=>close()}><ShellIcon name={icon}/><span className="menu__t">{t(label)}</span></SidebarEntry>)}
  <div className="menu__sep" role="separator"/>
  <AppsButton id={tab?'tab-apps':'btn-apps'} before={close} opener={()=>document.getElementById(tab?'tab-more':'btn-more')} showCount={counts}/>
  <button type="button" className="menu__item" role="menuitem" onClick={()=>{ const back=document.getElementById(tab?'tab-more':'btn-more'); close(); customize(back); }}><ShellIcon name="sort"/><span className="menu__t">{t('sbViewCustomize')}</span></button>
 </>}</RailMenu>;
}

/** You: Your profile and Your account, the person's own Settings pages (the sidebar's person row, #3418). */
function YouMenu({slug,person}:{slug:string,person:RailPerson}) {
 const {t}=useI18n();
 return <RailMenu id="btn-you" label={t('railYouLabel',person.name,person.role)} name={t('railYou')} face={<PersonFace person={person.id} name={person.name}/>} className="rail-item rail-you">{close=><>
  <Link className="menu__item" role="menuitem" id="btn-me" href={`/c/${slug}/settings?section=profile`} onClick={close}><ShellIcon name="user"/><span className="menu__t">{t('settingsProfile')}</span></Link>
  <Link className="menu__item" role="menuitem" href={`/c/${slug}/settings?section=account`} onClick={close}><ShellIcon name="shield"/><span className="menu__t">{t('settingsAccount')}</span></Link>
 </>}</RailMenu>;
}

export function ShellRail({slug,company,companies,lead,role,count,person,update,work}:Rail) {
 const {t}=useI18n(); const place=useShellPlace();
 const current=companies.find(one=>one.slug===slug);
 return <nav className="shell-rail" aria-label={t('navigation')}>
  <SidebarCompanyMenu companies={companies} slug={slug} section={switchedSection(place)} rail initial={current?.name.slice(0,1)??''}/>
  <div className="rail-nav">
   {railPlaces.map(([key,path,label,icon])=><Place key={key} slug={slug} company={company} keyName={key} path={path} label={label} icon={icon} lead={lead} count={count} work={work} person={person.id}/>)}
   <SidebarShown section="more"><RailMore slug={slug} role={role}/></SidebarShown>
  </div>
  <div className="rail-foot">
   {update}
   <Link className="rail-item" href={`/c/${slug}/settings?section=about`}><span className="rail-well"><ShellIcon name="help"/></span><span className="rail-name">{t('railHelp')}</span></Link>
   <SidebarEntry className="rail-item" id="btn-settings" href={`/c/${slug}/settings`} entry="settings" aria-label={t('settings')}><span className="rail-well"><ShellIcon name="gear"/></span><span className="rail-name">{t('settings')}</span></SidebarEntry>
   <YouMenu slug={slug} person={person}/>
  </div>
 </nav>;
}

/** The phone's tab bar (design-reference-layout: tabbar()): Chats, Work, Inbox, Agents and More, each 44px or more. */
export function ShellTabBar({slug,company,lead,role,count,work}:Omit<Rail,'companies'|'person'|'installOwner'|'update'>) {
 const {t}=useI18n();
 return <nav className="shell-tabbar" aria-label={t('railTabs')}>
  {tabPlaces.map(key=>{ const [,path,label,icon]=railPlaces.find(([one])=>one===key)!; return <Place key={key} tab slug={slug} company={company} keyName={key} path={path} label={label} icon={icon} lead={lead} count={count} work={work}/>; })}
  <RailMore slug={slug} role={role} tab/>
 </nav>;
}
