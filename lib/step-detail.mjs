import { workFolder } from './agent-toolsets.mjs';
import { caseInsensitive, caseSensitive } from './secret-text.mjs';

// What a Step opens to (#1475, spec #1460 B6; design-reference-conversation/5-reading-a-reply.html, "Steps"): the call's
// arguments and its raw answer as the Engine holds them (a session's tool call and its tool message, or the socket's
// tool.start and tool.complete), and the parts a person copies on their own: the query, the command, the path, the link,
// the code and the output, the links a search found, and the error a failed call answered. gtmworks keeps none of it
// (ADR 0033): it is read from the Engine each time, live from the socket or from the session once the reply is in.
// What a Step's line leaves out stays out when it is opened: a value that looks like a key, a password or a token, and
// any that names the Engine, line by line in text and key by key in data (lib/engine/sessions.mjs cleanPreview).

/** @typedef {'query'|'command'|'path'|'link'|'code'|'output'} StepFieldName */
/** @typedef {{name:StepFieldName,text:string}} StepField */
/** @typedef {{fields:StepField[],links:string[],args:string|null,answer:string|null,error:string|null,seconds:number|null}} StepDetail */

// shortcut: each part is cut at 64,000 characters, past which an Engine's answer is no longer read by a person; upgrade if
// a part people copy grows longer.
export const partSize=64000;
const engineName=/(^|[^\p{L}])hermes(?![\p{L}])/iu;
/** @param {unknown} raw */
const parsed=raw=>{ if(typeof raw!=='string') return raw; try { return JSON.parse(raw); } catch { return raw; } };
/** @param {string} text */
const bounded=text=>{ const points=Array.from(text); return points.length<=partSize?text:`${points.slice(0,partSize-1).join('')}…`; };
// What looks like a secret, as lib/secret-text.mjs secretLike reads it, but read once along the text: the sign-in inside an
// address is looked for from its `://`, with no bound on its user and password, so one written with no scheme, or longer
// than the write detector's parts, is left out too (#2019 review).
const urlStart='[a-z][a-z0-9+.-]{0,31}://';
const addressTail='://[^\\s/:@]+:[^\\s/@]+@';
// A JWT (secretLike's `eyJ….eyJ….…` pattern) is found by walking its dot-separated parts once, not by the pattern, which
// reads a long run of `eyJ` again from each one (#1475 review: 64,000 letters of them took seconds). It finds the same
// tokens, one written straight after other token letters too.
const jwtSource=caseSensitive.find(source=>source.startsWith('eyJ'));
/** @param {string} letter */
const tokenLetter=letter=>/[A-Za-z0-9_-]/.test(letter);
/** @param {string} text */
const jwtIn=text=>{
 const parts=text.split('.');
 const lead=parts.map(part=>{ let at=0; while(at<part.length&&tokenLetter(part[at])) at++; return at; });
 for(let at=0;at+2<parts.length;at++) {
  if(!parts[at+1].startsWith('eyJ')||lead[at+1]<13||lead[at+1]!==parts[at+1].length||lead[at+2]<10) continue;
  const part=parts[at]; let from=part.length; while(from>0&&tokenLetter(part[from-1])) from--;
  const start=part.indexOf('eyJ',from);
  if(start>=0&&part.length-start-3>=10) return true;
 }
 return false;
};
const secretPatterns=[...caseSensitive.filter(source=>source!==jwtSource).map(source=>new RegExp(source,'u')),
 ...caseInsensitive.map(source=>new RegExp(source.startsWith(urlStart)?addressTail:source,'iu'))];
const nameAndValue='\\s*[:=]\\s*';
// A sign-in header's name, whatever its scheme (`Basic`, a cookie, one a proxy reads): only `Bearer` is in
// lib/secret-text.mjs, which a Member's note and the database share, so these are read here (#1475 review).
const signInHeaderName=`(?<![\\w-])(?:proxy-authorization|authorization|set-cookie|cookie)["']?${nameAndValue}`;
// A secret's name with what follows it on its line (`password:` and the rest), from the patterns that name a secret before
// its value and from a sign-in header's, to follow a value written on the lines after it.
const secretNames=caseInsensitive.filter(source=>source.includes(`${nameAndValue}(`))
 .map(source=>new RegExp(`${source.slice(0,source.indexOf(nameAndValue)+nameAndValue.length)}(?<rest>.*)$`,'iu'))
 .concat(new RegExp(`${signInHeaderName}(?<rest>.*)$`,'iu'));
const indentOf=(/** @type {string} */ line)=>line.length-line.trimStart().length;
// The lines after a secret's name that hold its value: a quoted value opened and not closed on the name's line runs to the
// line that closes it, three quotes (`"""`, `'''`) to the line with three; any other (a YAML block, nothing or a comment
// after the name, a plain value) to the last line after it that is set in further than the name.
// Whether text holds the quote that closes a quoted value: one not escaped (`\\"` in a double-quoted one, `''` in a
// single-quoted one, as YAML and JSON write them). A value opened with three quotes (TOML's `"""` and `'''`) closes on
// three.
/** @param {string} text @param {string} quote */
const closes=(text,quote)=>{
 for(let at=0;at<text.length;at++) {
  if(quote[0]==='"'&&text[at]==='\\') { at++; continue; }
  if(!text.startsWith(quote,at)) continue;
  if(quote==='\''&&text[at+1]==='\'') { at++; continue; }
  return true;
 }
 return false;
};
/** @param {string[]} lines @param {number} at @returns {number} the last line of the value */
const valueEnd=(lines,at)=>{
 const named=secretNames.map(pattern=>pattern.exec(lines[at])).find(match=>match?.groups?.rest!==undefined);
 if(!named?.groups) return at;
 // A YAML tag or anchor before the value (`!!str`, `&db`) is not the value: what follows it is.
 const rest=named.groups.rest.trim().replace(/^(?:[!&]\S*\s*)+/u,'');
 const quote=['"""','\'\'\'','"','\''].find(each=>rest.startsWith(each));
 if(quote) {
  if(closes(rest.slice(quote.length),quote)) return at;
  let end=at+1;
  for(;end<lines.length&&!closes(lines[end],quote);end++);
  return Math.min(end,lines.length-1);
 }
 // Anything else (nothing, a comment, a block's header, a plain value) runs on over every line after it that is blank or
 // set in further than the name, as YAML reads a block and a plain value written over lines.
 let end=at;
 for(let next=at+1;next<lines.length&&(!lines[next].trim()||indentOf(lines[next])>named.index);next++) if(lines[next].trim()) end=next;
 return end;
};
// A sign-in header with a value; its value over the lines after it is read with the secrets' (secretNames).
const signInHeader=new RegExp(`${signInHeaderName}\\S`,'iu');
/** @param {string} text */
const secretIn=text=>jwtIn(text)||signInHeader.test(text)||secretPatterns.some(pattern=>pattern.test(text));
// A private key's whole block goes, not its first line alone: only that line looks like one.
const keyStart=/-----BEGIN [A-Z ]*PRIVATE KEY-----/; const keyEnd=/-----END [A-Z ]*PRIVATE KEY-----/;
const keyBlock=new RegExp(`${keyStart.source}[\\s\\S]*?(${keyEnd.source}|$)`,'g');
/** @param {string} text */
export const noControls=text=>text.toWellFormed().replace(/[\u0000-\u0008\u000e-\u001f\u007f-\u009f]+/g,' ');
// What a line's neighbours leave out: a secret split over two lines, and a secret's name whose value runs on over the lines
// after it, which takes them all (a YAML block, a quoted value split over lines).
/** @param {string[]} lines @param {boolean[]} out */
const overLines=(lines,out)=>{
 for(let at=0;at+1<lines.length;at++) if(!out[at]&&!out[at+1]&&secretIn(`${lines[at]} ${lines[at+1].trim()}`)) out[at]=out[at+1]=true;
 for(let at=0;at<lines.length;at++) { const end=valueEnd(lines,at); if(end>at) { out.fill(true,at,end+1); at=end; } }
};
// A part of a file may hold a private key's lines and not the BEGIN above them. A line as wide as a key's (64 letters or
// more in a PEM file, 60 taken here) that mixes capitals, small letters and digits and holds nothing else is read as one, with the shorter
// last line right after it; so are the ones right above an END. Other text in base64 is left out with them. A path from the
// root, four folders deep or more, is no key's line, and an END named inside a line (a command, code) ends no key.
const deepPath=/^\s*(?:\/[^/]+){4}/; const keyEndLine=new RegExp(`^\\s*${keyEnd.source}`);
const keyLetters=/^\s*[A-Za-z0-9+/]+={0,2}\s*$/;
/** @param {string} line */
const keyWide=line=>keyLetters.test(line)&&!deepPath.test(line)&&line.trim().length>=60&&/[A-Z]/.test(line)&&/[a-z]/.test(line)&&/\d/.test(line);
/** @param {string[]} lines @param {boolean[]} key */
const keyLines=(lines,key)=>{
 for(let at=0;at<lines.length;at++) {
  if(keyWide(lines[at])||at>0&&key[at-1]&&keyWide(lines[at-1])&&keyLetters.test(lines[at])) key[at]=true;
  if(keyEndLine.test(lines[at])) { key[at]=true; for(let up=at-1;up>=0&&!key[up]&&keyLetters.test(lines[up]);up--) key[up]=true; }
 }
};
// What stands before a file's line in a Step's text: its number, as `read_file` (`12|`), `cat -n` (a tab, escaped in an
// answer that is no JSON) and `grep -n` give it, and a diff's sign (never the first of the five dashes of an END line).
const lineNumber=/\d+(?:[|:\t-]|\\t)/.source;
const linePrefix=new RegExp(`^\\s*(?:${lineNumber})?(?:[-+](?!-{1,4}(?!-)))?`);
// The file's name `grep -r` writes before that: with a colon, or a dash on the lines around a match, which is read as a
// name's only before a line's number, after an extension or after an SSH key's name (`id_rsa`). A name of the text's own is
// no file's: `digest: <value>` has a space after it, and a checksum's (`sha512-<value>`) and an address's are known.
const filePrefix=new RegExp(`^\\s*(?!${lineNumber}|https?:|sha\\d+[:-])(?:${[/[^\s:][^:]*:(?=\S)/,/[^\s:][^:]*-(?=\d+-)/,/(?=\S)[^:]*(?:\.|\bid_)\w+(?::(?=\s{2}|\t)|-)/].map(each=>each.source).join('|')})`,'i');
// The parts of a line that may each be a file's line. An answer the Engine wrote a note after is no JSON, so a file in it is
// one line with its line ends escaped, and its first and last lines stand against the JSON around them: they are read up to
// the quote that opens or closes them. A file's only line is the whole value of the field that holds a file or a command's
// output; any other whole value is the text's own. What is not read is an empty line, so the lines beside it do not meet.
const fileField=/^(?:content|output)$/;
/** @param {string} line @returns {string[]} */
const fileLines=line=>line.split(/(?:\\r)?\\n/).flatMap((part,at,parts)=>{
 const pieces=part.split(/(?<!\\)"/); const last=pieces.length-1;
 if(!last) return pieces;
 return pieces.map((piece,index)=>{
  const endsText=index===0&&at>0; const startsText=index===last&&at<parts.length-1;
  const wholeField=index>1&&index<last&&/^\s*:\s*$/.test(pieces[index-1])&&fileField.test(pieces[index-2]);
  return endsText||startsText||wholeField?piece:'';
 });
});
// The lines of a Step's text that hold a private key's, past what stands before each. A key ends with its file, so an empty
// line is read between two files' lines.
/** @param {string[]} lines @returns {Set<number>} */
const keyLineNumbers=lines=>{
 /** @type {{at:number,text:string}[]} */ const parts=[]; let last='';
 lines.forEach((line,at)=>{
  for(const part of fileLines(line)) {
   const before=filePrefix.exec(part)?.[0]??''; const file=before.slice(0,-1);
   if(file!==last) parts.push({at,text:''});
   last=file;
   parts.push({at,text:part.slice(before.length).replace(linePrefix,'')});
  }
 });
 /** @type {boolean[]} */ const key=[]; keyLines(parts.map(part=>part.text),key);
 return new Set(parts.filter((_,at)=>key[at]).map(part=>part.at));
};
/** Which lines of a file are left out, for what is drawn line by line (lib/file-changes.mjs), by the rules of `keptText`;
 * a private key's lines are all left out. The lines hold no line end and no control character. @param {string[]} lines */
export function linesLeftOut(lines) {
 /** @type {boolean[]} */ const key=[]; let inside=false;
 for(const line of lines) { if(keyStart.test(line)) inside=true; key.push(inside); if(keyEnd.test(line)) inside=false; }
 keyLines(lines,key);
 const read=lines.map((line,at)=>key[at]?'':line);
 const out=read.map((line,at)=>key[at]||secretIn(line)||engineName.test(line));
 overLines(read,out);
 return out;
}
// Text keeps its lines but those that look like a secret or name the Engine; a secret whose value is on the lines after its
// name (YAML's `password:` then the value, a block, a quoted value split over lines) takes them all. It is cut to a part's size before it is read. Nothing kept is
// none. A control character that is not a line end is a space before it is read, so one cannot hide a secret's name from the
// patterns above and then be drawn as a space with its value beside it (#1640 review).
/** @param {string} text */
const keptText=text=>{
 const whole=noControls(text); const cut=bounded(whole);
 const lines=cut.replace(/\r\n?/g,'\n').replace(keyBlock,'').split('\n');
 const out=lines.map(line=>secretIn(line)||engineName.test(line));
 // A line the cut ends inside is read with what the cut took from it (up to a thousand letters more), so a secret the cut
 // splits (an address's sign-in cut before its `@`, a private key's line) is not kept as its harmless-looking start.
 const read=[...lines];
 if(cut!==whole) {
  const rest=Array.from(whole.slice(cut.length-1)).slice(0,1000).join('').split(/\r|\n/)[0];
  const last=lines.length-1;
  read[last]=`${lines[last].slice(0,-1)}${rest}`;
  if(secretIn(read[last])) out[last]=true;
 }
 for(const at of keyLineNumbers(read)) out[at]=true;
 overLines(lines,out);
 const kept=lines.filter((_,at)=>!out[at]).join('\n');
 return kept.trim()?kept:undefined;
};
// Data keeps its shape, less each value, or key and value, that looks like a secret or names the Engine.
/** @param {unknown} value @param {number} [depth] @returns {unknown} */
function kept(value,depth=0) {
 if(typeof value==='string') return keptText(value);
 if(typeof value==='number'||typeof value==='boolean'||value===null) return value;
 if(depth>20||typeof value!=='object') return undefined;
 if(Array.isArray(value)) return value.map(each=>kept(each,depth+1)).filter(each=>each!==undefined);
 /** @type {Record<string,unknown>} */ const out={};
 for(const [key,each] of Object.entries(value)) {
  // A key that names a secret (password, api_key, token…) leaves its value out whatever it holds.
  if(engineName.test(key)||secretIn(`${key}: "value"`)) continue;
  const one=kept(each,depth+1);
  if(one!==undefined) out[key]=one;
 }
 return out;
}
/** @param {unknown} value */
const shown=value=>value===undefined||value===null?null:bounded(typeof value==='string'?value:JSON.stringify(value,null,2));
/** @param {unknown} value */
const textOf=value=>typeof value==='string'&&value.trim()?bounded(value):null;
/** @param {unknown} data @param {string[]} keys */
const firstOf=(data,keys)=>{
 if(!data||typeof data!=='object'||Array.isArray(data)) return null;
 for(const key of keys) {
  const value=/** @type {Record<string,unknown>} */(data)[key];
  const text=textOf(Array.isArray(value)&&value.length===1?value[0]:value);
  if(text) return text;
 }
 return null;
};
// The error a failed call answered: its text, or the message of the error it holds (a connector's `{error:{message}}`).
/** @param {unknown} said @param {number} [depth] @returns {string|null} */
const errorOf=(said,depth=0)=>{
 if(typeof said==='string') return textOf(said);
 if(depth>2||!said||typeof said!=='object'||Array.isArray(said)) return null;
 for(const key of ['error','message','user_summary','output','stderr']) { const text=errorOf(/** @type {Record<string,unknown>} */(said)[key],depth+1); if(text) return text; }
 return null;
};
// The first line of the error a failed call answered (#1640), short enough to sit under its row without opening it: the
// Engine's words, cleaned as a preview is, cut with an ellipsis. The whole error stays in what the Step opens to.
const errorSize=300;
/** @param {unknown} answer @returns {string|null} */
export function errorLine(answer) {
 const text=errorOf(kept(parsed(answer)));
 const first=text?.split(/\r\n?|\n|\u2028|\u2029/).find(line=>line.trim());
 if(!first) return null;
 const clean=first.replace(/[\u0000-\u001f\u007f-\u009f]+/g,' ').replace(/\s+/g,' ').trim();
 if(!clean) return null;
 const points=Array.from(clean);
 return points.length<=errorSize?clean:`${points.slice(0,errorSize-1).join('').trimEnd()}…`;
}
const web=/^https?:\/\/\S+$/i;
// The links an answer holds: each `url` in it, in order, once (Hermes's web search answers `data.web[].url`, its page
// reader `results[].url`).
/** @param {unknown} data @returns {string[]} */
function linksIn(data) {
 /** @type {string[]} */ const found=[];
 /** @param {unknown} value @param {number} depth */
 const walk=(value,depth)=>{
  if(found.length>=50||depth>6||!value||typeof value!=='object') return;
  if(Array.isArray(value)) { for(const each of value) walk(each,depth+1); return; }
  const url=/** @type {Record<string,unknown>} */(value).url;
  if(typeof url==='string'&&web.test(url)&&!found.includes(url)) found.push(url);
  for(const each of Object.values(value)) walk(each,depth+1);
 };
 walk(data,0);
 return found;
}

// A file call's arguments as they name a file in the Agent's own folder, by the name from there. The Engine runs a read by
// name, and a patch of several files, on whole paths (gtmworks-plugin/patch_paths.py), and says them so while the Turn is live.
const fileCalls=new Set(['read_file','write_file','patch']);
/** @param {string} tool @param {unknown} args @param {string|null} [profile] */
function fromOwnFolder(tool,args,profile) {
 if(!profile||!fileCalls.has(tool)||!args||typeof args!=='object') return args;
 const own=`${workFolder}/${profile}/`;
 const {path,patch}=/** @type {{path?:unknown,patch?:unknown}} */(args);
 return {...args,
  ...(typeof path==='string'&&path.startsWith(own)?{path:path.slice(own.length)}:{}),
  // A patch of several files names each on a line of its own, `*** Update File: <path>`.
  ...(typeof patch==='string'?{patch:patch.replace(/^\*\*\*.*$/gm,line=>line.replaceAll(own,''))}:{})};
}

/**
 * A call's detail from its arguments and, once it ended, its answer, as the Engine gave them (JSON text or parsed).
 * `profile`: the Agent's, whose own folder its file calls are named from.
 * @param {{tool:string,args:unknown,answer?:unknown,ended:boolean,failed:boolean,seconds?:number|null,profile?:string|null}} call
 * @returns {StepDetail}
 */
export function stepDetail({tool,args,answer,ended,failed,seconds=null,profile=null}) {
 const given=kept(fromOwnFolder(tool,parsed(args),profile)); const said=ended?kept(parsed(answer)):undefined;
 /** @type {StepField[]} */ const fields=[];
 /** @param {StepFieldName} name @param {string|null} text */
 const field=(name,text)=>{ if(text) fields.push({name,text}); };
 const asked=given&&typeof given==='object'&&!Array.isArray(given)?/** @type {Record<string,unknown>} */(given):{};
 field('query',firstOf(asked,['query','queries','pattern','q']));
 field('command',firstOf(asked,['command','cmd']));
 field('path',firstOf(asked,['path','file_path','filename']));
 const asks=Array.isArray(asked.urls)?asked.urls.filter(url=>typeof url==='string'&&web.test(url)):[];
 const link=firstOf(asked,['url','link'])??(asks.length===1?asks[0]:null);
 field('link',link&&web.test(link)?link:null);
 field('code',firstOf(asked,['code','content','new_string','patch']));
 const error=failed&&ended?errorOf(said):null;
 const output=ended?textOf(typeof said==='string'?said:firstOf(said,['output','stdout','content','result','text'])):null;
 if(output&&output!==error) field('output',output);
 const found=ended?linksIn(said).filter(url=>url!==link):[];
 return {fields,links:[...(asks.length>1?asks:[]),...found.filter(url=>!asks.includes(url))],args:shown(given),answer:ended?shown(said):null,error,
  seconds:typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=0?Math.round(seconds*10)/10:null};
}
