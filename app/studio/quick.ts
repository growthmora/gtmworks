import type { BoxEntry } from '@/lib/command-search.mjs';
import { quickPost, type Quick } from '@/lib/quick-post.mjs';
import { cleanKit, type Kit } from '@/lib/studio/brand.mjs';
import { designSlides } from '@/lib/studio/slides.mjs';
import { postName } from '@/lib/studio/posts.mjs';
import { newPost, readPosts, settlePost } from './store';
import { locale, w, type Word } from './words';

// The Studio's part of the search box (lab, app/command-search.tsx), loaded when the box is opened: the Company's posts by
// name, and a post made from the line typed (lib/quick-post.mjs), kept as an idea or handed to an Agent to write.
export type Known={kit:Kit,zone:string,posts:{id:string,title:string,line:string}[]};
type Say=(key:string,...values:unknown[])=>string;
type Agent={id:string,name:string,main:boolean};
const dayOf=(at:string,zone:string)=>new Intl.DateTimeFormat(locale,{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:zone}).format(new Date(at));

export async function readStudio(company:string):Promise<Known> {
 const [brand,posts]=await Promise.all([fetch(`/api/studio/brand?company=${company}`).then(async answer=>answer.ok?await answer.json() as {kit?:unknown}:null,()=>null),readPosts(company)]);
 const kit=cleanKit(brand?.kit), zone=kit.rhythm.zone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
 return {kit,zone,posts:posts.filter(post=>!post.archived&&postName(post.content)).map(post=>({id:post.id,title:postName(post.content),line:[w(`status_${post.status}` as Word),post.at&&dayOf(post.at,zone)].filter(Boolean).join(' · ')}))};
}
const said=(line:string,now:number,{kit,zone}:Known)=>quickPost(line,{now,zone,times:kit.rhythm.times,channels:kit.rhythm.channels});
/** The Agent a post is handed to: the one named for writing, else the main one. */
const writerOf=(agents:Agent[])=>[/copy/iu,/writ|كاتب/iu,/content|محتوى/iu].flatMap(like=>agents.filter(agent=>like.test(agent.name)))[0]??agents.find(agent=>agent.main)??agents[0];

/** What the box offers to make of the line, the likeliest first; nothing unless it begins as a post or an idea. */
export function makes(line:string,now:number,known:Known,agents:Agent[],t:Say):BoxEntry[] {
 const quick=said(line,now,known); if(!quick) return [];
 const where=[quick.at?dayOf(quick.at,known.zone):t('searchMakeNoDay'),quick.channels.map(channel=>w(`channel_${channel}` as Word)).join(', ')].join(' · ');
 const entry=(make:'post'|'idea'|'agent',name:string,line:string,more:Partial<BoxEntry>):BoxEntry=>({group:'make',id:`make:${make}`,name,line,href:'',make,...more});
 if(!quick.title) return [entry('post',t('searchMakePost'),t('searchMakeHint'),{icon:'spark'})];
 const post=entry('post',quick.title,`${t('searchMakePost')} · ${where}`,{icon:'spark'}), idea=entry('idea',quick.title,`${t('searchMakeIdea')} · ${where}`,{icon:'bulb'}), agent=writerOf(agents);
 return [...quick.kind==='idea'?[idea,post]:[post,idea],...agent?[entry('agent',t('searchMakeAgent',agent.name),t('searchMakeAgentLine'),{face:agent.id})]:[]];
}

/** The line made: the post's id, and whether it was kept and, for an Agent, given to it. */
export async function makeOf(company:string,line:string,make:'post'|'idea'|'agent',now:number,known:Known,agents:Agent[],t:Say):Promise<{id:string,kept:boolean,agent?:string,given?:boolean}> {
 const quick:Quick=said(line,now,known)??{kind:'post',title:'',day:null,time:null,at:null,channels:known.kit.rhythm.channels.slice(0,2),format:'post'}, {title,channels,format}=quick, words=['email','article'].includes(format);
 // One opened to be written is drawn already; one with nothing in it yet is kept with its first word.
 const id=newPost(company,{title,channels,format,slides:make==='post'&&title&&!words?designSlides({title,caption:title,format},known.kit):[]},quick.at,!title);
 if(make==='post') return {id,kept:true};
 const kept=await settlePost(company,id), agent=make==='agent'?writerOf(agents):undefined;
 if(!kept||!agent) return {id,kept};
 const given=await fetch('/api/board/cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,key:crypto.randomUUID(),title:t('searchMakeTask',title),description:t('searchMakeTaskBody',id),assignee:`agent:${agent.id}`,priority:0,triage:false})}).then(answer=>answer.ok,()=>false);
 return {id,kept,agent:agent.name,given};
}
