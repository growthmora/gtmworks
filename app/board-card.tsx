'use client';
import { useEffect, useState, type AnchorHTMLAttributes, type CSSProperties, type MouseEvent } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import type { CardSymbol } from '@/lib/board-columns.mjs';
import type { BoardCard } from '@/app/board-read';
import { CardLineName, useLineWords } from '@/app/card-line';
import { counted } from '@/lib/i18n.mjs';
import { ageWords, forWords } from '@/lib/board-age.mjs';

// One shape, one colour and one name for each state (design-reference-card: SYMS); the name is the tooltip and what
// assistive technology reads. "On you" (the hand) marks a Card that waits on the reader (#841).
type SymbolKind=CardSymbol['kind']|'onYou';
const symbols:{[kind in SymbolKind]:{icon?:ShellIconName,tone:'ok'|'wait'|'bad'|'mute'}}={
 working:{tone:'ok'},question:{icon:'ask',tone:'wait'},review:{icon:'needsReview',tone:'wait'},reviewFailed:{icon:'needsReview',tone:'wait'},failed:{icon:'alert',tone:'bad'},stopped:{icon:'stop',tone:'mute'},scheduled:{icon:'clock',tone:'mute'},waits:{icon:'hourglass',tone:'mute'},
 // A review's outcome, which only the Card's own read knows (#839): no board Card carries one.
 sentBack:{icon:'sendBack',tone:'mute'},passed:{icon:'passed',tone:'ok'},
 onYou:{icon:'hand',tone:'wait'},
};
const symbolKey={working:'symWorking',question:'symQuestion',review:'symReview',reviewFailed:'symReviewFailed',failed:'symFailed',stopped:'symStopped',scheduled:'symScheduled',sentBack:'symSentBack',passed:'symPassed',onYou:'symOnYou'} as const;

// A Task's box (the Engine's own page: the card's checkbox): `chosen`, and what a press does, which reads Shift for a range.
type Pick={chosen:boolean,label:string,flip:(event:MouseEvent<HTMLInputElement>)=>void}|null;
type LinkProps=Omit<AnchorHTMLAttributes<HTMLAnchorElement>,'className'|'dir'|'href'|'onClick'|'children'>&{'data-more-focus'?:string};

/**
 * What a Card of the Engine's board says of itself for assistive technology (design-reference-card: kcardHTML's aria):
 * its title, the board it is on when the place reads every board (#3338), its column, its symbols with the hand when it
 * waits on the reader (#841), whom it waits on in Waiting on you when that is someone else, its Assignee, its Business
 * line (#1158) and its comments.
 */
export function useCardLabel(columnName:(column:string)=>string,waitingPage=false) {
 const {t}=useI18n();
 const lineWords=useLineWords();
 const warningWords=useWarningWords();
 return (card:BoardCard)=>{
  const who=card.agent?.name||t('boardCardNoOne');
  const comments=t(...counted('boardCardComments',card.comments));
  const waitsOn=waitingPage&&card.waits&&!card.waits.mine?card.waits.person?t('boardWaitingOn',card.waits.person.name.trim().split(/\s+/)[0]||card.waits.person.name):t(card.waits.writers?'boardWaitingWriters':'boardWaitingLeads'):'';
  const warned=card.warnings&&card.warnings.count>0?warningWords.summary(card.warnings):'';
  const stale=card.quiet?t('boardTileQuiet'):card.held?t('boardTileHeld'):card.stale?t(card.stale==='red'?'boardStaleRed':'boardStaleAmber'):'';
  return [card.title,card.board?`${t('board')}: ${card.board.name}`:'',columnName(card.column),...symbolsOf(card).map(symbol=>symbolName(t,symbol)),warned,stale,waitsOn,t('boardCardAssignee',who),blockWords(t,card),card.needsAssignee?t('boardCardNeedsAssignee'):takerOf(t,card),card.line?`${t('businessLine')}: ${lineWords(card.line)}`:'',card.comments?comments:''].filter(Boolean).join(' · ');
 };
}
// What a column's own name already says of every Task in it: its tiles do not draw it again (#4457); their names keep it.
const columnSays:Record<string,CardSymbol['kind']>={running:'working',scheduled:'scheduled'};
// A block the Agent asked nothing with is said by its own words (`blockKey`), never as a question.
const symbolOf=(card:BoardCard)=>card.symbol?.kind==='question'&&card.blockKind&&card.blockKind in blockKey?null:card.symbol;
const symbolsOf=(card:BoardCard):(CardSymbol|{kind:'onYou'})[]=>[...symbolOf(card)?[symbolOf(card)!]:[],...card.waits?.mine?[{kind:'onYou'} as const]:[]];
const symbolName=(t:(key:string,...values:unknown[])=>string,symbol:CardSymbol|{kind:'onYou'})=>symbol.kind==='waits'?t(...counted('symWaitsN',symbol.count)):t(symbolKey[symbol.kind]);

// What kind of block holds a blocked Task (#4908), as its Agent named it to the Engine (hermes_cli/kanban_db.py BLOCK_KINDS).
// One that needs a person's input is the question its symbol already says.
const blockKey:Record<string,string>={capability:'boardBlockReach',transient:'boardBlockError',dependency:'boardBlockWork'};
const blockWords=(t:(key:string)=>string,card:BoardCard)=>card.blockKind&&blockKey[card.blockKind]?t(blockKey[card.blockKind]):'';
// The default Agent that will take a Ready Task with none (#4908), by name where the reader sees it.
const takerOf=(t:(key:string,...values:unknown[])=>string,card:BoardCard)=>card.taker?card.taker.name?t('boardTaker',card.taker.name):t('boardTakerDefault'):'';
// The first line of what a Task says of itself (#4908): what came of it, else its latest summary, else what was asked, without
// its Markdown marks. It is the title's tooltip: drawn on each tile it crowded a full board at both sizes.
const firstWords=(card:BoardCard)=>[card.result,card.summary,card.description].flatMap(text=>text?.split('\n').map(line=>line.replace(/^[\s#>*+-]+|[*`]+/g,'').trim()).find(Boolean)??[])[0]?.slice(0,200);

// The words for a warning's severity, and for each kind of warning the Engine raises (kanban_diagnostics.py): a kind the
// pinned Engine does not name here is shown as its own words.
const severityKey={warning:'boardSevWarning',error:'boardSevError',critical:'boardSevCritical'} as const;
const kindKey:Record<string,string>={hallucinated_cards:'boardKindHallucinatedCards',triage_aux_unavailable:'boardKindTriageAuxUnavailable',prose_phantom_refs:'boardKindProsePhantomRefs',
 repeated_failures:'boardKindRepeatedFailures',repeated_crashes:'boardKindRepeatedCrashes',review_dependency_deadlock:'boardKindReviewDependencyDeadlock',running_with_open_parents:'boardKindRunningWithOpenParents',
 stuck_in_blocked:'boardKindStuckInBlocked',block_unblock_cycling:'boardKindBlockUnblockCycling',stranded_in_ready:'boardKindStrandedInReady',stale_running:'boardKindStaleRunning'};
/** What a Task's warnings say, for a tooltip and for assistive technology: how many, and the worst one's severity. */
export function useWarningWords() {
 const {t}=useI18n();
 return {
  summary:(warnings:NonNullable<BoardCard['warnings']>)=>`${t(...counted('boardCardWarnings',warnings.count))} · ${t(severityKey[warnings.severity])}`,
  kind:(kind:string)=>Object.hasOwn(kindKey,kind)?t(kindKey[kind]):kind.replaceAll('_',' '),
 };
}

// Each minute that goes by, told to every Task's age on the page (#4216): one timer while any is drawn. An age worked out from
// the Task alone is kept for as long as the Task is drawn, and would say "10 sec. ago" all day.
const everyMinute=60000;
const minuteFollowers=new Set<()=>void>();
let minuteTimer:ReturnType<typeof setInterval>|undefined;
function followMinute(listener:()=>void) {
 minuteFollowers.add(listener);
 minuteTimer??=setInterval(()=>minuteFollowers.forEach(one=>one()),everyMinute);
 return ()=>{ minuteFollowers.delete(listener); if(!minuteFollowers.size) { clearInterval(minuteTimer); minuteTimer=undefined; } };
}
/** How long ago a Task was made, or how long its Run has worked (`run`, #4908), counted on while it is drawn; nothing when the
 * Engine gave no time. */
function TaskAge({at,run}:{at:number|null|undefined,run?:number|null}) {
 const {t,locale}=useI18n();
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>followMinute(()=>setNow(Date.now())),[]);
 const worked=forWords(run,locale,now);
 if(worked) return <span className="kt-age kt-run" title={t('boardTileWorking',worked)}>{worked}</span>;
 const age=ageWords(at,locale,now);
 return age?<span className="kt-age" title={t('boardCardAge',age)}>{age}</span>:null;
}

/** A press on a mark of a tile is a press on its Task (#5185): the marks stand above the title's link, which covers the tile, for
 * their tooltips (app/board.css). It goes to the link with the keys held, which choose the Task on the board or open a tab. */
const onTask={onClick:({currentTarget,nativeEvent:press}:MouseEvent<HTMLElement>)=>{
 currentTarget.closest('.kcard')?.querySelector('.kcard__title')?.dispatchEvent(new globalThis.MouseEvent('click',{bubbles:true,cancelable:true,view:window,detail:press.detail,
  shiftKey:press.shiftKey,ctrlKey:press.ctrlKey,metaKey:press.metaKey,altKey:press.altKey}));
}};
/** So is a press the tile itself takes: one made in the moment it is scrolled into sight, before its inside is laid out (#5319). */
export const onTile={onClick:(event:MouseEvent<HTMLElement>)=>{ if(event.target===event.currentTarget) onTask.onClick(event); }};

/**
 * What a tile of the Engine's board draws inside it (spec #831, #834, #2156; the Engine's own page: TaskCard; in the new
 * layout, design-reference-layout: Work › Kanban's task tile, #3705): its title, which opens it, the symbol of what it is
 * doing and its priority when above 0; below, its Agent's face and name ("Needs an Agent" in its place when it is Ready with
 * no Agent), a tag when it waits on a person by name, or on the reader with no question or review symbol to say it (that
 * symbol is in the waiting colour only when it waits on the reader, #4457), "Stale" when it sat too long and waits on no one here,
 * "Quiet" when its Run's worker has gone silent, what kind of block holds it (#4908),
 * its warning badge, its Business line when it has one (#1158; a Task of the whole Company says nothing, #4457), the board
 * it is on where the place reads every board (#3338), its comments, the Tasks it is linked to and its age, or how long its Run has worked while it runs; then its
 * children done of all, with a bar. In a lane (`inLane`) the lane's head names the Agent, so its tiles do not (#4457).
 * Each count shows only above zero. `pick` draws the box that chooses it for the bulk bar (#2160), at the tile's end
 * corner, shown on hover, on focus and once chosen; `link` adds to the title's link what the board's drag and keyboard
 * moves need (#837).
 */
export function BoardCardBody({card,href,open,pick=null,link,inLane=false}:{card:BoardCard,href:string,inLane?:boolean,open?:(event:MouseEvent<HTMLAnchorElement>)=>void,pick?:Pick,link?:LinkProps}) {
 const {t}=useI18n();
 const warned=useWarningWords();
 const who=card.agent?.name||t('boardCardNoOne');
 const comments=t(...counted('boardCardComments',card.comments));
 const symbol=symbolOf(card); const block=blockWords(t,card);
 const shown=symbol&&symbol.kind!==columnSays[card.column]?[symbol]:[];
 const {warnings,progress}=card;
 const priority=card.priority??0; const linked=card.linked??0;
 const waits=card.waits;
 // What waits on the reader is said once: by the question or review symbol or by what blocks it, in the waiting colour, or by a tag when it has neither.
 const asks=symbol?.kind==='question'||symbol?.kind==='review'||symbol?.kind==='reviewFailed';
 const waitTag=waits?.mine?asks||block?null:<span className="kt-tag kt-tag--wait" data-sym="onYou">{t('boardTileWaitingYou')}</span>
  :waits?.person?<span className="kt-tag kt-tag--on">{t('boardWaitingOn',waits.person.name.trim().split(/\s+/)[0]||waits.person.name)}</span>:null;
 return <>
  <span className="kt-head">
   <a {...link} className="kcard__title authored-title" dir="auto" href={href} title={firstWords(card)} onClick={open}><strong>{card.title}</strong></a>
   {shown.length>0&&<span className="kt-syms">{shown.map(symbol=>{ const look=symbols[symbol.kind]; const mine=asks&&!!waits?.mine;
    const name=mine&&symbol.kind!=='reviewFailed'?t(symbol.kind==='question'?'boardTileWaitingAnswer':'boardTileWaitingReview'):symbolName(t,symbol);
    return <span key={symbol.kind} className={`sym sym--${asks&&!mine?'mute':look.tone}`} data-sym={symbol.kind} data-mine={mine||undefined} role="img" aria-label={name} title={name}>
     {look.icon?<ShellIcon name={look.icon}/>:<span className="sym__dot"/>}{symbol.kind==='waits'&&symbol.count>1&&<span className="sym__n num" aria-hidden="true">{symbol.count}</span>}</span>; })}</span>}
   {priority>0&&<span {...onTask} className={`kt-pri num${priority>=3?' is-high':''}`} title={t('boardCardPriority',priority)}>{t('boardCardPriorityBadge',priority)}</span>}
  </span>
  <span className="kcard__foot" {...onTask}>
   {!inLane&&<span className="kt-agent"><span className="kt-face" title={who}>{card.agent?<AgentFace agent={card.agent.id} size={16}/>:<span className="cw-noone" style={{'--av':'16px'} as CSSProperties} aria-hidden="true"/>}</span>
   {!card.needsAssignee&&<span className="kt-who" dir="auto">{card.agent?card.agent.name:takerOf(t,card)||t('boardNoAgent')}</span>}</span>}
   {card.needsAssignee&&<span className="kt-needs" title={t('boardCardNeedsAssigneeHint')}>{t('boardCardNeedsAssignee')}</span>}
   {waitTag}
   {block&&<span className={`kt-tag kt-block${waits?.mine?' kt-tag--wait':''}`} title={waits?.mine?t('boardTileWaitingYou'):undefined}>{block}</span>}
   {card.quiet&&<span className="kt-tag kt-tag--quiet" title={t('boardTileQuietHint')}>{t('boardTileQuiet')}</span>}
   {card.held&&<span className="kt-tag kt-tag--quiet" title={t('boardTileHeldHint')}>{t('boardTileHeld')}</span>}
   {card.stale&&!card.quiet&&!card.held&&!waits?.mine&&<span className={`kt-tag kt-tag--stale is-${card.stale}`} title={t(card.stale==='red'?'boardStaleRed':'boardStaleAmber')}>{t('boardTileStale')}</span>}
   {warnings&&warnings.count>0&&<span className={`kt-warn kt-warn--${warnings.severity}`} role="img" aria-label={warned.summary(warnings)} title={warned.summary(warnings)}><ShellIcon name="alert"/></span>}
   {card.line&&card.line.kind!=='whole'&&<CardLineName line={card.line} icon={false} className="kt-line"/>}
   {card.board&&<span className="kt-board" title={`${t('board')}: ${card.board.name}`}><ShellIcon name="board"/><bdi>{card.board.name}</bdi></span>}
   {card.comments>0&&<span className="kt-m kt-comments" title={comments}><ShellIcon name="chat"/><span className="num">{card.comments}</span></span>}
   {linked>0&&<span className="kt-m kt-links" title={t(...counted('boardCardLinks',linked))}><ShellIcon name="link"/><span className="num">{linked}</span></span>}
   <TaskAge at={card.createdAt} run={card.runAt}/>
  </span>
  {progress&&<span className="kt-progress" {...onTask}><span className="kt-bar" aria-hidden="true"><i style={{'--p':progress.total?progress.done/progress.total:0} as CSSProperties}/></span>
   <span className={`kt-prog num${progress.done===progress.total?' kt-prog--full':''}`} title={t(progress.total===1?'boardCardProgressOne':'boardCardProgress',progress.done,progress.total)}>{progress.done}/{progress.total}</span></span>}
  {pick&&<label className="kt-pick-hit"><input type="checkbox" className="kt-pick" checked={pick.chosen} aria-label={pick.label} onChange={()=>{}} onClick={pick.flip}/></label>}
 </>;
}

/** A Task of the Engine's board as a tile of its own, outside the board's columns: in Waiting on you (#841). */
export function BoardCardTile({card,href,open,columnName}:{card:BoardCard,href:string,open?:(event:MouseEvent<HTMLAnchorElement>)=>void,columnName:(column:string)=>string}) {
 const label=useCardLabel(columnName,true);
 return <article className="kcard card" data-card={card.id} data-mine={card.waits?.mine||undefined} data-stale={card.stale||undefined} aria-label={label(card)}><BoardCardBody card={card} href={href} open={open}/></article>;
}
