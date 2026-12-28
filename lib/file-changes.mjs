import { linesLeftOut, noControls, partSize } from './step-detail.mjs';

// What one of the Agent's file tools changed, line by line (#5485), read from what the Engine kept of the call and kept
// nowhere by gtmworks (ADR 0033). The diff is `patch`'s own answer (its `diff`, whole), else the `inline_diff` drawn for a
// terminal, which the Engine cuts at 80 lines and 6 files and ends with a line of its own saying so (agent/display.py
// _summarize_rendered_diff_sections). lib/turn-cards.mjs counts from the same lines a person opens.

/** @typedef {{sign:'+'|'-'|' ',text:string|null}} ChangeLine a line of the file, `text` null where it is left out */
/** `diff`: the lines around each change, a part for each place in the file. `written`: the words a file was written whole
 * with, its earlier version not kept. `gone`: the Engine no longer holds them. `cut`: the rest is not shown.
 * @typedef {{kind:'diff'|'written'|'gone',parts:ChangeLine[][],cut?:true}} FileChange */
/** @typedef {{path:string,kind:'new'|'edited'|'deleted'|'written',added?:number,removed?:number,change:FileChange}} ToolChange */

const colours=/\u001b\[[0-9;]*m/g;
// Where Python's str.splitlines ends a line: the Engine compares lines cut there, and writes each with the end it had.
const lineEnds=/\r\n|[\n\r\v\f\u001c-\u001e\u0085\u2028\u2029]/;
/** @param {string} text */
const linesOf=text=>{ const lines=text.split(lineEnds); if(lines.at(-1)==='') lines.pop(); return lines; };
const hunkHead=/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;
const nothing='/dev/null';
// The two sides a file's part is named by: `--- a/<path>` over `+++ b/<path>`, one line `a/<path> → b/<path>` in the inline
// one. A side that is /dev/null is a file made or deleted.
/** @param {string[]} lines @param {number} at @returns {{from:string,to:string,next:number}|null} */
function headAt(lines,at) {
 const named=lines[at].startsWith('--- ')&&lines[at+1]?.startsWith('+++ ')?[lines[at].slice(4),lines[at+1].slice(4)]:/^(a\/.+|\/dev\/null) → (b\/.+|\/dev\/null)$/.exec(lines[at])?.slice(1);
 return named?{from:named[0],to:named[1],next:at+(lines[at].startsWith('--- ')?2:1)}:null;
}
// A file's last line with no newline runs into the line that takes its place (`-old+new`), as the Engine joins its lines with
// no mark between them. Of the places it may be parted, the one that leaves the two most alike.
// shortcut: read by likeness, at most 1,000 places and letters, as the Engine keeps nothing that tells; upgrade if it ever
// writes "\ No newline at end of file".
/** @param {string} line @returns {[string,string]|null} */
function parted(line) {
 /** @type {[string,string]|null} */ let best=null; let most=-1;
 for(let at=line.indexOf('+',1),tried=0;at>0&&tried<1000;at=line.indexOf('+',at+1),tried++) {
  const old=line.slice(1,at); const now=line.slice(at+1); const least=Math.min(old.length,now.length,1000);
  let head=0; while(head<least&&old[head]===now[head]) head++;
  let tail=0; while(tail<least-head&&old[old.length-1-tail]===now[now.length-1-tail]) tail++;
  if(head+tail>most) { most=head+tail; best=[old,now]; }
 }
 return best;
}

/** The files a diff names, each with its lines. Inside a hunk every line is the file's own, however it starts, until the
 * numbers in its `@@` head are met; a hunk that ends before them, or a line of the Engine's after it, is a diff cut short.
 * @param {string} text @param {boolean} inline @returns {ToolChange[]} */
export function readDiff(text,inline) {
 const lines=linesOf(inline?text.replace(colours,''):text);
 /** @type {(ToolChange&{added:number,removed:number})[]} */ const files=[];
 for(let at=0;at<lines.length;) {
  const head=headAt(lines,at); const file=files.at(-1);
  if(head) {
   const made=head.from===nothing; const deleted=head.to===nothing; at=head.next;
   /** @type {ChangeLine[]} */ const added=[];
   // A file `patch` adds has no hunk: each of its lines, and nothing else.
   if(made) for(;lines[at]?.startsWith('+');at++) added.push({sign:'+',text:lines[at].slice(1)});
   files.push({path:(deleted?head.from:head.to).slice(2),kind:made?'new':deleted?'deleted':'edited',added:added.length,removed:0,change:{kind:'diff',parts:added.length?[added]:[]}});
   continue;
  }
  const hunk=hunkHead.exec(lines[at]);
  if(!hunk||!file) {
   if(inline&&file&&lines[at].startsWith('…')) file.change.cut=true;
   at++; continue;
  }
  if(!file.change.parts.length&&lines[at].startsWith('@@ -0,0 ')) file.kind='new';
  let old=Number(hunk[1]??1); let now=Number(hunk[2]??1); at++;
  /** @type {ChangeLine[]} */ const part=[];
  for(;(old||now)&&at<lines.length;at++) {
   const line=lines[at]; const sign=line[0];
   if(sign===' '&&old&&now) { old--; now--; part.push({sign,text:line.slice(1)}); }
   else if(sign==='+'&&now) { now--; file.added++; part.push({sign,text:line.slice(1)}); }
   else if(sign==='-'&&old) {
    old--; file.removed++;
    let after=0; while(!old&&after<now&&lines[at+1+after]?.startsWith('+')) after++;
    const two=!old&&after===now-1&&!lines[at+1+after]?.startsWith('…')?parted(line):null;
    part.push({sign,text:two?two[0]:line.slice(1)});
    if(two) { now--; file.added++; part.push({sign:'+',text:two[1]}); }
   } else break;
  }
  if(old||now) file.change.cut=true;
  if(part.length) file.change.parts.push(part);
 }
 return files;
}

/** The words a file was written whole with. @param {unknown} content @returns {FileChange} */
export const writtenWhole=content=>typeof content!=='string'?{kind:'gone',parts:[]}
 :{kind:'written',parts:[linesOf(content).map(text=>({sign:/** @type {const} */(' '),text}))]};

/** Changes as a person opens them: less what a Step leaves out (lib/step-detail.mjs), each such line kept in its place with
 * no words, and cut at the size a Step's part is. The old side and the new are each read as the text they were, so a secret
 * whose value is on the line after its name is found on both.
 * @param {FileChange[]} changes @returns {FileChange[]} */
export function openedChanges(changes) {
 return changes.map(change=>{
  let left=partSize; let cut=change.cut;
  const parts=change.parts.flatMap(part=>{
   /** @type {{sign:ChangeLine['sign'],text:string}[]} */ const lines=[];
   for(const {sign,text} of part) {
    const clean=noControls(text??''); left-=clean.length+1;
    if(left<0) { cut=true; break; }
    lines.push({sign,text:clean});
   }
   /** @type {Set<unknown>} */ const out=new Set();
   for(const other of ['+','-']) { const side=lines.filter(line=>line.sign!==other); linesLeftOut(side.map(line=>line.text)).forEach((gone,at)=>{ if(gone) out.add(side[at]); }); }
   return lines.length?[lines.map(line=>out.has(line)?{sign:line.sign,text:null}:line)]:[];
  });
  return {kind:change.kind,parts,...(cut?{cut:true}:{})};
 });
}
