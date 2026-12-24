'use client';
import { readOrder } from '@/lib/read-order';
import { useEffect, useRef } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { useSettingsRedraw } from './settings-redraw';
import { toast } from './toast';

export type LiveMember={person_id:string,role:string,people?:{name:string|null}|null};
export type LiveLink={id:string};
export type LiveJoin={link:string,label:string,role:string,person_name:string};
type MembersLive={members?:LiveMember[],links?:LiveLink[],joins?:LiveJoin[]};
const pollEvery=5000;
const membersKey=(members:readonly LiveMember[])=>members.map(member=>`${member.person_id}:${member.role}:${member.people?.name??''}`).sort().join('|');
const linksKey=(links:readonly LiveLink[])=>links.map(link=>link.id).sort().join(' ');
// A Person joins with a pending Invite link while the Members page is open (#3993): while the tab is visible the page
// asks /api/members-live every 5 seconds, draws the Members and the pending links again with no reload when either
// changes, and tells the Administrator who made the link which Person joined as what.
export function useMembersLive({company,members,links,joined}:{company:string,members?:readonly LiveMember[],links:readonly LiveLink[],joined:readonly LiveJoin[]}) {
 const {t}=useI18n(); const redraw=useSettingsRedraw();
 const seen=useRef(new Set(joined.map(join=>join.link)));
 const known=useRef({members:members?membersKey(members):undefined,links:linksKey(links)});
 useEffect(()=>{ known.current={members:members?membersKey(members):undefined,links:linksKey(links)}; },[members,links]);
 useEffect(()=>{
  let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined; const reads=readOrder();
  const poll=async()=>{
   if(document.visibilityState==='visible') {
    const answer=(await reads.take(signal=>fetch(`/api/members-live?company=${company}`,{cache:'no-store',signal}).then(response=>response.ok?response.json() as Promise<MembersLive>:null)))?.answer;
    if(answer) {
     const nextMembers=members!==undefined&&answer.members?membersKey(answer.members):known.current.members;
     const nextLinks=answer.links?linksKey(answer.links):known.current.links;
     let changed=(members!==undefined&&nextMembers!==known.current.members)||nextLinks!==known.current.links;
     for(const join of answer.joins??[]) {
      if(seen.current.has(join.link)) continue;
      seen.current.add(join.link);
      toast(t('inviteLinkJoined',join.person_name||join.label,t(join.role)),{icon:'team'});
      changed=true;
     }
     if(changed) { known.current={members:nextMembers,links:nextLinks}; redraw.inPlace(); }
    }
   }
   if(!stopped) timer=setTimeout(poll,pollEvery);
  };
  timer=setTimeout(poll,pollEvery);
  return ()=>{ stopped=true; reads.fence(); clearTimeout(timer); };
 },[company,members,links,redraw,t]);
}
