// A page drawn inside Lead's dock (#3701, app/lead-dock.tsx): the dock opens the real Team chat or a new private chat with
// Lead in a frame named `gw-dock`, and that page shows its chat alone, with no rail, top bar (a phone's included:
// the frame is phone-wide), side panel, page head, chat head or tab bar: the dock's own head is the one head (#3984), and
// the line that says who reads the chat is the dock's own note.
// The frame's name stays with it as the chat inside moves on (a new chat that becomes its Conversation), so the rule
// holds for every page the frame opens. The rule is written into the head before the page paints, from this script,
// written inline at the top of every page; React leaves a style it did not draw in the head alone.
export const dockFrameName='gw-dock';
/** Whether this page is drawn inside the dock, where what is said once for the whole page is left to the page itself. */
export const inDockFrame=()=>window.name===dockFrameName&&window.top!==window.self;
export const earlyFrameScript=`(function(){try{if(window.name!=='${dockFrameName}'||window.top===window.self)return;
var style=document.createElement('style');style.setAttribute('data-dock-frame','');
style.textContent='.shell-rail,.shell-top,.m-top,#sidebar,.scrim,.shell-tabbar,.frame-head,.chat__top,.lead-dock,.priv-line{display:none!important}.gw .chat{--gw-head-h:0px}.gw.app-layout{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr)!important;grid-template-areas:"main"!important}';
document.head.appendChild(style);}catch(e){}})();`;
