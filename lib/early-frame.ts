import { sideFrameName } from './side-frame';

// A page drawn inside Lead's dock (#3701, app/lead-dock.tsx): the dock opens the real Team chat or a new private chat with
// Lead in a frame named `gw-dock`, and that page shows its chat alone, with no rail, top bar (a phone's included:
// the frame is phone-wide), side panel, page head, chat head or tab bar: the dock's own head is the one head (#3984), and
// the line that says who reads the chat is the dock's own note.
// The frame's name stays with it as the chat inside moves on (a new chat that becomes its Conversation), so the rule
// holds for every page the frame opens. The rule is written into the head before the page paints, from this script,
// written inline at the top of every page; React leaves a style it did not draw in the head alone.
export const dockFrameName='gw-dock';
/** Whether this page is the one drawn inside Lead's dock. */
export const inDockFrame=()=>window.name===dockFrameName&&window.top!==window.self;
const hides=(mark:string,css:string)=>`var style=document.createElement('style');style.setAttribute('${mark}','');style.textContent='${css}';document.head.appendChild(style);`;
const alone='.gw.app-layout{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr)!important;grid-template-areas:"main"!important}';
// A page beside the open one (#5172, lib/side-frame.ts) keeps its own heads, and its address is written over the one before it: the
// open window writes the browser's history for both, so that a step of it is one change of one page, and a frame that is gone leaves none.
export const earlyFrameScript=`(function(){try{if(window.top===window.self)return;
if(window.name==='${sideFrameName}'){${hides('data-side-frame',`.shell-rail,.shell-top,.m-top,#sidebar,.scrim,.shell-tabbar,.chat-tabs,.astrip,.lead-dock{display:none!important}.gw.app-layout.has-rail{--gw-rail-w:0px;--gw-strip-w:0px;--gw-panel-beside:0px}.gw .chat__top .dp-toggle{display:inline-flex!important}.gw .team-chat .composer__row{gap:0!important}${alone}`)}
var write=history.replaceState.bind(history),says=function(how){return function(state,title,url){write(state,title,url);try{window.parent.gtmworksBeside.moved(window,location.href,how)}catch(e){}}};
history.pushState=says('push');history.replaceState=says('replace');return}
if(window.name!=='${dockFrameName}')return;
${hides('data-dock-frame',`.shell-rail,.shell-top,.m-top,#sidebar,.scrim,.shell-tabbar,.chat-tabs,.pause-line,.frame-head,.chat__top,.lead-dock,.priv-line{display:none!important}.gw .chat{--gw-head-h:0px}${alone}`)}}catch(e){}})();`;
