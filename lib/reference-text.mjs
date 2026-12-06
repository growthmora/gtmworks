// The text of a reference a person writes with "@" in a private Conversation (#1501), as the pinned Engine reads it
// (v0.23.0 agent/context_references.py REFERENCE_PATTERN and format_reference_value, with Hermes Desktop's `@image:` and
// `@tool:` beside the Engine's own kinds). Read by the composer, which writes a chip as one, by the thread, which draws a
// sent message's leading references as chips, and by lib/conversation-references.mjs, which checks and stages them.

const kinds='file|folder|image|url|tool|git';
const quoted='(?:`[^`\\n]+`|"[^"\\n]+"|\'[^\'\\n]+\')';
// Hermes's REFERENCE_PATTERN, with Desktop's `@image:` and `@tool:` beside its own kinds.
const pattern=new RegExp(`(?<![\\w/])@(?:(?<simple>diff|staged)\\b|(?<kind>${kinds}):(?<value>${quoted}|\\S+))`,'g');
const trailing=',.;!?';
const openers={')':'(',']':'[','}':'{'};
// The value as Hermes reads it back: trailing punctuation and an unbalanced closer left out, the quotes taken off.
/** @param {string} value */
function valueOf(value) {
 let kept=value;
 while(kept&&trailing.includes(kept.at(-1)??'')) kept=kept.slice(0,-1);
 while(/[)\]}]$/.test(kept)) {
  const closer=/** @type {')'|']'|'}'} */(kept.at(-1));
  if(kept.split(closer).length>kept.split(openers[closer]).length) kept=kept.slice(0,-1); else break;
 }
 return {raw:kept,target:kept.length>=2&&kept[0]===kept.at(-1)&&'`"\''.includes(kept[0])?kept.slice(1,-1):kept};
}

/** @typedef {'file'|'folder'|'image'|'url'|'tool'} ReferenceKind */
/** @typedef {{kind:ReferenceKind|'git'|'diff'|'staged',target:string,raw:string,start:number,end:number}} Reference */

/** Every reference a message holds, in order. @param {string} text @returns {Reference[]} */
export function referencesIn(text) {
 /** @type {Reference[]} */
 const found=[];
 for(const match of String(text??'').matchAll(pattern)) {
  const groups=match.groups??{};
  if(groups.simple) { found.push({kind:/** @type {'diff'|'staged'} */(groups.simple),target:'',raw:match[0],start:match.index??0,end:(match.index??0)+match[0].length}); continue; }
  const value=valueOf(groups.value??'');
  const raw=`@${groups.kind}:${value.raw}`; const start=match.index??0;
  found.push({kind:/** @type {any} */(groups.kind),target:value.target,raw,start,end:start+raw.length});
 }
 return found;
}

// format_reference_value: a value that holds a space or a bracket is quoted, with the first quote it does not hold.
/** @param {string} value */
function referenceValue(value) {
 if(!/[\s()[\]{}<>"'`]/.test(value)) return value;
 for(const quote of ['`','"','\'']) if(!value.includes(quote)) return `${quote}${value}${quote}`;
 return value;
}
/** The text a reference is sent as. @param {ReferenceKind} kind @param {string} value */
export const referenceText=(kind,value)=>`@${kind}:${referenceValue(kind==='folder'?value.replace(/\/+$/,''):value)}`;

/** A link a person may reference: an http or https address, at most 2,000 characters. @param {unknown} raw */
export function referenceLink(raw) {
 if(typeof raw!=='string'||raw.length>2000) return null;
 try { const url=new URL(raw); return url.protocol==='http:'||url.protocol==='https:'?url.href:null; } catch { return null; }
}

// Where the Engine stages a file it is handed (tui_gateway/prompt_attachments.py: the profile's own `attachments`), and
// the list a folder is staged as (lib/conversation-references.mjs): a sent message names them by that path. The Engine
// names it from the session's working folder when it lies inside it (`_attachment_ref_path`: `attachments/x` or
// `profiles/<profile>/attachments/x`), else by its whole path; a name taken already gets `-2`, `-3`… before its suffix.
const staged=/^(?:\/opt\/data\/)?(?:profiles\/[^/]+\/)?attachments\/([^/]+)$/;
const stagedFolder=/^(.+)-folder(?:-\d+)?\.txt$/;
/** The name of a file the Engine staged, from the path its `@file:` names; null for any other path. @param {string} target */
export const stagedName=target=>staged.exec(target)?.[1]??null;
/** A sent message's leading references, each with the name it is shown by, and the words after them: a message drawn
 * with its references as chips above its words (design-reference-conversation: "above the bubble in a sent message").
 * @param {string} text @returns {{references:{kind:ReferenceKind,name:string}[],words:string}} */
export function leadingReferences(text) {
 /** @type {{kind:ReferenceKind,name:string}[]} */
 const references=[]; let at=0;
 for(const reference of referencesIn(text)) {
  if(text.slice(at,reference.start).trim()||reference.kind==='git'||reference.kind==='diff'||reference.kind==='staged') break;
  let kind=/** @type {ReferenceKind} */(reference.kind);
  let name=kind==='url'?reference.target.replace(/^https?:\/\//i,''):reference.target.replace(/\/+$/,'').split('/').at(-1)||reference.target;
  const folder=kind==='file'?stagedFolder.exec(stagedName(reference.target)??'')?.[1]:undefined;
  if(folder) { kind='folder'; name=folder; }
  references.push({kind,name});
  at=reference.end;
 }
 return {references,words:references.length?text.slice(at).trim():text};
}

/** A message's words without the references it starts with, or their names when it is nothing else: what names it in a
 * title or a list, where a staged file's path means nothing to a person. @param {string} text @returns {string} */
export function referenceWords(text) {
 const {references,words}=leadingReferences(text);
 return words||references.map(reference=>reference.name).join(' ')||text;
}

/** Whether a message the Engine keeps is the one the page sent: the same words with the same kinds of reference in the
 * same places, wherever they are in it. The Engine keeps a staged file's or folder's reference
 * (lib/conversation-references.mjs), not the one typed. @param {string} kept @param {string} typed @returns {boolean} */
export function sameSentWords(kept,typed) {
 if(kept===typed) return true;
 const one=referenceShape(kept);
 return one!==null&&one===referenceShape(typed);
}
// A message with each reference put as its kind alone (a staged folder's listing as a folder); null when it has none.
/** @param {string} text */
function referenceShape(text) {
 const found=referencesIn(text);
 if(!found.length) return null;
 let shape=''; let at=0;
 for(const reference of found) {
  const folder=reference.kind==='file'&&stagedFolder.test(stagedName(reference.target)??'');
  shape+=`${text.slice(at,reference.start)}\u0000${folder?'folder':reference.kind}\u0000`; at=reference.end;
 }
 return shape+text.slice(at);
}
