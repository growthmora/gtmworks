'use client';
// The Members' reactions under a message of a Team chat (#5083): each of the six with how many put it, and who, in a line over the
// chips while one is pointed at, has the keyboard, or was pressed. The Agent's own stays its own chip, with its face. They are put
// and taken off with the picker in the message's row (app/message-reactions.tsx).
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { locale } from '@/lib/i18n.mjs';
import { ShellIcon } from '@/components/shell-icon';
import type { MessageReaction } from '@/lib/conversations';
import { reactions, type Reaction } from '@/lib/message-reactions.mjs';
import { AgentReactionChip, reactionIcons, reactionNames } from '@/app/message-reactions';

export function TeamReactions({reaction,agent,face,c}:{reaction:MessageReaction,agent:string,face:string,c:(key:string,...values:unknown[])=>string}) {
 const {t}=useI18n(); const row=useRef<HTMLDivElement>(null);
 // Whose names are shown: `held` once a press asked for them, until another press, one outside, or Escape.
 const [shown,setShown]=useState<{of:Reaction,held:boolean,under:boolean}|null>(null); const held=shown?.held===true;
 useEffect(()=>{
  if(!held) return;
  const away=(event:PointerEvent)=>{ if(!row.current?.contains(event.target as Node)) setShown(null); };
  document.addEventListener('pointerdown',away); return ()=>document.removeEventListener('pointerdown',away);
 },[held]);
 // Over the row, or under it where the top of the chat is near.
 const placed=(of:Reaction,held:boolean)=>{ const at=row.current; return {of,held,under:!!at&&at.getBoundingClientRect().top-(at.closest('.transcript')?.getBoundingClientRect().top??0)<96}; };
 const near=(of:Reaction)=>{ const next=placed(of,false); setShown(was=>was?.held?was:next); }, far=()=>setShown(was=>was?.held?was:null);
 const given=reactions.flatMap(({id})=>{
  const mine=reaction.mine===id; const names=[...(mine?[t('teamChatReactedYou')]:[]),...(reaction.others??[]).filter(one=>one.reaction===id).map(one=>one.name||t('teamChatMember'))];
  return names.length?[{id,mine,names}]:[];
 });
 if(!given.length&&!reaction.agent) return null;
 const open=given.find(one=>one.id===shown?.of);
 return <div ref={row} className="rx-row rx-row--team" data-reactions onKeyDown={event=>{ if(event.key==='Escape'&&open) { event.stopPropagation(); setShown(null); } }}>
  {given.map(({id,mine,names})=><button key={id} type="button" className={`rx rx--team${mine?' has-own':''}`} aria-label={t('teamChatReacted',c(reactionNames[id]),names.length,new Intl.ListFormat(locale,{type:'conjunction'}).format(names))}
   data-reaction={id} data-count={names.length} data-own={mine||undefined} onPointerEnter={event=>{ if(event.pointerType==='mouse') near(id); }} onPointerLeave={event=>{ if(event.pointerType==='mouse') far(); }}
   onFocus={event=>{ if(event.currentTarget.matches(':focus-visible')) near(id); }} onBlur={far} onClick={()=>{ const next=placed(id,true); setShown(was=>was?.held&&was.of===id?null:next); }}>
   <ShellIcon name={reactionIcons[id]} className="rx__ic"/><span>{c(reactionNames[id])}</span><span className="rx__n">{names.length}</span></button>)}
  {reaction.agent&&<AgentReactionChip reaction={reaction.agent} agent={agent} face={face} c={c}/>}
  {open&&<p className={`rx-who${shown?.under?' is-under':''}`} aria-hidden="true">{open.names.map((name,at)=><bdi key={at}>{name}</bdi>)}</p>}
 </div>;
}
