'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { pageColours, pageDocument } from '@/lib/agent-made-page.mjs';
import { pressRefusal } from '@/lib/page-press.mjs';
import { toast } from '@/app/toast';

// A page an Agent made (#1489), running in frames of its own (lib/agent-made-page.mjs pageDocument): sandboxed with scripts alone, it
// cannot read gtmworks's cookies, session or storage, nor touch the page around it, request any address, or move its own
// frame elsewhere. It draws and runs what it holds, and says three things to gtmworks (#4565): how tall it is, which of the
// Agent's buttons a person pressed, and the spot a person marked on it.

type Text=(key:string,...values:unknown[])=>string;
/** What a chat takes from the pages in its replies. `press`: a button's words, sent as the message of the person who pressed;
 * answers why nothing was sent, or null. `quote`: a marked spot, put in the message box for its person to write about; absent
 * where the reader writes nothing. A page drawn outside a chat has neither. */
export type PageTalk={press:(words:string,page:string)=>Promise<string|null>|string|null,quote?:(text:string)=>void};
const Talk=createContext<PageTalk|null>(null);
export const PageTalkPlace=Talk.Provider;
export const usePageTalk=()=>useContext(Talk);

// One press a second, as Hermes Desktop takes them: a double press is one.
const pressEvery=1000;
// A page starts this tall, and in a reply is never taller than this or most of the screen: a longer one scrolls in its frame.
const firstHeight=320, mostHeight=640;

// The interface's own font for the page, which may ask for none itself: read once, as the browser holds it already.
type Font={family:string,weight:string,range:string,bytes:ArrayBuffer};
const latin='U+0000-017F, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20A0-20CF, U+2122, U+2190-2199, U+2212';
const arabic='U+0600-06FF, U+0750-077F, U+FB50-FDFF, U+FE70-FEFF';
const interFont={url:new URL('../components/paperclip/fonts/InterVariable-Latin.woff2',import.meta.url),family:'InterVariable',weight:'100 900',range:latin};
const plexFonts=[
 {url:new URL('../components/paperclip/fonts/IBM-Plex-Sans-Arabic-400.woff2',import.meta.url),family:'IBM Plex Sans Arabic',weight:'400',range:arabic},
 {url:new URL('../components/paperclip/fonts/IBM-Plex-Sans-Arabic-700.woff2',import.meta.url),family:'IBM Plex Sans Arabic',weight:'500 700',range:arabic}];
const fontsRead=new Map<string,Promise<Font|null>>();
const readFont=({url,...font}:typeof interFont)=>{
 const kept=fontsRead.get(url.href)??fetch(url).then(async answer=>answer.ok?{...font,bytes:await answer.arrayBuffer()}:null).catch(()=>null);
 fontsRead.set(url.href,kept);
 return kept;
};

/** gtmworks's colours and font as this browser resolves them where the page is drawn, by the names a page writes them by. */
function lookAt(place:Element) {
 const from=getComputedStyle(place);
 return {look:Object.fromEntries(Object.entries(pageColours).map(([name,token])=>[name,from.getPropertyValue(token).trim()])),font:from.getPropertyValue('--gw-font').trim()};
}

/** `name`: what a press and a marked spot call the page, its file's name or its title. `fills`: it takes its place's whole
 * height, not its content's. `sent`: told once a press was sent. `marking`: a spot is being marked, whose words are told as
 * the person moves over them (`over`), then the one chosen (`spot`), or null when they left. */
export function AgentPage({html,title,name=title,c,fills=false,sent,marking=false,over,spot}:{html:string,title:string,name?:string,c:Text,fills?:boolean,sent?:()=>void,marking?:boolean,over?:(words:string)=>void,spot?:(at:{where:string,words:string}|null)=>void}) {
 const {t}=useI18n(); const talk=usePageTalk();
 const frame=useRef<HTMLIFrameElement>(null);
 const [height,setHeight]=useState(firstHeight);
 // Written once the frame is in the page, whose colours it takes: the server draws an empty frame.
 useEffect(()=>{ const place=frame.current; if(place) place.srcdoc=pageDocument(html,{title,...lookAt(place)}); },[html,title]);
 const pressed=useRef(0);
 const press=async(words:unknown)=>{
  if(Date.now()-pressed.current<pressEvery) return;
  pressed.current=Date.now();
  const failure=pressRefusal(words)??(talk?await talk.press((words as string).trim(),name):'pagePressNotHere');
  if(failure) toast(t(failure),{icon:'alert'}); else sent?.();
 };
 const heard=useRef<(told:{kind?:unknown,height?:unknown,words?:unknown,where?:unknown})=>void>(()=>{});
 useEffect(()=>{ heard.current=told=>{
  if(told.kind==='size'&&typeof told.height==='number'&&Number.isFinite(told.height)) setHeight(Math.max(24,Math.round(told.height)));
  if(told.kind==='press') void press(told.words);
  if(told.kind==='over'&&marking) over?.(String(told.words??''));
  if(told.kind==='spot'&&marking) spot?.({where:String(told.where??''),words:String(told.words??'')});
  if(told.kind==='left'&&marking) spot?.(null);
  if(told.kind==='ready') {
   const tell=(what:object)=>frame.current?.contentWindow?.postMessage(what,'*');
   if(marking) tell({kind:'mark',on:true});
   void Promise.all([interFont,...(/[\u0600-\u06FF]/.test(html)?plexFonts:[])].map(readFont)).then(fonts=>tell({kind:'fonts',fonts:fonts.filter(font=>font!==null)}));
  }
 }; });
 useEffect(()=>{
  // Only gtmworks's own frame around this very page is heard: the page inside it is another window.
  const listen=(event:MessageEvent)=>{ if(event.source&&event.source===frame.current?.contentWindow&&event.data&&typeof event.data==='object') heard.current(event.data); };
  window.addEventListener('message',listen); return ()=>window.removeEventListener('message',listen);
 },[]);
 useEffect(()=>{ frame.current?.contentWindow?.postMessage({kind:'mark',on:marking},'*'); if(marking) frame.current?.focus(); },[marking]);
 return <iframe ref={frame} className={`apage${fills?' apage--fills':''}`} style={fills?undefined:{height:Math.min(height,mostHeight)}} sandbox="allow-scripts" title={c('artifactPageFrame',title)} loading="lazy" referrerPolicy="no-referrer" allow=""/>;
}
