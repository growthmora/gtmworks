import type { ReactNode } from 'react';
import { InfoTip } from './settings-info';
import { SettingsIcon } from './settings-icons';

// The Settings page's page head and section label (design-reference/app.js: sovHead, Label), kept apart from the
// page's data so a section in its own file, and a component test, draw the same ones. A page or a section carries no
// paragraph under its name (#614; DESIGN.md "Settings copy"): its explanation is `info`, behind the "i" after the name,
// and `meta` is one short muted fact beside the name, such as a count.
export const Head=({title,info,meta,extra}:{title:string,info?:ReactNode,meta?:ReactNode,extra?:ReactNode})=><header className="sov-head"><div className="sov-head__t"><div className="sov-head__row"><h3 className="sov-h" id="sov-h" tabIndex={-1}>{title}</h3>{info&&<InfoTip about={title} id="sov-h-info">{info}</InfoTip>}{meta&&<span className="sov-h-meta">{meta}</span>}</div></div>{extra}</header>;
export const Label=({id,info,about,infoId,children}:{id:string,info?:ReactNode,about?:string,infoId?:string,children:ReactNode})=><h4 className="dp-label" id={info?undefined:id}><span>{info?<span id={id}>{children}</span>:children}{info&&<InfoTip about={about??(typeof children==='string'?children:'')} id={infoId??`${id}-info`}>{info}</InfoTip>}</span></h4>;
// A part inside one of an Agent page's groups (#615): the same quiet label one level below the group's heading.
export const SubLabel=({id,info,infoId,children}:{id:string,info?:ReactNode,infoId?:string,children:ReactNode})=><h5 className="dp-label" id={info?undefined:id} tabIndex={-1}><span>{info?<span id={id}>{children}</span>:children}{info&&<InfoTip about={typeof children==='string'?children:''} id={infoId??`${id}-info`}>{info}</InfoTip>}</span></h5>;
// One of an Agent page's five groups (#615): its name once, its help beside it (#614), then its rows and parts. Its
// heading takes the focus when an address opens the page at it, as the search box does (#2063).
export const Group=({id,title,info,infoId,children}:{id:string,title:string,info?:ReactNode,infoId?:string,children:ReactNode})=><section className="set-group" aria-labelledby={id}>{info?<div className="set-group__row"><h4 className="set-group__h" id={id} tabIndex={-1}>{title}</h4><InfoTip about={title} id={infoId??`${id}-info`}>{info}</InfoTip></div>:<h4 className="set-group__h" id={id} tabIndex={-1}>{title}</h4>}{children}</section>;
// The note a reader who cannot change a section reads above it (#3404): who changes it, from the section's own permission
// (lib/settings-read-only.mjs), and that they see it read only.
export const ReadOnlyNote=({text}:{text:string})=><p className="ro-note"><SettingsIcon name="shield"/><span>{text}</span></p>;
// A settings row that cannot be changed (#3986, ADR 0073): a fact with its own quiet look, never a choice, a check list or
// a chevron. Every settings component draws a value its reader cannot change this way.
export const FactRow=({id,label,value,hint}:{id?:string,label:ReactNode,value:ReactNode,hint?:ReactNode})=>
 <div className="fact" data-fact="true" id={id}><span className="fact__l">{label}</span><span className="fact__v">{value}</span>{hint&&<span className="fact__h">{hint}</span>}</div>;
