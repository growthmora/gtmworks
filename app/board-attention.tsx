'use client';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { counted } from '@/lib/i18n.mjs';
import type { BoardCard } from '@/app/board-read';
import { useWarningWords } from '@/app/board-card';
import { quoted } from '@/lib/bidi';

// The attention strip above the board's columns (spec #2118, #2156; the Engine's own page: AttentionStrip and
// collectDiagTasks): every Task the Engine flags with a warning, the worst severity first and, among equals, the latest
// warning first, as one line that says how many need attention. It is closed to begin with; "Show" opens one row for each,
// with its title, which opens the Task's window, its Agent and what is wrong; a row draws its severity only where the rows
// differ in it, as the strip's own icon says it for all (#4457). "Hide" closes the rows and
// the cross hides the strip until the page is loaded again (the board keeps that, so the archived view does not bring it back). The Tasks are the ones this reader sees (the board's own
// read), with no filter of the board's applied, so a search never hides a Task that needs attention.
const rank={warning:1,error:2,critical:3} as const;

/** The Tasks the Engine flags, as the strip lists them. */
function flagged(cards:BoardCard[]):BoardCard[] {
 return cards.filter(card=>card.warnings&&card.warnings.count>0)
  .sort((a,b)=>rank[b.warnings!.severity]-rank[a.warnings!.severity]||b.warnings!.latestAt-a.warnings!.latestAt);
}

export function AttentionStrip({cards,onOpen,dismissed,onDismiss}:{cards:BoardCard[],onOpen:(id:string)=>void,dismissed:boolean,onDismiss:()=>void}) {
 const {t}=useI18n();
 const warned=useWarningWords();
 const [expanded,setExpanded]=useState(false);
 const list=flagged(cards);
 if(dismissed||!list.length) return null;
 const worst=list.reduce<keyof typeof rank>((now,card)=>rank[card.warnings!.severity]>rank[now]?card.warnings!.severity:now,'warning');
 const mixed=list.some(card=>card.warnings!.severity!==worst);
 return <div className={`attn attn--${worst}`} role="region" aria-label={t(...counted('boardAttention',list.length))}>
  <div className="attn__bar">
   <span className="attn__icon" aria-hidden="true"><ShellIcon name="alert"/></span>
   <span className="attn__text" role="status">{t(...counted('boardAttention',list.length))}</span>
   <button type="button" className="link-btn" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{t(expanded?'boardAttentionHide':'boardAttentionShow')}</button>
   <button type="button" className="ib ib--sm" aria-label={t('boardAttentionDismiss')} title={t('boardAttentionDismiss')} onClick={onDismiss}><ShellIcon name="x"/></button>
  </div>
  {expanded&&<ul className="attn__list">
   {list.map(card=>{ const warnings=card.warnings!;
    return <li key={card.id} className={`attn__row attn__row--${warnings.severity}`} data-card={card.id}>
     {mixed&&<span className={`kt-warn kt-warn--${warnings.severity}`} role="img" aria-label={warned.summary(warnings)} title={warned.summary(warnings)}><ShellIcon name="alert"/></span>}
     <div className="attn__what"><button type="button" className="attn__title authored-title" dir="auto" aria-label={t('boardAttentionOpenTask',card.title)} onClick={()=>onOpen(card.id)}>{card.title}</button>
     <span className="attn__meta"><bdi>{card.agent?.name??t('boardNoAgent')}</bdi> · {warnings.kinds.length?warnings.kinds.map(warned.kind).join(', '):t('boardKindOther')}</span></div>
    </li>; })}
  </ul>}
 </div>;
}

/**
 * The strip of what waits on the reader (#3705; design-reference-layout: Work › Kanban's `.attn`): how many Tasks wait on
 * their answer or decision and the first one's title, in the waiting colour, with Open, which opens that Task's window,
 * and Hide, which folds the strip to one quiet line with Show until the page is loaded again. Nothing when none waits.
 * The Tasks are the board's own read, with no filter of the board's applied.
 */
export function WaitsStrip({cards,onOpen}:{cards:BoardCard[],onOpen:(id:string)=>void}) {
 const {t}=useI18n();
 const [hidden,setHidden]=useState(false);
 const mine=cards.filter(card=>card.waits?.mine);
 if(!mine.length) return null;
 if(hidden) return <div className="waits-strip is-quiet" role="region" aria-label={t(...counted('boardWaitsQuiet',mine.length))}>
  <span className="waits-strip__t">{t(...counted('boardWaitsQuiet',mine.length))}</span>
  <button type="button" className="btn btn--secondary btn--sm" aria-expanded={false} onClick={()=>setHidden(false)}>{t('boardAttentionShow')}</button>
 </div>;
 const first=mine[0];
 return <div className="waits-strip" role="region" aria-label={t(...counted('boardWaitsQuiet',mine.length))}>
  <span className="waits-strip__dot" aria-hidden="true"/>
  <span className="waits-strip__t"><b>{t(...counted('boardWaitsQuiet',mine.length))}:</b> {quoted(first.title)}</span>
  <button type="button" className="btn btn--secondary btn--sm" aria-label={t('boardAttentionOpenTask',first.title)} onClick={()=>onOpen(first.id)}>{t('boardAttentionOpen')}</button>
  <button type="button" className="btn btn--sm waits-strip__hide" aria-expanded={true} onClick={()=>setHidden(true)}>{t('boardAttentionHide')}</button>
 </div>;
}
