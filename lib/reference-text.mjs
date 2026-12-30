// The text of a reference a person writes with "@" in a private Conversation (#1501), as the pinned Engine reads it
// (v0.23.0 agent/context_references.py REFERENCE_PATTERN and format_reference_value, with Hermes Desktop's `@image:` and
// `@tool:` beside the Engine's own kinds). Read by the composer, which writes a chip as one, by the thread, which draws a
// sent message's leading references as chips, and by lib/conversation-references.mjs, which checks and stages them.
import { outsideAssistantOf } from './outside-assistant-mark.mjs';
import { pressOf } from './page-press.mjs';
import { citesOf, namingWords, withCites } from './cites.mjs';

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

// The kinds the Engine reads from its own disk by itself. A private Conversation's are checked and staged first
// (lib/conversation-references.mjs). In a Team chat nobody is offered "@" for a file, so one typed there is words: an
// invisible joiner after its "@" keeps the Engine from reading it as a reference, and the Agent opens the file it names
// with its own tools, in its own folder. `asTyped` gives the words back as they were typed, for the thread. The same rule
// for what one Agent writes to another is gtmworks's plugin's (lib/engine/gtmworks-plugin/surface.py `words`).
const joiner='\u2060';
const fromDisk='(?=(?:diff|staged)\\b|(?:file|folder|git):)';
const readable=new RegExp(`(?<![\\w/])@${fromDisk}`,'g'), kept=new RegExp(`@${joiner}${fromDisk}`,'g');
/** @param {string} text */
export const asWords=text=>text.replace(readable,`@${joiner}`);
/** @param {string} text */
export const asTyped=text=>text.replace(kept,'@');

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

// format_reference_value: a value that holds a space or a bracket is quoted, with the first quote it does not hold; so is
// one whose end Hermes would leave out unquoted (trailing punctuation, an unbalanced closer), so it is read back whole.
/** @param {string} value */
function referenceValue(value) {
 if(!/[\s()[\]{}<>"'`]/.test(value)&&valueOf(value).raw===value) return value;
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
  references.push(shownAs(reference));
  at=reference.end;
 }
 return {references,words:references.length?text.slice(at).trim():text};
}

/** A message's words after an edit: the "@" references it began with and the cites after them (#5034) are its own, as they
 * were, and only what its person wrote between them changes. @param {string} body @param {string} words */
export function editedWords(body,words) {
 const {words:own,cites}=citesOf(body);
 const references=own.slice(0,own.length-leadingReferences(own).words.length).trim();
 return withCites(references?`${references} ${words.trim()}`:words,cites);
}
// What a reference is shown as: its kind and name, a staged file by its own name and a staged folder's listing as the
// folder. Only the staged path is kept, so a file of the work folder named like a listing (`x-folder.txt`) shows as one.
/** @param {Reference} reference @returns {{kind:ReferenceKind,name:string}} */
function shownAs(reference) {
 const kind=/** @type {ReferenceKind} */(reference.kind);
 const folder=kind==='file'?stagedFolder.exec(stagedName(reference.target)??'')?.[1]:undefined;
 if(folder) return {kind:'folder',name:folder};
 return {kind,name:kind==='url'?reference.target.replace(/^https?:\/\//i,''):reference.target.replace(/\/+$/,'').split('/').at(-1)||reference.target};
}

/** A message's words without the references it starts with, or their names when it is nothing else, a staged file in
 * the words named by its name: what names it in a title or a list, where a staged file's path means nothing to a person.
 * A Turn an Outside assistant sent (#2135) is named by its words, never by the assistant's mark at their head.
 * @param {string} text @returns {string} */
export function referenceWords(text) {
 const unmarked=outsideAssistantOf(text)??pressOf(text);
 if(unmarked) return referenceWords(unmarked.text);
 // The words it cites from a reply (#5034) are the Agent's: it is named by them only when it says nothing else.
 const own=namingWords(text);
 if(own!==String(text??'')) return referenceWords(own);
 // A Conversation the message links (#1505) heads it as an `@session:` line of its own, which names nothing to a person.
 const unlinked=String(text??'').replace(/^(?:@session:\S+(?:\n|$))+\n?/,'');
 if(unlinked!==text) return referenceWords(unlinked);
 const {references,words}=leadingReferences(text);
 let named=''; let at=0;
 for(const reference of referencesIn(words)) {
  if(reference.kind!=='file'||stagedName(reference.target)===null) continue;
  named+=words.slice(at,reference.start)+shownAs(reference).name; at=reference.end;
 }
 return named+words.slice(at)||references.map(reference=>reference.name).join(' ')||text;
}

/** Whether a message the Engine keeps is the one the page sent: the same words with the same references in the same
 * places, a file or folder the Engine staged (lib/conversation-references.mjs) matched to the one typed by the name it
 * was staged under. @param {string} kept @param {string} typed @returns {boolean} */
export function sameSentWords(kept,typed) {
 if(kept===typed) return true;
 const one=referencesIn(kept), other=referencesIn(typed);
 if(!one.length||one.length!==other.length) return false;
 let a=0; let b=0;
 for(const [index,reference] of one.entries()) {
  const theirs=/** @type {Reference} */(other[index]);
  if(kept.slice(a,reference.start)!==typed.slice(b,theirs.start)||!sameReference(reference,theirs)) return false;
  a=reference.end; b=theirs.end;
 }
 return kept.slice(a)===typed.slice(b);
}
/** @param {Reference} kept @param {Reference} typed */
function sameReference(kept,typed) {
 if(kept.raw===typed.raw) return true;
 const name=kept.kind==='file'?stagedName(kept.target):null;
 if(name===null) return false;
 const base=typed.target.replace(/\/+$/,'').split('/').at(-1)??'';
 return typed.kind==='file'?stagedAs(name,base):typed.kind==='folder'&&stagedAs(name,`${base}-folder.txt`);
}
// Whether the Engine staged a file named `original` as `name`: the same, or with `-<n>` before its suffix when the name
// was taken (tui_gateway/prompt_attachments.py: `{stem}-{counter}{suffix}`, Python's Path.stem and Path.suffix).
/** @param {string} name @param {string} original */
function stagedAs(name,original) {
 if(name===original) return true;
 const dot=original.lastIndexOf('.'); const stem=dot>0?original.slice(0,dot):original; const suffix=dot>0?original.slice(dot):'';
 return name.startsWith(`${stem}-`)&&name.endsWith(suffix)&&/^\d+$/.test(name.slice(stem.length+1,name.length-suffix.length));
}
