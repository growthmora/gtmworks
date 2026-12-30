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
// (`held`, from the folder's own listing: lib/reply-message-files.ts); otherwise the line stays as it was written, since the
// Agent may only be talking about a file.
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
/** @param {string} line */
function nameAlone(line) {
 let name=line.replace(listMark,'').trim();
 for(let mark;(mark=wraps.find(each=>name.length>2*each.length&&name.startsWith(each)&&name.endsWith(each)));) name=name.slice(mark.length,-mark.length).trim();
 const extension=/\.([0-9]*[A-Za-z][A-Za-z0-9]*)$/.exec(name)?.[1]??'';
 return extension&&extension.length<=10&&libraryName(name)&&plainExtension(name,extension)?name:null;
}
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
const bareMarks=/[\s\p{N}`"'«»“”‘’()[\]{}.,;:!?،؛؟*_>#-]/gu;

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
/** @param {string} text @param {(path:string)=>string} name what a file leaves in the text @param {readonly string[]|typeof anyAgent} profiles
 * @param {ReadonlySet<string>} [held] the full paths of the files named alone that their folder holds
 * @returns {{body:string,paths:string[],beside:string[]}} */
function replaceFileTags(text,name,profiles,held) {
 const paths=/** @type {string[]} */([]); const alone=/** @type {string[]} */([]);
 const own=ownFolders(profiles); const bare=barePattern(own);
 const full=own.length?new RegExp(`^${workFolder}/(?:${own.join('|')})/`):null;
 // The folder of the nearest full path above the line being read.
 let folder='';
 const named=(/** @type {string} */path)=>{ if(!paths.includes(path)) paths.push(path); if(full?.test(path)) folder=path.slice(0,path.lastIndexOf('/')); };
 /** A line as the readers below take it: the other ways of writing a path turned into the one they read. @param {string} line */
 const plain=line=>line.replace(scheme,'').replace(engineWork,workFolder).replace(looseTag,(_whole,_open,path)=>`MEDIA:\`${path.replace(/^["'`]+/,'')}\``).replace(smallTag,'MEDIA:');
 /** A line that is one full path and nothing else, a comma or a dash in its name included. @param {string} line */
 const wholePath=line=>{
  let path=line.replace(listMark,'').trim();
  for(let mark;(mark=wraps.find(each=>path.length>2*each.length&&path.startsWith(each)&&path.endsWith(each)));) path=path.slice(mark.length,-mark.length).trim();
  const extension=/\.([A-Za-z0-9]{1,10})$/.exec(path)?.[1]??'';
  return full?.test(path)&&!path.slice(1).includes(`${workFolder}/`)&&extension&&plainExtension(path,extension)&&!/[`"«»“”]/.test(path)?path:null;
 };
 let open=/** @type {string|null} */(null);
 const lines=withoutFileFences(text.split('\n'),line=>{ const said=plain(line).trim(); return !!wholePath(said)||/^MEDIA:[ \t]*\S/.test(said)&&!said.replace(tagPattern,'').trim(); }).flatMap(line=>{
  const found=fence.exec(line); const code=open!==null||!!found;
  if(open===null) open=found?found[1]:null;
  else if(closes(open,found)) open=null;
  let tagged=false;
  const said=code?line:plain(line);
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
  if(!tagged) {
   const file=folder&&!code?nameAlone(line):null;
   if(!file) return [line];
   const path=`${folder}/${file}`; alone.push(path);
   return held?.has(path)?[]:[line];
  }
  // Marks a file leaves round itself (a list's dash, bold, a bracket) are no words of their own.
  const kept=left.trim();
  return kept&&kept.replace(bareMarks,'')?[kept]:[];
 });
 return {body:paths.length?lines.join('\n').trim():text,paths,beside:[...new Set(alone)].slice(0,Math.max(0,numbered-paths.length))};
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
