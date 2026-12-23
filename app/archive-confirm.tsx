'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import type { ArchiveStop, ArchiveStopKind } from '@/lib/archive-stops';
import './archive-confirm.css';

// The sentence of each line for a Card or a Conversation: {0} the Agent, {1} the Card's or the Conversation's title.
const itemSentences:Record<ArchiveStopKind,string>={run:'archiveStopRun',question:'archiveStopQuestion',permission:'archiveStopPermission',hand:'archiveStopHand',approval:'archiveStopApproval'};

// The one confirmation of archiving Cards (#671, #672) and Conversations (#674)
// (design-reference-card: cwConfirm, #cw-confirm, .cf-list, .cf-row): shown only when something stops, under its
// `heading`, it names each thing, one line each, with the face of the Agent it is about, and asks once for everything
// being archived. The face is the one history draws (#702): a removed Agent's kept look, a record that names no Agent
// but keeps a name that name's first letter, and none for an Agent hidden from the reader. Each line reads {0} the Agent ("An Agent" when hidden) and {1} what it is about,
// quoted: "… on “title”". Cancel has the keyboard
// first, as in the reference; Cancel, Escape or a press outside archives nothing, and "Archive and stop" archives. The
// dialog is the reference's native one, over the Card's sheet when that is open, and the keyboard goes back where it was
// when it closes. The Fallback model's apply (#937) asks with the same dialog: `lead` says what happens above the list,
// `sentence` gives each line its own words (there, the Agent's name alone) and `confirmLabel` names its own action. With
// `heads` (the board's Tasks, #4457) what stops is said once above the lines it is true of, and each line is the title and
// its Agent. `more` is what follows the list.
export function ArchiveConfirm({stops,heading,sentence,lead,more,heads,confirmLabel,confirm,cancel}:{stops:ArchiveStop[],heading:string,heads?:Record<ArchiveStopKind,string>,more?:ReactNode,sentence?:(stop:ArchiveStop,agent:string)=>string,lead?:ReactNode,confirmLabel?:string,confirm:()=>void,cancel:()=>void}) {
 const {t}=useI18n();
 const box=useRef<HTMLDialogElement>(null); const chosen=useRef(false); const pressed=useRef(false);
 useLayoutEffect(()=>{ const dialog=box.current; if(dialog&&!dialog.open) dialog.showModal(); },[]);
 const close=(go:boolean)=>{ chosen.current=go; box.current?.close(); };
 const quoted=(title:string)=><>“<bdi>{title}</bdi>”</>;
 const words=sentence??((stop:ArchiveStop,agent:string)=>t(itemSentences[stop.kind],agent,'{1}'));
 const line=(stop:ArchiveStop)=>{ const [before,after]=words(stop,stop.agent||t('archiveStopAnAgent')).split('{1}');
  return after===undefined?<>{before}</>:<>{before}{quoted(stop.title)}{after}</>; };
 const row=(stop:ArchiveStop,index:number)=><li key={`${stop.about}:${stop.kind}:${stop.agent_id??''}:${index}`} className="cf-row">
  <span className="cf-face" aria-hidden="true">{stop.kind==='approval'?<span className="cf-mark"><ShellIcon name="review"/></span>:stop.agent_id||stop.agent?<AgentFace agent={stop.agent_id} name={stop.agent??undefined} size={24}/>:<span className="cf-mark"><ShellIcon name="spark"/></span>}</span>
  <span className="cf-t">{heads?<>{quoted(stop.title)}{stop.kind!=='approval'&&<> · <bdi>{stop.agent||t('archiveStopAnAgent')}</bdi></>}</>:line(stop)}</span></li>;
 const kinds=[...new Set(stops.map(stop=>stop.kind))];
 return <dialog ref={box} className="gw modal modal--sm cf-dlg" aria-labelledby="cf-title"
  onMouseDown={event=>{ pressed.current=event.target===event.currentTarget; }}
  onMouseUp={event=>{ const onSurface=pressed.current&&event.target===event.currentTarget; pressed.current=false; if(onSurface) close(false); }}
  onClose={()=>chosen.current?confirm():cancel()}
  // Escape closes this question only: React listens on the document, as does a window drawn under it (Settings closes
  // on Escape), so the key is taken before that window's own listener sees it.
  onKeyDown={event=>{ if(event.key==='Escape'&&!event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); event.nativeEvent.stopImmediatePropagation(); close(false); } }}>
  <div className="modal__inner">
   <header className="modal__head"><div className="modal__titles"><h2 className="modal__title" id="cf-title">{heading}</h2></div></header>
   <div className="modal__body">{lead}{heads?kinds.map(kind=><section key={kind} aria-label={heads[kind]}><p>{heads[kind]}</p><ul className="cf-list">{stops.filter(stop=>stop.kind===kind).map(row)}</ul></section>)
    :<ul className="cf-list">{stops.map(row)}</ul>}{more}</div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" autoFocus onClick={()=>close(false)}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" onClick={()=>close(true)}>{confirmLabel??t('archiveAndStop')}</button></footer>
  </div>
 </dialog>;
}
