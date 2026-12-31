import { Fragment, type ReactNode } from 'react';
import { i18n } from '@/lib/i18n.mjs';
import Link from '@/lib/link';
import { Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbPage, BreadcrumbSeparator } from '@/components/paperclip/ui/breadcrumb';
import { PageFrame, type PageHolds } from './frame';
import { PageMarks } from './shell-place';
import { TabName } from '@/app/tab-name';
type Crumb={label:string,href?:string};

// A page of a Company inside the Shell its layout draws (#789): its top bar with its title, or the trail of its crumbs,
// and its content. `agent` and `card` name what the address does not say of the page, for the sidebar's marks: the Agent
// of the open chat or Conversation, the Card open over the board.
// `tabs`: the page's own tabs in its head, in place of its title (the Work page's Plan and Kanban, #3701).
// `heading`: the page's own title in its head, drawn by the page (Inbox's, which says what is there, #3706).
// `holds`: what the page holds that its frame is styled by (app/frame.tsx), said here so the server's draw is right.
// `shown`: the title as the two heads draw it, where it has a name in it (namedTitle, lib/bidi.tsx).
// The browser tab says the page's name (#5418): `tabName`, else the last of its crumbs, else its title.
export default async function Page({title,shown,tabName,crumbs,agent,card,actions,tabs,heading,back,holds,children}:{title:string,shown?:ReactNode,tabName?:string,crumbs?:Crumb[],agent?:string,card?:number,actions?:ReactNode,tabs?:ReactNode,heading?:ReactNode,back?:ReactNode,holds?:PageHolds,children:ReactNode}) {
 const {t}=i18n();
 // Paperclip BreadcrumbBar: a trail of two or more crumbs replaces the single page title. Rendered on the server so it adds no route JavaScript.
 const breadcrumb=crumbs&&crumbs.length>1?<div className="heading m-0 min-w-0 flex-1 overflow-hidden"><Breadcrumb aria-label={t('breadcrumb')} className="min-w-0 overflow-hidden"><BreadcrumbList className="flex-nowrap">{crumbs.map((crumb,index)=>{const last=index===crumbs.length-1;return <Fragment key={index}>{index>0&&<BreadcrumbSeparator/>}<BreadcrumbItem className={last?'min-w-0':'shrink-0'}>{last||!crumb.href?<BreadcrumbPage className="truncate"><bdi>{crumb.label}</bdi></BreadcrumbPage>:<Link className="hover:text-foreground transition-colors" href={crumb.href}><bdi>{crumb.label}</bdi></Link>}</BreadcrumbItem></Fragment>;})}</BreadcrumbList></Breadcrumb></div>:undefined;
 return <><PageMarks agent={agent} card={card}/><TabName name={tabName??(breadcrumb?crumbs!.at(-1)!.label:title)}/><PageFrame title={title} shown={shown} breadcrumb={heading??(tabs?<div className="heading m-0 min-w-0 flex items-center"><h1 className="sr-only">{title}</h1>{tabs}</div>:breadcrumb)} actions={actions} back={back} holds={holds}>{children}</PageFrame></>;
}
