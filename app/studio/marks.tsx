'use client';
import { useState } from 'react';
import { AgentFace } from '@/components/agent-face';
import { PersonFace } from '@/app/person-face';
import type { Held } from './store';
import type { Studio } from './studio';
import { w, type Word } from './words';

// The small parts the Studio's views and Today both draw (lab): where a post stands, who made it, and what to change in it.
export const StatusMark=({status,late}:{status:string,late?:boolean})=><span className="st-status" data-status={status} data-late={late||undefined}><i/>{w(late?'status_late':`status_${status}` as Word)}</span>;
export function Maker({post,studio,size=20}:{post:Held,studio:Studio,size?:number}) {
 const agent=post.agent&&studio.agents.find(one=>one.id===post.agent), person=post.person&&studio.people.find(one=>one.id===post.person);
 return post.agent?<span className="st-maker" title={agent?agent.name:undefined}><AgentFace agent={post.agent} name={agent?agent.name:''} size={size}/></span>:person?<span className="st-maker" title={person.name}><PersonFace person={person.id} name={person.name} size={size}/></span>:null;
}
export function AskChanges({onClose,onSend}:{onClose:()=>void,onSend:(note:string)=>void|Promise<void>}) {
 const [note,setNote]=useState(''); const quick=(['changesTone','changesShorter','changesPicture','changesDate'] as const);
 return <div className="ed__ask" role="dialog" aria-modal="true" aria-label={w('actChanges')} onClick={event=>{ if(event.target===event.currentTarget) onClose(); }}><form onSubmit={event=>{ event.preventDefault(); if(note.trim()) void onSend(note); }}>
  <h2>{w('changesTitle')}</h2><textarea className="st-area" dir="auto" autoFocus value={note} placeholder={w('changesHint')} aria-label={w('changesTitle')} onChange={event=>setNote(event.target.value)} onKeyDown={event=>{ if(event.key==='Escape') { event.stopPropagation(); event.preventDefault(); onClose(); } if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)) { event.preventDefault(); event.stopPropagation(); if(note.trim()) void onSend(note); } }}/>
  <div className="ed__chips">{quick.map(one=><button key={one} type="button" className="st-chip" onClick={()=>setNote(was=>`${was.trim()?`${was.trim()} `:''}${w(one)}`)}>{w(one)}</button>)}</div>
  <div className="ed__askfoot"><button type="button" className="st-btn st-btn--quiet" onClick={onClose}>{w('cancel')}</button><button type="submit" className="st-btn st-btn--primary" disabled={!note.trim()}>{w('changesSend')}</button></div></form></div>;
}
