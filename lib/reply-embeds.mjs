import { parseReply } from './reply-markdown.mjs';
import { htmlWords, siteName } from './html-words.mjs';

// The cards a reply leaves under its words (#1489, spec #1460 B15, B17 and G19; design-reference-conversation/
// 5-reading-a-reply.html, "The cards a Turn leaves" and "Embeds and consent"). A reply's Markdown (lib/reply-markdown.mjs)
// is read into its words and its cards:
// - an **artifact**: a block the Agent wrote as a page (```html), an SVG (```svg), or code it named as a file
//   (```python report.py, ```ts title="plan.ts"). While its block is still being written it is "Generating… N lines";
//   finished, it opens.
// - a **diagram**: a ```mermaid block, drawn in the page from the reply's own words.
// - an **embed**: a bare web address alone on its line, a video's or a page's. Nothing of it loads from its site before the person
//   agrees (app/reply-cards.tsx, lib/embed-consent.ts).
// Every other part stays in the words, drawn as before.

/**
 * @typedef {import('./reply-markdown.mjs').Block} Block
 * @typedef {{via:'youtube'|'vimeo'|'file',src:string}} Play
 * @typedef {{kind:'artifact',type:'page'|'svg'|'code',name:string,title:string,lang:string,text:string,lines:number,open:boolean}
 *  |{kind:'diagram',text:string,open:boolean}
 *  |{kind:'embed',type:'video'|'link',url:string,host:string,play:Play|null}} Card
 */

const pageLangs=new Set(['html','htm','xhtml']);
// A file's name in a block's opening line: `title="plan.html"`, `file=plan.html`, or a bare name with an extension.
const namedInfo=/(?:^|\s)(?:title|name|file|filename)=(?:"([^"]+)"|'([^']+)'|(\S+))/i;
const bareName=/^[\p{L}\p{N}_.-]*[\p{L}\p{N}_-]\.[A-Za-z0-9]{1,8}$/u;
const plainName=(/** @type {string} */value)=>value.replace(/^.*[\\/]/,'').trim();

// The name a block's opening line gives its file, or ''. `python:report.py` names it after the language, as some write it.
/** @param {string} lang @param {string} info @returns {{lang:string,name:string}} */
function blockName(lang,info) {
 const colon=/^([^:]+):(.+)$/.exec(lang);
 if(colon&&bareName.test(plainName(colon[2]))) return {lang:colon[1],name:plainName(colon[2])};
 const said=namedInfo.exec(info);
 if(said) return {lang,name:plainName(said[1]??said[2]??said[3]??'')};
 const word=info.split(/\s+/).find(part=>bareName.test(plainName(part)));
 return {lang,name:word?plainName(word):''};
}

// A page's or an SVG's own title, as words: its first <title>, tags and spaces taken out.
/** @param {string} text */
const ownTitle=text=>htmlWords(/<title[^>]*>([\s\S]{0,400}?)<\/title>/i.exec(text)?.[1]??'');

/** @param {string} text */
const lineCount=text=>text?text.split('\n').length:0;

// The card a code block is, or null when it stays a code block in the words.
/** @param {Extract<Block,{kind:'code'}>} block @returns {Card|null} */
function blockCard(block) {
 if(block.terminal) return null;
 const {lang,name}=blockName(block.lang,block.info);
 const text=block.copy, lines=lineCount(text), open=block.open;
 if(lang==='mermaid') return {kind:'diagram',text,open};
 const extension=/\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()??'';
 const looksSvg=/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(text);
 const type=pageLangs.has(lang)||pageLangs.has(extension)?'page'
  :lang==='svg'||extension==='svg'||(lang==='xml'&&looksSvg)?'svg'
  :name?'code':null;
 if(!type) return null;
 return {kind:'artifact',type,name,title:type==='code'?'':ownTitle(text),lang,text,lines,open};
}

// A video the screen can play once its person agrees: YouTube's and Vimeo's own players (on their no-tracking
// addresses), or a video file played by the browser itself. null for any other address.
/** @param {URL} url @returns {Play|null} */
function playOf(url) {
 const host=url.hostname.toLowerCase().replace(/^(?:www|m)\./,'');
 const id=/^[A-Za-z0-9_-]{11}$/;
 /** @param {string|null|undefined} value */
 const youtube=value=>value&&id.test(value)?{via:/** @type {const} */('youtube'),src:`https://www.youtube-nocookie.com/embed/${value}`}:null;
 if(host==='youtu.be') return youtube(url.pathname.split('/')[1]);
 if(host==='youtube.com'||host==='youtube-nocookie.com') {
  if(url.pathname==='/watch') return youtube(url.searchParams.get('v'));
  const path=/^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname);
  return youtube(path?.[1]);
 }
 if(host==='vimeo.com') {
  const path=/^\/(\d{1,12})(?:\/|$)/.exec(url.pathname);
  return path?{via:'vimeo',src:`https://player.vimeo.com/video/${path[1]}?dnt=1`}:null;
 }
 if(/\.(?:mp4|webm|m4v|mov|ogv)$/i.test(url.pathname)) return {via:'file',src:url.href};
 return null;
}

// The embed a web address is: a video when the screen can play it, else a link card. null for an address that is not
// on the web (an address to write to, a malformed one).
/** @param {string} href @returns {Extract<Card,{kind:'embed'}>|null} */
export function embedOf(href) {
 let url;
 try { url=new URL(href); } catch { return null; }
 if(url.protocol!=='https:'&&url.protocol!=='http:') return null;
 if(url.username||url.password||!url.hostname) return null;
 const play=playOf(url);
 // A video is asked for by the site its player loads from, which is the one the person agrees to.
 return {kind:'embed',type:play?'video':'link',url:url.href,host:siteOf(play?play.src:url.href),play};
}

// The site a person agrees to load from: the address's host, without its `www.`. Their answer is kept under it.
/** @param {string} href */
function siteOf(href) {
 try { return siteName(new URL(href).hostname); } catch { return ''; }
}

/** @typedef {Extract<Block,{kind:'paragraph'}>['inline']} Inline */
// A line that is one bare web address and nothing else: its embed. A link the reply gave words of its own
// (`[the report](…)`) stays a link in the words.
/** @param {Inline} line */
function loneLink(line) {
 const parts=line.filter(part=>!(part.kind==='text'&&!part.text.trim()));
 const only=parts.length===1?parts[0]:null;
 if(only?.kind!=='link'||!/^https?:/i.test(only.href)) return null;
 const said=only.children.length===1&&only.children[0].kind==='text'?only.children[0].text:'';
 return said===only.href?embedOf(only.href):null;
}

// A paragraph's lines: each bare address alone on its line becomes its card, and the paragraph keeps its other lines.
/** @param {Extract<Block,{kind:'paragraph'}>} paragraph @param {Card[]} cards @returns {Block|null} */
function paragraphCards(paragraph,cards) {
 /** @type {Inline[]} */ const lines=[[]];
 for(const part of paragraph.inline) {
  if(part.kind==='break') lines.push([]); else lines[lines.length-1].push(part);
 }
 /** @type {Inline[]} */ const kept=[];
 for(const line of lines) {
  const embed=loneLink(line);
  if(embed) cards.push(embed); else kept.push(line);
 }
 if(kept.length===lines.length) return paragraph;
 if(!kept.some(line=>line.some(part=>!(part.kind==='text'&&!part.text.trim())))) return null;
 return {...paragraph,inline:kept.flatMap((line,index)=>index?[{kind:/** @type {const} */('break')},...line]:line)};
}

// A reply's parts split into its words and its cards, each kept in its own order. Only the reply's own top-level parts
// become cards: a block inside a list stays where it is said.
/** @param {Block[]} parts @returns {{words:Block[],cards:Card[]}} */
export function splitReply(parts) {
 /** @type {Block[]} */ const words=[];
 /** @type {Card[]} */ const cards=[];
 for(const part of parts) {
  const card=part.kind==='code'?blockCard(part):null;
  if(card) { cards.push(card); continue; }
  const said=part.kind==='paragraph'?paragraphCards(part,cards):part;
  if(said) words.push(said);
 }
 return {words,cards};
}

// What an artifact is known by across a Conversation, for its version: its file's name, else its own title. One with
// neither has no version.
/** @param {Card} card */
export const artifactKey=card=>card.kind==='artifact'?(card.name||card.title).toLowerCase():'';

/** Every finished version of the artifact known by `key`, in the order the replies wrote them (app/artifact-pane.tsx).
 * @param {string[]} texts @param {string} key @returns {Extract<Card,{kind:'artifact'}>[]} */
export const artifactVersions=(texts,key)=>key?texts.flatMap(text=>!text||!/```|~~~/.test(text)?[]
 :splitReply(parseReply(text)).cards.flatMap(card=>card.kind==='artifact'&&!card.open&&artifactKey(card)===key?[card]:[])):[];

/** The name a made thing is saved under: its own file's name, else its title with the ending of what it is.
 * @param {Extract<Card,{kind:'artifact'|'diagram'}>} card */
export function madeFileName(card) {
 if(card.kind==='diagram') return 'diagram.svg';
 if(card.name) return card.name;
 const base=card.title.replace(/[^\p{L}\p{N}._ -]+/gu,'').trim().replace(/\s+/g,'-').slice(0,60)||(card.type==='page'?'page':'drawing');
 return `${base}${card.type==='page'?'.html':card.type==='svg'?'.svg':'.txt'}`;
}

// The artifacts of each message, counted across the Conversation in order: for each message, how many of each key came
// before it. An artifact's version is that count, plus those before it in its own message, plus one.
/** @param {string[]} texts @returns {Map<string,number>[]} */
export function artifactsBefore(texts) {
 /** @type {Map<string,number>} */ const seen=new Map();
 return texts.map(text=>{
  const before=new Map(seen);
  if(!text||!/```|~~~/.test(text)) return before;
  for(const card of splitReply(parseReply(text)).cards) {
   const key=artifactKey(card);
   if(key&&card.kind==='artifact'&&!card.open) seen.set(key,(seen.get(key)??0)+1);
  }
  return before;
 });
}

// The page an Agent made, as the document its isolated frame draws (app/reply-cards.tsx AgentPage). It is drawn two
// frames deep, both sandboxed with scripts alone, so the page runs in an origin of its own: it cannot read gtmworks's
// session, cookies or storage, nor reach the page around it, open a window, send a form or move the page above.
// - The page's own policy, set before a word of it is read, takes away every request: no fetch, picture, style, font or
//   frame from any address, gtmworks's routes or another site's. What it draws, it draws from itself.
// - A policy cannot stop a page from moving its own frame to another address (`location=…`, a refresh). The frame around
//   it can: it holds the same policy, which allows no frame but the page written into it, so the page can go nowhere.
//   (A page written into a frame takes its frame's policy too, so the one policy serves both.)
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
/** @param {string} value */
const attribute=value=>value.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
/** @param {string} html @param {string} title */
export function pageDocument(html,title) {
 const doctype=/^\uFEFF?\s*<!doctype[^>]*>/i.exec(html);
 const rest=doctype?html.slice(doctype[0].length):html;
 const page=`<!doctype html><meta http-equiv="Content-Security-Policy" content="${pagePolicy}"><meta name="referrer" content="no-referrer">${rest}`;
 return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${pagePolicy}"><meta name="referrer" content="no-referrer">`
  // A page that sets no colours of its own is written for white paper, whatever the theme around it (Hermes Desktop does the same).
  +'<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;background:#fff;color-scheme:light}</style>'
  +`<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="${attribute(title)}" srcdoc="${attribute(page)}"></iframe>`;
}

// A video file, as the document its frame plays it in (app/reply-cards.tsx EmbedCard). The browser would follow a
// redirect from the video's address to any other site; this frame's policy lets the video load from its own site alone,
// every redirect included, so nothing is asked of a site its person did not agree to. No script runs in it.
/** @param {string} src @param {string} host @param {string} label */
export function videoDocument(src,host,label) {
 const scheme=/^http:/i.test(src)?'http:':'https:';
 const policy=`default-src 'none'; media-src ${scheme}//${host} ${scheme}//*.${host}; style-src 'unsafe-inline'`;
 return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer">`
  +'<style>html,body{margin:0;height:100%;background:transparent}video{display:block;width:100%;height:100%}</style>'
  +`<video src="${attribute(src)}" controls preload="none" aria-label="${attribute(label)}"></video>`;
}

// An SVG as a picture's address. Drawn as an image, an SVG runs no script and loads nothing from outside.
/** @param {string} svg */
export const svgAddress=svg=>`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// What a file handed over in a reply previews as, by its name: a page, an SVG, Markdown, or plain text; null for any
// other kind (an image has its own thumbnail, and the rest open by their chip).
const textNames=/\.(?:txt|csv|tsv|json|ya?ml|log|py|js|mjs|ts|tsx|jsx|css|sql|sh|xml|toml|ini)$/i;
/** @param {string} name @returns {'page'|'svg'|'markdown'|'text'|null} */
export function previewKind(name) {
 if(/\.x?html?$/i.test(name)) return 'page';
 if(/\.svg$/i.test(name)) return 'svg';
 if(/\.(?:md|markdown)$/i.test(name)) return 'markdown';
 return textNames.test(name)?'text':null;
}
