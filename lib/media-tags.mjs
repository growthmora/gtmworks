import { libraryName } from './library-rules.mjs';

// The `MEDIA:` tags an Agent's reply names its files by (#708, ADR 0028), read without anything else: lib/reply-files.mjs
// keeps the files a finished Run hands over, and every screen that shows a reply takes a tag still in it out.
// `MEDIA:` then the path: in backticks or quotes, or a run with no space. The tag itself may be in backticks or quotes,
// as a model writes code. A path that starts at a folder (`/`, `~/`, `./`) may hold spaces up to the first file extension
// it reaches (`/work/…/my report.pdf`). A bare path's closing punctuation is the sentence's, not the path's. A tag names a
// file: a path from a folder, or a name with an extension, so words after "MEDIA:" in a sentence ("Social MEDIA: tips")
// are no tag.
const tagPattern=/[ \t]*([`"']?)MEDIA:[ \t]*(`[^`\n]+`|"[^"\n]+"|'[^'\n]+'|(?:\/|~\/|\.\/)[^\n`"]*?\.[A-Za-z0-9]{1,10}(?=[.,;:!?)\]}`"']*(?:\s|$))|[^\s`"']+)\1/g;
const trailing=/[.,;:!?)\]}*_]+$/;
const fileLike=/\.[A-Za-z0-9]{1,10}$|^(?:\/|~\/|\.\/)./;

// A file an Agent names by its full path in its own work folder, or in the Company's shared folder (#2481), with no tag (#1319, ADR 0028) is handed as a tagged one
// is: a model may write the path alone, or inside a sentence ("The path: /work/<profile>/…"), and the person can open
// neither. Only the work folder of a profile given is read so (`anyAgent`, for a view that only hides words and serves
// nothing, reads every Agent's): a path anywhere else is not gtmworks's to rewrite. The path may be in backticks; it must
// start the word it is in, each of its parts starts with no space (and a folder's ends with none, so a path never runs
// on into the next one), and it runs, spaces and Arabic letters too, up to the
// first file extension followed by the sentence's own punctuation, a space or the line's end. With no tag to say a file
// was meant, a path never crosses a comma, a semicolon or a dash, and one holding a space needs an extension of two
// characters at least with a letter in it, so a folder written before more words ("…/notes e.g. the brief") is no file.
// A path inside a fenced code block is left as written: the block is code the Agent shows as it is, and rewriting it
// would change that code.
//
// A model that has just written one full path names the next files alone, "in the same folder" (#4445). A line outside a
// code block that is only a file's name, a list mark, bold or backticks round it allowed, is looked for in the folder of the
// nearest full path above it, in the same folders a bare path is read in. It is a file only when that folder holds it
// (`held`, from the folder's own listing: lib/held-files.mjs); otherwise the line stays as it was written, since the
// Agent may only be talking about a file.
//
// On a Card the Agents write a path from the folder they work in (#5772): `folder/sub/name.pdf`, in backticks or alone on its
// line. It is looked for in the folders given (`from`, the Agent's own first, then the Company's shared one), and is a file
// only when one of them holds it. A name alone there is looked for in the folder of the nearest path before it, a relative
// one too, and may stand inside a sentence when it is in backticks (cardFileTags).
export const anyAgent=Symbol('any Agent');
const workFolder='/work';
const profileName='[A-Za-z0-9_-]{1,64}';
// The Company's shared space, `cs-<company id>` (lib/shared-skills.mjs sharedSpace): its folder of the work folder is the
// Agents' shared one, so a bare path in it is a file handed over too (#2481). Whose space it is is checked where it is read.
const spaceName='cs-[0-9a-f]{32}';
// Where the Engine keeps the images and videos it made for a profile, as its tools name them (lib/engine/files.mjs).
const madeFolder=(/** @type {string[]} */own)=>`/opt/data/profiles/(?:${own.join('|')})/cache/generated/(?:images|videos)`;
const closing='.,;:!?)\\]}»”’،؛؟*_';
const partStart='[^\\s/\\n`"\'«»“”,;،؛—–]'; const partRest='[^/\\n`"\'«»“”,;،؛—–]';
// A folder's part holds no file's ending before a space: there the path is a file, and what follows is the sentence.
const folderRest=`(?:(?!\\.[A-Za-z0-9]{1,10}[${closing}]*\\s)${partRest})`;
/** The first folders of the work folder a bare path is read in, as patterns. @param {readonly string[]|typeof anyAgent} profiles */
function ownFolders(profiles) {
 const own=profiles===anyAgent?[profileName]:profiles.filter(profile=>new RegExp(`^${profileName}$`).test(profile));
 if(profiles!==anyAgent&&own.length) own.push(spaceName);
 return own;
}
/** @param {string[]} own */
function barePattern(own) {
 return own.length?new RegExp(`(?<![\\p{L}\\p{N}_/~.\\\\-])(\`?)((?:${workFolder}/(?:${own.join('|')})|${madeFolder(own)})/(?:${partStart}(?:${folderRest}*[^\\s/])?/)*(?:${partStart}${partRest}*?)?\\.([A-Za-z0-9]{1,10}))\\1(?=[${closing}\`"'“”]*(?:\\s|$))`,'gu'):null;
}
// A path with a space whose extension reads as the end of a word ("e.g") is no file.
const plainExtension=(/** @type {string} */path,/** @type {string} */extension)=>!/\s/.test(path)||(extension.length>1&&/[A-Za-z]/.test(extension));
// A line's file name when it holds nothing else, or null: its list mark, then bold, italic or backticks round it, taken off.
const listMark=/^\s*(?:(?:[-+*•]|\p{N}{1,3}[.)])\s+)?/u;
const wraps=['**','__','`','*','_'];
/** What a line holds once its list mark and the marks round the rest are taken off. @param {string} line */
function unwrapped(line) {
 let left=line.replace(listMark,'').trim();
 for(let mark;(mark=wraps.find(each=>left.length>2*each.length&&left.startsWith(each)&&left.endsWith(each)));) left=left.slice(mark.length,-mark.length).trim();
 return left;
}
/** A file's name, or its path from a folder, when the words are nothing else; null for any other. @param {string} words */
function plainFile(words) {
 const path=words.trim().replace(/^(?:\.\/)+/,'');
 const extension=/\.([0-9]*[A-Za-z][A-Za-z0-9]*)$/.exec(path)?.[1]??'';
 return extension&&extension.length<=10&&path.split('/').every(libraryName)&&plainExtension(path,extension)?path:null;
}
/** @param {string} line */
const nameAlone=line=>{ const words=unwrapped(line); return words.includes('/')?null:plainFile(words); };
// The punctuation a sentence ends with after a path alone on its line.
const sentenceEnd=/[.,;:!?،؛؟]+\s*$/;
const folderOf=(/** @type {string} */path)=>path.slice(0,path.lastIndexOf('/'));
// Words in backticks, by one mark or more: each span is read whole, so one that names no file never lends its closing mark
// to the next.
const inBackticks=/(?<!`)(`+)([^`\n]+)\1(?!`)/g;
// What stands for a file while the rest of its line is read: its number among the line's files between two marks of no
// letter, which count as no words (bareMarks).
const standing=/\uE000(\d+)\uE001/g;
// A file's key holds its number in two digits (lib/conversation-messages.ts fileKey): a name past that is left as words.
const numbered=100;
// A fence opens a code block (three backticks or tildes or more, as CommonMark reads one); only a line of the same mark
// at least as long, with nothing after it but spaces, closes it.
const fence=/^ {0,3}(`{3,}|~{3,})(.*)$/;
const closes=(/** @type {string} */opener,/** @type {RegExpExecArray|null} */found)=>!!found&&found[1][0]===opener[0]&&found[1].length>=opener.length&&!found[2].trim();
// The other ways a model writes a file it hands over, read as the two above (Omar, 2026-12-23): a Markdown picture or link
// to a path, an HTML picture, the tag in bold, in angle brackets or in small letters, an address of the file
// (`file://`, `sandbox:`), and the Engine's own name for the work folder (`/opt/data/work`), which its file tools answer
// with. A picture goes, since the file is drawn under the reply; a link keeps its words and leads to the file.
const engineWork=/(?<![\p{L}\p{N}_/~.\\-])\/opt\/data\/work(?=\/)/gu;
const scheme=/(?:\bfile:\/\/(?:localhost)?|\bsandbox:)(?=\/)/gi;
const looseTag=/\bmedia:[ \t]*(?:\*\*|__|\*)?(<?)(?=[/~.`"'])([^\n]*?\.[a-z0-9]{1,10})(?:>|\*\*|__|\*)(?=[.,;:!?)\]}*_]*(?:\s|$))/gi;
const smallTag=/\bmedia:(?=[ \t]*[`"']?(?:\/|~\/|\.\/))/gi;
const target='\\([ \\t]*<?((?:MEDIA:[ \\t]*)?(?:(?!\\]\\()[^\\n<>"])*?\\.[A-Za-z0-9]{1,10})>?(?:[ \\t]+(?:"[^"\\n]*"|\'[^\'\\n]*\'))?[ \\t]*\\)';
const picture=new RegExp(`!\\[([^\\]\\n]*)\\]${target}`,'g');
const fileLink=new RegExp(`(?<!!)\\[([^\\]\\n]*)\\]${target}`,'g');
const htmlPicture=/<(img|video|audio)\b[^>\n]*?\bsrc=(["'])([^"'\n]+)\2[^>\n]*>(?:<\/\1>)?/gi;
const opened=/\.(?:pdf|docx?|xlsx?|pptx?|csv|tsv|txt|md|html?|json|png|jpe?g|gif|webp|svg|mp4|webm|mp3|m4a|wav|ogg)$/i;
// The folders of a machine's disk, so a link to one of gtmworks's own screens (`/c/…`) is never taken for a file.
const onDisk=/^\/(?:work|opt|tmp|home|root|var|mnt|data|srv|usr)\//;
/** The path a picture or a link leads to, as it is on the disk, or null for an address on the web, a screen of gtmworks's
 * or words. A relative one is a picture's (`near`), or a link's to a kind of file people open: any other may be a site
 * written without its scheme.
 * @param {string} raw @param {boolean} near */
function targetPath(raw,near) {
 let path=raw.replace(/^MEDIA:[ \t]*/i,'').trim();
 try { path=decodeURIComponent(path); } catch { /* the path as written */ }
 if(path.startsWith('/')) return onDisk.test(path)&&fileLike.test(path)?path:null;
 return (near||path!==raw.trim()||opened.test(path))&&!/^[a-z][a-z0-9+.-]*:|^www\.|[?#]/i.test(path)?path:null;
}
/** The lines of a text without the fences of a block that holds only files: a list of paths shown as code opens nothing.
 * @param {string[]} lines @param {(line:string)=>boolean} isFile */
function withoutFileFences(lines,isFile) {
 /** @type {string[]} */ const out=[];
 for(let at=0;at<lines.length;at++) {
  const open=fence.exec(lines[at]);
  if(!open) { out.push(lines[at]); continue; }
  let end=at+1;
  while(end<lines.length&&!closes(open[1],fence.exec(lines[end]))) end++;
  const inside=lines.slice(at+1,end), held=inside.filter(line=>line.trim());
  if(end<lines.length&&/^(?:text|txt|plaintext|)$/i.test(open[2].trim())&&held.length&&held.every(isFile)) out.push(...inside);
  else out.push(...lines.slice(at,end+1));
  at=end;
 }
 return out;
}

// What is left of a line once its files are taken out, when it held nothing else: marks a list, a number, a bold or a
// quote leaves round a path are not words.
const bareMarks=/[\s\p{N}\uE000\uE001`"'«»“”‘’()[\]{}.,;:!?،؛؟*_>#-]/gu;

// The reply's text without its tags, and each file's path in order, each once. A line that held only tags or bare paths
// goes with them; a bare path inside a sentence leaves the file's name in its place. A text with no file is handed back
// exactly as it was. `profiles`: the Agents whose own work folders a bare path is read in; none reads tags alone.
/** @param {string} text @param {readonly string[]|typeof anyAgent} [profiles] @returns {{body:string,paths:string[]}} */
export const takeFileTags=(text,profiles=[])=>{ const {body,paths}=replaceFileTags(text,()=>'',profiles); return {body,paths}; };
// The same, with each file a line names alone beside a full path (#4445): `beside`, its full path, each once, in order. A
// line whose file `held` has goes; any other stays as written. `beside` holds the names no folder has too: a file's number
// is its place in `paths` and then in `beside`, so a folder that gains or loses a file never moves another file's number.
/** @param {string} text @param {readonly string[]} profiles @param {ReadonlySet<string>} [held] @returns {{body:string,paths:string[],beside:string[]}} */
export function replyFileTags(text,profiles,held) {
 const {body,paths,beside}=replaceFileTags(text,()=>'',profiles,held);
 return {body,paths,beside};
}
// The reply's text with each file told by its name where its tag or bare path was, never its path (#1435, #1319): the
// words of a Run whose files are listed apart from it.
/** @param {string} text @param {readonly string[]|typeof anyAgent} [profiles] */
export const namedFileTags=(text,profiles=[])=>replaceFileTags(text,fileTagName,profiles).body;
/** Where a relative path of a Card's text is looked for, the first that holds it taken, and the full paths found to be there.
 * With no folder to look in (`from`), nothing is looked for.
 * @typedef {{from:readonly string[],held:ReadonlySet<string>}} Near */
/** A file a Card's text names with no full path: each full path it may be at, and the one it is at, or null.
 * @typedef {{looked:string[],at:string|null}} NearFile */
/** The files of a text an Agent wrote on a Card (#5772): `paths` as takeFileTags reads them, then those it names by a relative
 * path or a name alone (`near`), each once and in order whether or not it is there, so a file's number is its place in
 * `paths` and then in `near` and never moves. One that is there leaves the text as any other file does; one that is not
 * stays exactly as written. `named`: each file keeps its name where it was, one alone on its line too.
 * @param {string} text @param {readonly string[]} profiles @param {Near} near @param {{named?:boolean}} [how]
 * @returns {{body:string,paths:string[],near:NearFile[]}} */
export function cardFileTags(text,profiles,near,{named=false}={}) {
 const {body,paths,near:found}=replaceFileTags(text,named?fileTagName:()=>'',profiles,undefined,near);
 return {body,paths,near:found};
}
/** @param {string} text @param {(path:string)=>string} name what a file leaves in the text @param {readonly string[]|typeof anyAgent} profiles
 * @param {ReadonlySet<string>} [held] the full paths of the files named alone that their folder holds
 * @param {Near} [near] a Card's: its relative paths and the names in its sentences are read too
 * @returns {{body:string,paths:string[],beside:string[],near:NearFile[]}} */
function replaceFileTags(text,name,profiles,held,near) {
 const paths=/** @type {string[]} */([]); const alone=/** @type {string[]} */([]);
 const own=ownFolders(profiles); const bare=barePattern(own);
 const full=own.length?new RegExp(`^${workFolder}/(?:${own.join('|')})/`):null;
 // The folder of the nearest path above the line being read: each one it may be (`all`), and what is known of it (`now`), which
 // differ only for a relative path that was found.
 let folder={all:/** @type {string[]} */([]),now:/** @type {string[]} */([])};
 const within=(/** @type {string} */path)=>{ if(full?.test(path)) folder={all:[folderOf(path)],now:[folderOf(path)]}; };
 const named=(/** @type {string} */path)=>{ if(!paths.includes(path)) paths.push(path); within(path); };
 const nearFiles=/** @type {Map<string,NearFile>} */(new Map());
 /** Where the file a Card's text names by a relative path or a name alone is, or null. @param {string} file */
 const lookNear=file=>{
  const relative=file.includes('/'); const roots=relative?{all:near?.from??[],now:near?.from??[]}:folder;
  const looked=roots.all.map(each=>`${each}/${file}`); const key=looked.join('\n');
  if(!near?.from.length||!looked.length||!nearFiles.has(key)&&nearFiles.size>=numbered) return null;
  const known=nearFiles.get(key)??{looked,at:null}; nearFiles.set(key,known);
  known.at??=roots.now.map(each=>`${each}/${file}`).find(path=>near.held.has(path))??null;
  if(relative) {
   // A folder with a space in it may be words (`node scripts/make.mjs`): until its file is found the path before it counts too.
   const unsure=/\s/.test(folderOf(file)); const here=looked.map(folderOf);
   folder={all:unsure?[...here,...folder.all]:here,now:known.at?[folderOf(known.at)]:unsure?folder.now:here};
  }
  return known.at;
 };
 /** A Card's line with each file it names in backticks taken out for its mark, read with the full paths before each.
  * @param {string} line */
 const nearInLine=line=>{
  const files=/** @type {string[]} */([]); let read=0; let last=/** @type {typeof folder|null} */(null);
  const above=(/** @type {string} */part)=>{ const path=bare?[...part.matchAll(bare)].at(-1)?.[2]:undefined; if(path) { within(path); last=null; } };
  const left=line.replace(inBackticks,(whole,ticks,words,at)=>{
   // A tag's own path (`MEDIA:`) and a link's words are no file of their own.
   const taken=ticks.length>1||/^media:/i.test(words.trim())||/\bmedia:[ \t]*$/i.test(line.slice(0,at))||line.startsWith('](',at+whole.length);
   const file=taken?null:plainFile(words);
   if(!file) return whole;
   above(line.slice(read,at)); read=at+whole.length;
   const path=lookNear(file); if(file.includes('/')) last=folder;
   return path?`\uE000${files.push(path)-1}\uE001`:whole;
  });
  above(line.slice(read));
  return {left,files,last};
 };
 /** A line as the readers below take it: the other ways of writing a path turned into the one they read. @param {string} line */
 const plain=line=>line.replace(scheme,'').replace(engineWork,workFolder).replace(looseTag,(_whole,_open,path)=>`MEDIA:\`${path.replace(/^["'`]+/,'')}\``).replace(smallTag,'MEDIA:');
 /** A line that is one full path and nothing else, a comma or a dash in its name included. @param {string} line */
 const wholePath=line=>{
  const path=unwrapped(line);
  const extension=/\.([A-Za-z0-9]{1,10})$/.exec(path)?.[1]??'';
  return full?.test(path)&&!path.slice(1).includes(`${workFolder}/`)&&extension&&plainExtension(path,extension)&&!/[`"«»“”]/.test(path)?path:null;
 };
 let open=/** @type {string|null} */(null);
 const lines=withoutFileFences(text.split('\n'),line=>{ const said=plain(line).trim(); return !!wholePath(said)||/^MEDIA:[ \t]*\S/.test(said)&&!said.replace(tagPattern,'').trim(); }).flatMap(line=>{
  const found=fence.exec(line); const code=open!==null||!!found;
  if(open===null) open=found?found[1]:null;
  else if(closes(open,found)) open=null;
  let tagged=false;
  const {left:said,files,last}=code||!near?{left:code?line:plain(line),files:[],last:null}:nearInLine(plain(line));
  // A picture's file is drawn under the reply; a link keeps its words, and leads to the file by its name.
  const drawn=code||!own.length?said:said.replace(htmlPicture,(whole,_tag,_quote,raw)=>{ const path=targetPath(raw,true); if(!path) return whole; tagged=true; named(path); return name(path); })
   .replace(picture,(whole,_alt,raw)=>{ const path=targetPath(raw,true); if(!path) return whole; tagged=true; named(path); return name(path); })
   .replace(fileLink,(whole,words,raw)=>{ const path=targetPath(raw,false); if(!path) return whole; tagged=true; named(path);
    return name(path)?words||name(path):words.trim()?`[${words}](${encodeURIComponent(fileTagName(path)).replace(/[()]/g,mark=>mark==='('?'%28':'%29')})`:''; });
  let left=drawn.replace(tagPattern,(whole,_quote,raw)=>{
   const unquoted=/^[`"']/.test(raw)?raw.slice(1,-1).trim():raw;
   const end=/^[`"']/.test(raw)?'':trailing.exec(unquoted)?.[0]??'';
   const path=end?unquoted.slice(0,-end.length):unquoted;
   if(!fileLike.test(path)) return whole;
   tagged=true; named(path);
   // A name keeps the space before its tag, so it does not run into the word before it; a tag taken out takes it along.
   const shown=name(path);
   return (shown?whole.slice(0,whole.length-whole.trimStart().length):'')+shown+end;
  });
  const whole=!code&&!tagged?wholePath(said):null;
  if(whole) { named(whole); const shown=name(whole); return shown?[shown]:[]; }
  /** The line with each of a Card's files by its name. @param {string} words */
  const filled=words=>words.replace(standing,(mark,at)=>files[at]?fileTagName(files[at]):mark);
  if(bare&&!code) {
   const found=/** @type {string[]} */([]);
   const each=(/** @type {string} */as)=>left.replace(bare,(whole,_tick,path,extension)=>{
    if(!plainExtension(path,extension)) return whole;
    if(!as) found.push(path);
    return as&&fileTagName(path);
   });
   const without=each('');
   if(found.length) {
    found.forEach(named); tagged=true;
    // A line that named its files and nothing else goes with them, unless each file leaves its name.
    left=without.replace(bareMarks,'')||name(found[0])?each('name'):'';
   }
  }
  // The nearest path of a line that ends with a relative one is that one, whichever was read last.
  if(last) folder=last;
  if(!tagged&&!files.length) {
   // One in backticks was looked for above.
   if(near) {
    const words=code?'':unwrapped(line.replace(sentenceEnd,'')); const file=words&&!line.includes('`')?plainFile(words):null; const path=file&&lookNear(file);
    return !path?[line]:name(path)?[fileTagName(path)]:[];
   }
   const file=folder.all.length&&!code?nameAlone(line):null;
   if(!file) return [line];
   const path=`${folder.all[0]}/${file}`; alone.push(path);
   return held?.has(path)?[]:[line];
  }
  // Marks a file leaves round itself (a list's dash, bold, a bracket) are no words of their own, unless each file leaves its name.
  const words=files.length&&name(files[0])?filled(left):left;
  return words.replace(bareMarks,'')?[tagged?filled(words).trim():filled(words).trimEnd()]:[];
 });
 const found=[...nearFiles.values()];
 return {body:paths.length||found.some(file=>file.at)?lines.join('\n').trim():text,paths,beside:[...new Set(alone)].slice(0,Math.max(0,numbered-paths.length)),near:found};
}
// The name a tag's file is told by: its last part, never the rest of its path, whichever separator it uses.
/** @param {string} path */
export const fileTagName=path=>(path.split(/[\\/]/).filter(Boolean).at(-1)||'file').slice(0,255);
// A reply's text as a person reads it: a tag still in it (a reply kept before #708, or by a path that hands no file on),
// or a bare path in a given Agent's own work folder (#1319), is taken out and named as a file that could not be attached.
/** @param {string} text @param {readonly string[]} [profiles] @returns {{body:string,missed:string[]}} */
export function shownReply(text,profiles=[]) {
 const {body,paths}=takeFileTags(text,profiles);
 return {body,missed:paths.map(fileTagName)};
}
