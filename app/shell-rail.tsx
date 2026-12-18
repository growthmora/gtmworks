'use client';
import { useId, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { railMore, railPlaces, tabPlaces } from '@/lib/navigation';
import { useMoreMenu } from './more-menu';
import { SidebarEntry } from './sidebar-entry';
import { rememberOpener } from './settings-opener';
import { SidebarShown, useSidebarView } from './sidebar-view';
import { AppsButton } from './apps-sheet';
import { PersonFace } from './person-face';
import { useWaitingCount } from './approvals-count-pill';
import { SidebarCompanyMenu } from '@/components/paperclip/SidebarCompanyMenu';
import { useShellPlace } from './shell-place';

// The rail (#3701; design-reference-layout/system/shell.js rail(), the final round's places): the Company, the main places
// (Chats, Agents, Work, Inbox with what waits on the reader, Numbers), More, and at its foot Help, Settings and You. It
// replaces the sidebar's top, entries and foot (inventory FEATURES §1): what had no place of its own is in More, and the
// person row and the gear are You and Settings. Every place is a link, marked while its page is shown (app/sidebar-entry);
// More and You are menus, with the keys of every "More" menu (app/more-menu). On a phone the rail is the tab bar below.

export type RailPerson={id:string,name:string,role:string};
type Rail={slug:string,company:string,companies:{slug:string,name:string}[],lead?:string,role:string,count?:number,person:RailPerson,installOwner:boolean,update?:ReactNode};

// Where each place opens: Chats the main Agent's Team chat (or a new chat while there is none), the others their page.
const placeHref=(slug:string,path:string,lead?:string)=>path==='chat'?(lead?`/c/${slug}/team/${lead}`:`/c/${slug}/chat`):`/c/${slug}/${path}`;
// What marks each place as the page shown (app/sidebar-entry): Chats any chat or Conversation and the main Agent's Team chat.
const placeEntry=(key:string,path:string,lead?:string)=>key==='chats'?(lead?`chat team/${lead}`:'chat'):key==='inbox'?'approvals':key==='agents'?'agents':path;

function InboxBadge({company,count}:{company:string,count?:number}) {
 const waiting=useWaitingCount(company,count);
 return waiting?<span className="rail-badge" aria-hidden="true">{waiting}</span>:null;
}

function Place({slug,company,keyName,path,label,icon,lead,count,tab=false}:{slug:string,company:string,keyName:string,path:string,label:string,icon:ShellIconName,lead?:string,count?:number,tab?:boolean}) {
 const {t}=useI18n(); const waiting=useWaitingCount(company,count);
 const named=keyName==='inbox'&&waiting?t('railInboxWaiting',waiting):t(label);
 return <SidebarEntry className={tab?'tab-item':'rail-item'} href={placeHref(slug,path,lead)} entry={placeEntry(keyName,path,lead)} aria-label={named} data-place={keyName}>
  <span className="rail-well"><ShellIcon name={icon}/>{keyName==='inbox'&&<InboxBadge company={company} count={count}/>}</span><span className="rail-name">{t(label)}</span>
 </SidebarEntry>;
}

/** A menu the rail opens beside it (More, You), or above the tab bar on a phone: a button, then its items while open. */
function RailMenu({id,label,name,icon,face,className,children}:{id:string,label:string,name:string,icon?:ShellIconName,face?:ReactNode,className:string,children:(close:()=>void)=>ReactNode}) {
 const menu=useId();
 const {open,box,button,pop,close,keys,toggle,under}=useMoreMenu();
 return <div ref={box} className="rail-menu">
  <button ref={button} type="button" className={className} id={id} aria-label={label} aria-haspopup="menu" aria-expanded={under} aria-controls={open?menu:undefined} onClick={toggle}>
   <span className="rail-well">{face??(icon&&<ShellIcon name={icon}/>)}</span><span className="rail-name">{name}</span>
  </button>
  {open&&<div ref={pop} className="menu more-menu__pop rail-pop" id={menu} role="menu" aria-label={label} onKeyDown={keys}>{children(()=>{ close(); })}</div>}
 </div>;
}

/** More (FEATURES §1 Foot and entries): the pages the rail has no place for, Connect apps, the updates item and Customize. */
export function RailMore({slug,role,update,tab=false}:{slug:string,role:string,update?:ReactNode,tab?:boolean}) {
 const {t}=useI18n(); const {customize}=useSidebarView();
 return <RailMenu id={tab?'tab-more':'btn-more'} label={t('shellMoreButton')} name={t('shellMore')} icon="grid" className={tab?'tab-item':'rail-item'}>{close=><>
  {railMore(role).map(([path,label,icon])=><SidebarEntry key={path} className="menu__item" role="menuitem" entry={path} href={`/c/${slug}/${path}`} onClick={()=>close()}><ShellIcon name={icon}/><span className="menu__t">{t(label)}</span></SidebarEntry>)}
  <div className="menu__sep" role="separator"/>
  <AppsButton id={tab?'tab-apps':'btn-apps'} before={close} opener={()=>document.getElementById(tab?'tab-more':'btn-more')}/>
  {update}
  <button type="button" className="menu__item" role="menuitem" onClick={()=>{ const back=document.getElementById(tab?'tab-more':'btn-more'); close(); customize(back); }}><ShellIcon name="sort"/><span className="menu__t">{t('sbViewCustomize')}</span></button>
 </>}</RailMenu>;
}

/** You: Your profile and Your account, the person's own Settings pages (the sidebar's person row, #3418). */
function YouMenu({slug,person}:{slug:string,person:RailPerson}) {
 const {t}=useI18n();
 return <RailMenu id="btn-you" label={t('railYouLabel',person.name,person.role)} name={t('railYou')} face={<PersonFace person={person.id} name={person.name}/>} className="rail-item rail-you">{close=><>
  <Link className="menu__item" role="menuitem" id="btn-me" href={`/c/${slug}/settings?section=profile`} onClick={()=>{ rememberOpener('btn-you'); close(); }}><ShellIcon name="user"/><span className="menu__t">{t('settingsProfile')}</span></Link>
  <Link className="menu__item" role="menuitem" href={`/c/${slug}/settings?section=account`} onClick={()=>{ rememberOpener('btn-you'); close(); }}><ShellIcon name="shield"/><span className="menu__t">{t('settingsAccount')}</span></Link>
 </>}</RailMenu>;
}

export function ShellRail({slug,company,companies,lead,role,count,person,update}:Rail) {
 const {t}=useI18n(); const place=useShellPlace();
 const current=companies.find(one=>one.slug===slug);
 return <nav className="shell-rail" aria-label={t('navigation')}>
  <SidebarCompanyMenu companies={companies} slug={slug} section={place.chat?'home':place.section} rail initial={current?.name.slice(0,1)??''}/>
  <div className="rail-nav">
   {railPlaces.map(([key,path,label,icon])=><Place key={key} slug={slug} company={company} keyName={key} path={path} label={label} icon={icon} lead={lead} count={count}/>)}
   <SidebarShown section="more"><RailMore slug={slug} role={role} update={update}/></SidebarShown>
  </div>
  <div className="rail-foot">
   <a className="rail-item" href="/support" target="_blank" rel="noreferrer" aria-label={t('railHelpLabel')}><span className="rail-well"><ShellIcon name="help"/></span><span className="rail-name">{t('railHelp')}</span></a>
   <Link className="rail-item" id="btn-settings" href={`/c/${slug}/settings`} aria-label={t('settings')} onClick={()=>rememberOpener('btn-settings')}><span className="rail-well"><ShellIcon name="gear"/></span><span className="rail-name">{t('settings')}</span></Link>
   <YouMenu slug={slug} person={person}/>
  </div>
 </nav>;
}

/** The phone's tab bar (design-reference-layout: tabbar()): Chats, Work, Inbox, Agents and More, each 44px or more. */
export function ShellTabBar({slug,company,lead,role,count,update}:Omit<Rail,'companies'|'person'|'installOwner'>) {
 const {t}=useI18n();
 return <nav className="shell-tabbar" aria-label={t('railTabs')}>
  {tabPlaces.map(key=>{ const [,path,label,icon]=railPlaces.find(([one])=>one===key)!; return <Place key={key} tab slug={slug} company={company} keyName={key} path={path} label={label} icon={icon} lead={lead} count={count}/>; })}
  <RailMore slug={slug} role={role} update={update} tab/>
 </nav>;
}
