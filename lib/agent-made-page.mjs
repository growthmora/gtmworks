// The page an Agent made, as the document its isolated frame draws (app/agent-made-page.tsx, #1489, #4565).
//
// It is drawn two frames deep, both sandboxed with scripts alone, so the page runs in an origin of its own: it cannot read
// gtmworks's session, cookies or storage, nor reach the page around it, open a window, send a form or move the page above.
// - The page's own policy, set before a word of it is read, takes away every request: no fetch, picture, style, font or
//   frame from any address, gtmworks's routes or another site's. What it draws, it draws from itself.
// - A policy cannot stop a page from moving its own frame to another address (`location=…`, a refresh). The frame around
//   it can: it holds the same policy, which allows no frame but the page written into it, so the page can go nowhere.
//   (A page written into a frame takes its frame's policy too, so the one policy serves both.)
//
// The one way out is a message to the page around it, and the frame between them is gtmworks's own code, which no Agent
// writes and the page cannot reach. That frame passes on only:
// - what gtmworks's own lines inside the page say, known by a key made for this drawing. Those lines run before the page's
//   first word and take themselves off it, so a script of the page has no key and says nothing;
// - a press or a marked spot only while the browser says a person has just pressed something in the page
//   (`navigator.userActivation`, which a press inside a frame sets on the frames around it, and a press elsewhere in
//   gtmworks does not: docs/engine-probes/page-press.md). A click a script makes is not one.
const pagePolicy=[
 "default-src 'none'",
 "script-src 'unsafe-inline' 'unsafe-eval'",
 "style-src 'unsafe-inline'",
 'img-src data: blob:',
 'font-src data:',
 'media-src data: blob:',
 "connect-src 'none'",
 "frame-src 'none'",
 "worker-src 'none'",
 "manifest-src 'none'",
 "form-action 'none'",
 "base-uri 'none'",
].join('; ');
const head=`<!doctype html><meta http-equiv="Content-Security-Policy" content="${pagePolicy}"><meta name="referrer" content="no-referrer">`;

/** The names a page writes gtmworks's colours by, Hermes Desktop's own (inline-preview-directive.tsx THEME_BRIDGE_TOKENS),
 * and the token each one is here. An Agent is told them by gtmworks-plugin/surface.py. */
export const pageColours={'--foreground':'--gw-text-1','--muted-foreground':'--gw-text-3','--accent':'--gw-accent','--border':'--gw-border-2','--card':'--gw-bg-card'};

// gtmworks's lines inside the page. `KEY` is the drawing's own. They tell:
// - `size`: how tall the page's content is. A page as tall as its own frame, or a share of it, would grow or shrink for
//   ever with a frame that follows it, so after a change gtmworks itself made only a page that lacks room asks for more, once.
// - `press`: the words of the button a person pressed, when the Agent marked it (`data-hermes-send`, Hermes Desktop's mark). A
//   held Enter is one press: the browser would click the button again for as long as it is down.
// - while a spot is being marked: the words under the pointer or the keyboard (`over`), the spot chosen, or that they left.
const inside=`(()=>{'use strict';
document.currentScript.remove();
const key=KEY,up=parent,post=up.postMessage.bind(up),doc=document,root=doc.documentElement;
const say=what=>post({...what,key},'*');
let last=0,high=innerHeight,over=0;
const look=()=>{
 const tall=Math.ceil(root.scrollHeight>innerHeight+1?root.scrollHeight:root.offsetHeight);
 if(innerHeight!==high){ const lacks=tall-innerHeight; high=innerHeight; if(lacks<=1||lacks===over){ last=tall; return; } }
 over=tall-innerHeight;
 if(Math.abs(tall-last)>1){ last=tall; say({kind:'size',height:tall}); }
};
const watch=new ResizeObserver(look); watch.observe(root);
addEventListener('DOMContentLoaded',()=>{ if(doc.body) watch.observe(doc.body); look(); }); addEventListener('load',look);
let marking=false,box=null,now=null,cursor='';
const shown=el=>{ const at=el.getBoundingClientRect(); return at.width>0&&at.height>0; };
const wordsOf=el=>(String(el.innerText??el.textContent??'').trim()||el.getAttribute('aria-label')||el.getAttribute('alt')||el.getAttribute('title')||(typeof el.value==='string'&&el.value)||el.getAttribute('placeholder')||'').replace(/\\s+/g,' ').slice(0,400);
const whereOf=el=>{ const steps=[]; for(let at=el;at&&at!==root&&at!==doc.body;at=at.parentElement){
  if(at.id){ steps.unshift(at.localName+'#'+at.id); break; }
  const same=at.parentElement?[...at.parentElement.children].filter(one=>one.localName===at.localName):[];
  steps.unshift(same.length>1?at.localName+' '+(same.indexOf(at)+1):at.localName); }
 return steps.slice(-6).join(' › ')||'the whole page'; };
const spots=()=>[...doc.body.querySelectorAll('*')].filter(el=>!/^(script|style|title|option|defs)$/.test(el.localName)&&(el.matches('img,svg,canvas,video,button,input,select,textarea,a')||[...el.childNodes].some(one=>one.nodeType===3&&one.data.trim()))&&shown(el));
const draw=()=>{ if(!box) return; if(!now){ box.style.display='none'; return; } const at=now.getBoundingClientRect();
 Object.assign(box.style,{display:'block',left:at.left-3+'px',top:at.top-3+'px',width:at.width+6+'px',height:at.height+6+'px'}); };
const move=el=>{ if(el===now) return; now=el; draw(); say({kind:'over',words:wordsOf(el)}); };
const mark=on=>{ if(on===marking) return; marking=on; now=null;
 if(on){ box=doc.createElement('div'); Object.assign(box.style,{all:'initial',position:'fixed',display:'none',boxSizing:'border-box',border:'2px solid #2CC3AE',borderRadius:'6px',background:'#2CC3AE26',pointerEvents:'none',zIndex:'2147483647'});
  root.append(box); cursor=root.style.cursor; root.style.cursor='crosshair'; }
 else { box?.remove(); box=null; root.style.cursor=cursor; } };
const choose=el=>{ mark(false); say({kind:'spot',where:whereOf(el),words:wordsOf(el)}); };
const aimed=event=>event.composedPath().find(one=>one instanceof Element&&one!==root)??doc.body;
addEventListener('click',event=>{
 if(marking){ event.preventDefault(); event.stopImmediatePropagation(); if(event.isTrusted) choose(aimed(event)); return; }
 if(!event.isTrusted) return;
 const button=event.composedPath().find(one=>one instanceof HTMLButtonElement&&one.hasAttribute('data-hermes-send'));
 if(button) say({kind:'press',words:button.getAttribute('data-hermes-send').trim()||wordsOf(button)});
},true);
for(const quiet of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','dblclick','submit']) addEventListener(quiet,event=>{ if(!marking) return; event.stopImmediatePropagation(); if(quiet==='mousedown'||quiet==='submit') event.preventDefault(); },{capture:true,passive:false});
addEventListener('pointerover',event=>{ if(marking&&event.isTrusted) move(aimed(event)); },true);
addEventListener('keydown',event=>{
 if(!marking){ if(event.repeat&&event.key==='Enter') event.preventDefault(); return; }
 event.stopImmediatePropagation();
 if(event.ctrlKey||event.metaKey||event.altKey) return;
 const step=event.key==='Tab'?(event.shiftKey?-1:1):event.key==='ArrowDown'||event.key==='ArrowRight'?1:event.key==='ArrowUp'||event.key==='ArrowLeft'?-1:0;
 if(!step&&!['Enter',' ','Escape'].includes(event.key)) return;
 event.preventDefault(); if(!event.isTrusted) return;
 if(event.key==='Escape'){ mark(false); say({kind:'left'}); return; }
 if(!step){ if(now) choose(now); return; }
 const all=spots(); if(!all.length) return;
 const next=all[now?(all.indexOf(now)+step+all.length)%all.length:step>0?0:all.length-1];
 next.scrollIntoView({block:'nearest'}); move(next); draw();
},true);
addEventListener('scroll',draw,true); addEventListener('resize',()=>{ draw(); look(); });
addEventListener('message',event=>{ if(event.source!==up||!event.data) return; event.stopImmediatePropagation();
 if(event.data.kind==='mark') mark(event.data.on===true);
 if(event.data.kind==='fonts') for(const font of event.data.fonts) new FontFace(font.family,font.bytes,{weight:font.weight,unicodeRange:font.range}).load().then(face=>doc.fonts.add(face),()=>{});
});
say({kind:'ready'});
})()`;

// gtmworks's lines in the frame around it: `PAGE` is what comes before the key in the page, and after it.
const around=`(()=>{'use strict';
const [before,after]=PAGE,key=[...crypto.getRandomValues(new Uint32Array(4))].join('-');
const frame=document.createElement('iframe');
frame.setAttribute('sandbox','allow-scripts'); frame.referrerPolicy='no-referrer'; frame.title=document.title; frame.srcdoc=before+JSON.stringify(key)+after;
addEventListener('message',event=>{
 if(event.source===parent){ frame.contentWindow.postMessage(event.data,'*'); if(event.data?.kind==='mark'&&event.data.on){ frame.blur(); frame.focus(); } return; }
 const said=event.data;
 if(event.source!==frame.contentWindow||!said||said.key!==key) return;
 if((said.kind==='press'||said.kind==='spot')&&navigator.userActivation?.isActive!==true) return;
 const {key:_,...told}=said; parent.postMessage(told,'*');
});
document.body.append(frame);
})()`;

/** @param {string} value */
const text=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;');
/** The document of an Agent's page. `look`: gtmworks's colours and font as this browser resolves them, by the names a page
 * writes them by; a page that sets its own keeps its own, as they come before its first word.
 * @param {string} html @param {{title:string,look?:Record<string,string>,font?:string}} page */
export function pageDocument(html,{title,look={},font=''}) {
 const doctype=/^\uFEFF?\s*<!doctype[^>]*>/i.exec(html);
 const rest=doctype?html.slice(doctype[0].length):html;
 // A value is a token of gtmworks's own; one that could end the style is left out all the same.
 const plain=(/** @type {string} */value)=>/[<>{};]/.test(value)?'':value;
 const names=Object.entries(look).flatMap(([name,value])=>plain(value)?[`${name}:${plain(value)}`]:[]).join(';');
 const style=`<style>:root{color-scheme:dark;${names}}html,body{margin:0;background:transparent;color:var(--foreground,#F5F5F5);font-family:${plain(font)||'sans-serif'};font-size:14px;line-height:1.6}button,input,select,textarea{font:inherit}</style>`;
 const [open,close]=inside.split('KEY');
 const parts=JSON.stringify([`${head}${style}<script>${open}`,`${close}</script>${rest}`]).replace(/</g,'\\u003c');
 return `${head}<title>${text(title)}</title>`
  +'<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;background:transparent;color-scheme:dark}</style>'
  +`<body><script>${around.replace('PAGE',()=>parts)}</script>`;
}
