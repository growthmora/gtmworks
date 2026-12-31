'use client';
// What a reader reads stays where it is on their screen as the rows of an Agent's work come in and fold away over it (#5811): the
// Turn's card (app/turn-work.tsx) grows and folds with no press of theirs, in both chats and on the page of a Routine's run. One at a
// chat's end is kept there by the page (scroll-place.ts, the Team chat's team-place.ts) and is left to it, unless the text is in
// their hand. Browsers hold a place by themselves, but some not at all, and none does where what is under it grew too short to reach it.
import { Component, type ReactNode, type RefObject } from 'react';
import { fromEnd, giveRoom, inHand, trimRoom } from '@/app/conversation/scroll-place';

/** What the reader reads (`what`) and how far its top is from the top of what scrolls (`view`); the ones after it stand in once it is gone. */
type Reading={view:HTMLElement,marks:{what:Element,gap:number}[]};

/** The first thing in view that is not a row of the live card, whose rows come and go; then the first row in view, and the card's line. */
function readingIn(root:HTMLElement,near:number):Reading|null {
 const view=root.closest<HTMLElement>('.transcript, .app-content'); if(!view||!root.querySelector(':scope > [data-live], :scope > .steps.is-going')) return null;
 if(fromEnd(view)<near&&!inHand(view)) return null;
 const box=view.getBoundingClientRect();
 // A chat's head covers the top of its transcript.
 const top=box.top+(view.matches('.transcript')&&Number.parseFloat(getComputedStyle(view).getPropertyValue('--gw-head-h'))||0);
 const seen=(what:Element)=>{ const at=what.getBoundingClientRect(); return at.height>1&&at.bottom>top&&at.top<box.bottom; };
 const parts=[...root.children].flatMap(each=>each.matches('[data-live]')?[...each.children]:[each]).flatMap(part=>part.matches('.steps')?[...part.children]:[part]);
 const card=parts.find(part=>part.matches('.steps__list')&&seen(part));
 const marks=[parts.find(part=>!part.matches('.steps__list')&&seen(part)),card&&[...card.children].find(seen)].flatMap(what=>what?[{what,gap:what.getBoundingClientRect().top-box.top}]:[]);
 // Rows alone were in view: once they fold, the line that says what they were takes their place.
 if(card) marks.push({what:card.parentElement!.firstElementChild!,gap:top-box.top});
 return {view,marks};
}

/** Holds the reader's place in what `root` holds, its turns or a run's parts, each time `work` is another string: one for each change
 * of the live rows. `near`: how far from the end a reader is still at it, and kept there by the page. */
export class HeldWork extends Component<{root:RefObject<HTMLElement|null>,work:string,near:number,children:ReactNode}> {
 left:(()=>void)|null=null;
 getSnapshotBeforeUpdate(was:HeldWork['props']):Reading|null { const {root,work,near}=this.props; return was.work!==work&&root.current?readingIn(root.current,near):null; }
 componentDidUpdate(_props:unknown,_state:unknown,reading:Reading|null) {
  const mark=reading?.marks.find(({what})=>what.isConnected&&what.getClientRects().length); if(!reading||!mark) return;
  const {view}=reading; const moved=()=>mark.what.getBoundingClientRect().top-view.getBoundingClientRect().top-mark.gap;
  let by=moved(); if(Math.abs(by)<=0.5) return;
  view.scrollTop+=by; by=moved();
  if(by<=0.5) return;
  giveRoom(view,by); view.scrollTop+=by;
  this.left?.();
  const scrolled=()=>{ if(!trimRoom(view)) this.left?.(); };
  view.addEventListener('scroll',scrolled,{passive:true}); this.left=()=>{ view.removeEventListener('scroll',scrolled); this.left=null; };
 }
 componentWillUnmount() { this.left?.(); }
 render() { return this.props.children; }
}
