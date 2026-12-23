'use client';
import type { ReactNode } from 'react';
import { SettingsIcon } from './settings-icons';

// The part of a list row that opens it in place (#4465): the row's name and its one grey line, with a chevron that says
// whether it is open. The row's own action (a switch, "Run now", "Give a key") stays beside it, and what waits one press
// away is drawn under it in the element `controls` names, kept in the page while hidden so what is typed or being saved
// there outlives a close. `id` names the title, which other controls of the row may point at.
export function RowOpener({id,title,line,open,onOpen,controls}:{id:string,title:ReactNode,line?:ReactNode,open:boolean,onOpen:()=>void,controls:string}) {
 return <button type="button" className="row-open" id={`${id}-more`} aria-expanded={open} aria-controls={controls} aria-labelledby={id} aria-describedby={line?`${id}-line`:undefined} onClick={onOpen}>
  <span className="panel-row__text"><span className="panel-row__t" id={id}>{title}</span>{line&&<span className="panel-row__d" id={`${id}-line`}>{line}</span>}</span>
  <RowChevron/>
 </button>;
}
export const RowChevron=()=><span className="row-open__chev" aria-hidden="true"><SettingsIcon name="down"/></span>;
