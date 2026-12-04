// The `MEDIA:` tags an Agent's reply names its files by (#708, ADR 0028), read without anything else: lib/reply-files.mjs
// keeps the files a finished Run hands over, and every screen that shows a reply takes a tag still in it out.
// `MEDIA:` then the path: in backticks or quotes, or a run with no space. The tag itself may be in backticks or quotes,
// as a model writes code. A path that starts at a folder (`/`, `~/`, `./`) may hold spaces up to the first file extension
// it reaches (`/work/…/my report.pdf`). A bare path's closing punctuation is the sentence's, not the path's. A tag names a
// file: a path from a folder, or a name with an extension, so words after "MEDIA:" in a sentence ("Social MEDIA: tips")
// are no tag.
const tagPattern=/[ \t]*([`"']?)MEDIA:[ \t]*(`[^`\n]+`|"[^"\n]+"|'[^'\n]+'|(?:\/|~\/|\.\/)[^\n`"']*?\.[A-Za-z0-9]{1,10}(?=[.,;:!?)\]}`"']*(?:\s|$))|[^\s`"']+)\1/g;
const trailing=/[.,;:!?)\]}]+$/;
const fileLike=/\.[A-Za-z0-9]{1,10}$|^(?:\/|~\/|\.\/)./;

// A file an Agent names by its full path in its own work folder with no tag (#1319, ADR 0028) is handed as a tagged one
// is: a model may write the path alone, or inside a sentence ("المسار: /work/<profile>/…"), and the person can open
// neither. Only the work folder of a profile given is read so: a path anywhere else is not gtmworks's to rewrite. The path
// may be in backticks; it runs, spaces and Arabic letters too, up to the first file extension followed by the sentence's
// own punctuation, a space or the line's end, and must start the word it is in. A path inside a fenced code block is
// left as written: the block is code the Agent shows as it is, and rewriting it would change that code.
const workFolder='/work';
const closing='.,;:!?)\\]}»”’،؛؟*_';
/** @param {readonly string[]} profiles */
function barePattern(profiles) {
 const own=profiles.filter(profile=>/^[A-Za-z0-9_-]{1,64}$/.test(profile)).map(profile=>`${workFolder}/${profile}/`);
 return own.length?new RegExp(`(?<![\\w/~.\\\\-])(\`?)((?:${own.join('|')})[^\\n\`"'«»“”]*?\\.[A-Za-z0-9]{1,10})\\1(?=[${closing}\`"'“”]*(?:\\s|$))`,'gu'):null;
}
const fence=/^[ \t]*(?:```|~~~)/;
// What is left of a line once its files are taken out, when it held nothing else: marks a list, a bold or a quote
// leaves round a path are not words.
const bareMarks=/[\s`"'«»“”‘’()[\]{}.,;:!?،؛؟*_>#-]/gu;

// The reply's text without its tags, and each file's path in order, each once. A line that held only tags or bare paths
// goes with them; a bare path inside a sentence leaves the file's name in its place. A text with no file is handed back
// exactly as it was. `profiles`: the Agents whose own work folders a bare path is read in; none reads tags alone.
/** @param {string} text @param {readonly string[]} [profiles] @returns {{body:string,paths:string[]}} */
export function takeFileTags(text,profiles=[]) {
 const paths=/** @type {string[]} */([]);
 const named=(/** @type {string} */path)=>{ if(!paths.includes(path)) paths.push(path); };
 const bare=barePattern(profiles);
 let inFence=false;
 const lines=text.split('\n').flatMap(line=>{
  const fenced=fence.test(line); const code=inFence||fenced;
  if(fenced) inFence=!inFence;
  let tagged=false;
  let left=line.replace(tagPattern,(whole,_quote,raw)=>{
   const unquoted=/^[`"']/.test(raw)?raw.slice(1,-1).trim():raw;
   const end=/^[`"']/.test(raw)?'':trailing.exec(unquoted)?.[0]??'';
   const path=end?unquoted.slice(0,-end.length):unquoted;
   if(!fileLike.test(path)) return whole;
   tagged=true; named(path);
   return end;
  });
  if(bare&&!code&&bare.test(left)) {
   bare.lastIndex=0;
   const found=/** @type {string[]} */([]);
   left=left.replace(bare,(_whole,_tick,path)=>{ found.push(path); return fileTagName(path); });
   found.forEach(named); tagged=true;
   // A line that named its files and nothing else goes with them.
   if(!found.reduce((rest,path)=>rest.replace(fileTagName(path),''),left).replace(bareMarks,'')) left='';
  }
  if(!tagged) return [line];
  const kept=left.trim();
  return kept?[kept]:[];
 });
 return {body:paths.length?lines.join('\n').trim():text,paths};
}
// The name a tag's file is told by: its last part, never the rest of its path, whichever separator it uses.
/** @param {string} path */
export const fileTagName=path=>(path.split(/[\\/]/).filter(Boolean).at(-1)||'file').slice(0,255);
// A reply's text as a person reads it: a tag still in it (a reply kept before #708, or by a path that hands no file on),
// or a bare path in a given Agent's own work folder (#1319), is taken out and named as a file that could not be attached.
/** @param {string} text @param {readonly string[]} [profiles] @returns {{body:string,missed:string[]}} */
export function shownReply(text,profiles=[]) {
 const {body,paths}=takeFileTags(text,profiles);
 return {body,missed:[...new Set(paths)].map(fileTagName)};
}
