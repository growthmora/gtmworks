'use client';
// What a chat's placeholder draws (design-reference: skeletonHTML): a person's message, a reply with its face, and a reply
// with a card. Apart from ChatPlaceholder, which names itself with a Conversation's own words: a page's loading frame, on
// every route (app/frame.tsx), draws the same lines without loading those words (page weight, #55).
export const SkeletonLine=({width}:{width:number})=><div className="sk sk-line" style={{width:`${width}%`}}/>;
export function ChatLines() {
 return <div className="transcript__col" aria-hidden="true">
  <div className="sk-msg" style={{alignSelf:'flex-end',width:'55%'}}><SkeletonLine width={100}/><SkeletonLine width={70}/></div>
  <div className="sk-msg" style={{width:'80%'}}><div className="sk" style={{width:20,height:20,borderRadius:'50%'}}/><SkeletonLine width={90}/><SkeletonLine width={95}/><SkeletonLine width={60}/></div>
  <div className="sk-msg" style={{width:'90%'}}><SkeletonLine width={100}/><SkeletonLine width={80}/><div className="sk" style={{height:180,borderRadius:'var(--gw-r-card)',width:'100%'}}/></div>
 </div>;
}
