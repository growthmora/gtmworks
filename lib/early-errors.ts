// What is thrown before the page's scripts run (#218, #2886). lib/client-errors.tsx listens from the moment its module
// runs, but a bundle may run a module only when hydration asks for it, which on a slow CPU is long after the page
// loaded: an error thrown in between would be lost. This script is written inline at the top of every page and keeps
// what is thrown, at most ten, until the reporter takes them over and stops it.
export const earlyErrorsKey='__gtmworksEarlyErrors';
export type EarlyErrors={kept:[source:string,error:unknown][],stop:()=>void};
export const earlyErrorsScript=`(function(){
var kept=[];
function page(event){ if(kept.length<10) kept.push(['page',event.error||event.message]); }
function promise(event){ if(kept.length<10) kept.push(['promise',event.reason]); }
addEventListener('error',page); addEventListener('unhandledrejection',promise);
window['${earlyErrorsKey}']={kept:kept,stop:function(){ removeEventListener('error',page); removeEventListener('unhandledrejection',promise); }};
})();`;
