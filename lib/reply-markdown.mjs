// A reply's words read as Markdown (#1474, spec #1460 B16; design-reference-conversation/5-reading-a-reply.html, Markdown).
// The parts are plain data the screen draws itself (app/reply-markdown.tsx), never HTML: nothing a reply holds can run as
// script or load from outside the install. HTML stays words, an image is its words alone, and a link opens only to the
// web or an address; any other target (a script's address, a path from the root into gtmworks's own routes) keeps its words
// and is no link. A path in a link is a file the reply may have handed over, which the screen opens only when it is one.
// It reads a reply still being written as well as a finished one: an open code block runs to the end, and a mark not
// closed yet is words.

/**
 * @typedef {{kind:'text',text:string}|{kind:'break'}|{kind:'code',text:string}|{kind:'strong'|'em'|'del',children:Inline[]}
 *  |{kind:'link',href:string,children:Inline[]}|{kind:'file',path:string,children:Inline[]}} Inline
 * @typedef {{text:string,tone?:'dim'|'b'|'ok'|'warn'|'err'}} TermRun
 * @typedef {{inline:Inline[],blocks:Block[],done?:boolean}} Item
 * @typedef {{kind:'heading',level:2|3,inline:Inline[]}|{kind:'paragraph',inline:Inline[]}
 *  |{kind:'list',ordered:boolean,start:number,items:Item[]}|{kind:'quote',blocks:Block[]}
 *  |{kind:'table',head:Inline[][],rows:Inline[][][],align:('start'|'end')[],copy:string}
 *  |{kind:'code',lang:string,info:string,copy:string,terminal:TermRun[]|null,open:boolean}} Block
 */

// Terminal escapes. A colour (SGR) is read; every other escape (cursor moves, a window's title) is taken out.
const sgr=/\u001b\[([0-9;]*)m/g;
const otherEscape=/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
const stripEscapes=(/** @type {string} */value)=>value.replace(sgr,'').replace(otherEscape,'');
// A block the Agent names as terminal output is drawn as one, with colour or without.
const terminalNames=new Set(['ansi','console','terminal','term','shell-session','sh-session','output']);

// The colours the Engine's terminal prints, mapped onto meanings the system already has (NOTES, Terminal colour): green
// is done, yellow a warning, red an error, grey and faint the prompt, bold the name. Blue, magenta and cyan have no home
// and stay the text's colour.
/** @param {string} value @returns {TermRun[]} */
function terminalRuns(value) {
 /** @type {TermRun[]} */ const runs=[];
 let bold=false, dim=false, /** @type {'ok'|'warn'|'err'|'dim'|null} */ colour=null;
 const push=(/** @type {string} */text)=>{
  if(!text) return;
  const tone=colour??(dim?'dim':bold?'b':undefined);
  const last=runs.at(-1);
  if(last&&last.tone===tone) { last.text+=text; return; }
  runs.push(tone?{text,tone}:{text});
 };
 let at=0;
 for(const found of value.matchAll(sgr)) {
  push(value.slice(at,found.index).replace(otherEscape,''));
  at=(found.index??0)+found[0].length;
  const codes=found[1]===''?[0]:found[1].split(';').map(Number);
  for(let index=0;index<codes.length;index++) {
   const code=codes[index];
   if(code===0) { bold=false; dim=false; colour=null; }
   else if(code===1) bold=true;
   else if(code===2) dim=true;
   else if(code===22) { bold=false; dim=false; }
   else if(code===31||code===91) colour='err';
   else if(code===32||code===92) colour='ok';
   else if(code===33||code===93) colour='warn';
   else if(code===90) colour='dim';
   else if(code===39||(code>=30&&code<=37)||(code>=94&&code<=97)) colour=null;
   // 256-colour and true-colour: their numbers are read past, the text keeps its colour.
   else if(code===38||code===48) index+=codes[index+1]===5?2:4;
  }
 }
 push(value.slice(at).replace(otherEscape,''));
 return runs;
}

// An address said in a sentence ends where the sentence does: its trailing punctuation, and a closing bracket it did not
// open, are the reply's (#1133).
/** @param {string} url */
function tidyAddress(url) {
 const sentence=/[.,;:!?'"]/;
 let end=url.length, open=0, close=0;
 for(const char of url) { if(char==='(') open++; else if(char===')') close++; }
 // One pass from the end: punctuation goes, and a closing bracket goes while more close than open.
 while(end>0) {
  const char=url[end-1];
  if(sentence.test(char)) end--;
  else if(char===')'&&close>open) { end--; close--; }
  else break;
 }
 return url.slice(0,end);
}

// Where a link, an image or a web address that starts at `at` ends, read as the inline reading reads it; -1 when none
// starts there. An image is read with links off too; the others only where links are read.
/** @param {string} text @param {number} at @param {boolean} links */
function passed(text,at,links) {
 const image=text[at]==='!';
 if(text[at+(image?1:0)]==='['&&(image||links)) {
  const end=closing(text,at+(image?1:0),'[',']');
  if(end>0&&text[end+1]==='(') { const shut=closing(text,end+1,'(',')'); if(shut>0) return shut+1; }
  return -1;
 }
 if(!links) return -1;
 const rest=text.slice(at);
 if(text[at]==='<') { const auto=/^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(rest); return auto?at+auto[0].length:-1; }
 if(/^https?:\/\//i.test(rest)&&!word.test(text[at-1]??'')) {
  const bare=/^https?:\/\/[^\s<>"'`]+/i.exec(rest);
  const href=bare?tidyAddress(bare[0]):'';
  if(/^https?:\/\/[^/]/i.test(href)) return at+href.length;
 }
 return -1;
}
const web=/^(?:https?:\/\/|mailto:)/i;
// A file's path: no scheme, not a route of gtmworks's own ("/…"), not a fragment or a query.
const filePath=/^(?!\/|#|\?|[a-z][a-z0-9+.-]*:)[^\s<>]+$/i;
const punctuation=/[!-/:-@[-`{-~]/;
const word=/[\p{L}\p{N}]/u;

/** @param {Inline[]} parts @returns {Inline[]} */
function joined(parts) {
 /** @type {Inline[]} */ const out=[];
 for(const part of parts) {
  const last=out.at(-1);
  if(part.kind==='text'&&last?.kind==='text') last.text+=part.text;
  else if(part.kind!=='text'||part.text) out.push(part);
 }
 return out;
}

// Where `[` at `from` closes, brackets inside counted; -1 when it does not.
/** @param {string} text @param {number} from @param {string} open @param {string} close */
function closing(text,from,open,close) {
 let depth=0;
 // A link's words and address are short: a bracket left open looks no further, so a reply of many is read in time.
 for(let index=from;index<Math.min(text.length,from+2000);index++) {
  const char=text[index];
  if(char==='\\') { index++; continue; }
  if(char===open) depth++;
  else if(char===close&&--depth===0) return index;
 }
 return -1;
}

/** @param {string} text @param {boolean} [links] @returns {Inline[]} */
function inline(text,links=true) {
 /** @type {Inline[]} */ const parts=[];
 let plain='';
 // A mark found with no close after it has none after any later one either: it is not looked for again, so a reply
 // full of open marks is read in time while it streams.
 const unclosed=new Set();
 const flush=()=>{ if(plain) parts.push({kind:'text',text:plain}); plain=''; };
 let index=0;
 while(index<text.length) {
  const char=text[index], rest=text.slice(index);
  if(char==='\\'&&index+1<text.length&&punctuation.test(text[index+1])) { plain+=text[index+1]; index+=2; continue; }
  if(char==='\n') { flush(); parts.push({kind:'break'}); index++; continue; }
  if(char==='`') {
   const run=/^`+/.exec(rest)?.[0]??'`';
   // It closes on the next run of exactly its own length; a longer or shorter run inside it is its code.
   let end=-1;
   if(!unclosed.has(run)) {
    const runs=/`+/g; runs.lastIndex=index+run.length;
    for(let found;(found=runs.exec(text));) if(found[0].length===run.length) { end=found.index; break; }
    if(end<0) unclosed.add(run);
   }
   if(end>=0) {
    flush();
    const code=text.slice(index+run.length,end).replace(/\n/g,' ');
    parts.push({kind:'code',text:/^ .* $/.test(code)&&code.trim()?code.slice(1,-1):code});
    index=end+run.length; continue;
   }
   plain+=run; index+=run.length; continue;
  }
  // An image is its words alone: nothing of it is fetched.
  if(char==='!'&&text[index+1]==='[') {
   const end=closing(text,index+1,'[',']');
   if(end>0&&text[end+1]==='(') {
    const shut=closing(text,end+1,'(',')');
    if(shut>0) { plain+=stripEscapes(text.slice(index+2,end)); index=shut+1; continue; }
   }
  }
  if(char==='['&&links) {
   const end=closing(text,index,'[',']');
   if(end>0&&text[end+1]==='(') {
    const shut=closing(text,end+1,'(',')');
    if(shut>0) {
     flush();
     const words=inline(text.slice(index+1,end),false);
     const target=text.slice(end+2,shut).trim().replace(/\s+["'(].*$/,'').replace(/^<(.*)>$/,'$1');
     if(web.test(target)) parts.push({kind:'link',href:target,children:words});
     else if(filePath.test(target)) parts.push({kind:'file',path:target,children:words});
     else parts.push(...words);
     index=shut+1; continue;
    }
   }
  }
  if(char==='<'&&links) {
   const auto=/^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i.exec(rest);
   if(auto) { flush(); parts.push({kind:'link',href:auto[1],children:[{kind:'text',text:auto[1]}]}); index+=auto[0].length; continue; }
  }
  if(links&&(char==='h'||char==='H')&&!word.test(text[index-1]??'')) {
   const bare=/^https?:\/\/[^\s<>"'`]+/i.exec(rest);
   if(bare) {
    const href=tidyAddress(bare[0]);
    if(/^https?:\/\/[^/]/i.test(href)) { flush(); parts.push({kind:'link',href,children:[{kind:'text',text:href}]}); index+=href.length; continue; }
   }
  }
  // Two tildes strike out; one alone (`~5`), or three or more, is words.
  const tildes=char==='~'?/^~+/.exec(rest)?.[0]??char:'';
  if(tildes&&tildes.length!==2) { plain+=tildes; index+=tildes.length; continue; }
  if(char==='*'||char==='_'||tildes) {
   const double=text[index+1]===char;
   const mark=double?char+char:char;
   const opens=!/\s/.test(text[index+mark.length]??' ')&&(char!=='_'||!word.test(text[index-1]??''));
   if(opens&&!unclosed.has(mark)) {
    // It closes on a whole run of its mark: one of its own length, or of three, which closes a mark inside it too (`*a
    // **b***`). Any other run is a mark inside it (`*a **b** c*`), never half of one.
    // An escaped mark, a code span, an image, and a link or web address are passed over whole, as the reading after it
    // will read them; a backtick run with no close is a backtick, and is not looked for again.
    let end=-1;
    const runs=char==='*'?/\\[\s\S]|`+|!?\[|<|https?:\/\/|\*+/gi:tildes?/\\[\s\S]|`+|!?\[|<|https?:\/\/|~+/gi:/\\[\s\S]|`+|!?\[|<|https?:\/\/|_+/gi; runs.lastIndex=index+mark.length;
    const open=new Set();
    for(let found;(found=runs.exec(text));) {
     if(found[0][0]==='\\') continue;
     const after=passed(text,found.index,links);
     if(after>=0) { runs.lastIndex=after; continue; }
     if(!/^[`*_~]/.test(found[0])) continue;
     if(found[0][0]==='`') {
      const ticks=found[0];
      if(open.has(ticks)) continue;
      const shut=/`+/g; shut.lastIndex=found.index+ticks.length;
      let close=null;
      for(let next;(next=shut.exec(text));) if(next[0].length===ticks.length) { close=next; break; }
      if(close) runs.lastIndex=close.index+ticks.length; else open.add(ticks);
      continue;
     }
     const run=found[0].length;
     if(run!==mark.length&&(run!==3||tildes)) continue;
     const at=found.index+run-mark.length;
     const closes=at>index+mark.length&&!/\s/.test(text[found.index-1])&&(char!=='_'||!word.test(text[found.index+run]??''));
     if(closes) { end=at; break; }
    }
    if(end<0) unclosed.add(mark);
    if(end>0) {
     flush();
     parts.push({kind:tildes?'del':double?'strong':'em',children:inline(text.slice(index+mark.length,end),links)});
     index=end+mark.length; continue;
    }
   }
   plain+=mark; index+=mark.length; continue;
  }
  plain+=char; index++;
 }
 flush();
 return joined(parts.map(part=>part.kind==='text'?{kind:'text',text:stripEscapes(part.text)}:part));
}

/** The words of inline parts, as a person would read them. @param {Inline[]} parts @returns {string} */
export function plainOf(parts) {
 return parts.map(part=>part.kind==='text'||part.kind==='code'?part.text:part.kind==='break'?'\n':plainOf(part.children)).join('');
}

// The words of a reply's parts, by which each is laid out in its main language (lineDirection): never a block's code.
export const inlineWords=(/** @type {Inline[]} */parts)=>/** @type {string} */(parts.map(part=>part.kind==='text'?part.text:part.kind==='code'?`\`${part.text}\``:part.kind==='break'?'\n':inlineWords(part.children)).join(''));
/** @param {Block} block @returns {string} */
export function blockWords(block) {
 switch(block.kind) {
  case 'heading': case 'paragraph': return inlineWords(block.inline);
  case 'list': return block.items.map(item=>[inlineWords(item.inline),...item.blocks.map(blockWords)].filter(Boolean).join('\n')).join('\n');
  case 'table': return [...block.head,...block.rows.flat()].map(inlineWords).join(' ');
  case 'quote': return block.blocks.map(blockWords).filter(Boolean).join('\n');
  case 'code': return '';
 }
}

const fenceOpen=/^( {0,3})(`{3,}|~{3,})[ \t]*([^\s`]*)([^`]*)$/;
// The line that closes a code block opened by `mark`: the same mark, at least as long.
const fenceClose=(/** @type {string} */mark)=>new RegExp(`^ {0,3}${mark[0]==='`'?'`':'~'}{${mark.length},}[ \\t]*$`);
const headingLine=/^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const ruleLine=/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const itemLine=/^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*))?$/;
const quoteLine=/^ {0,3}> ?/;
// A quote in a quote is read this deep; past it the marks are words, so a line of thousands of them is read too.
const quotesDeep=16;
const checkMark=/^\[([ xX])\](?:[ \t]+|$)/;
const delimiterRow=/^ *\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/;
const blank=(/** @type {string} */line)=>!line.trim();

/** @param {string} row */
function cells(row) {
 const inner=row.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'');
 return inner.split(/(?<!\\)\|/).map(cell=>cell.trim().replace(/\\\|/g,'|'));
}
const tableStart=(/** @type {string[]} */lines,/** @type {number} */index)=>lines[index].includes('|')&&index+1<lines.length&&delimiterRow.test(lines[index+1])&&lines[index+1].includes('-')&&cells(lines[index]).length===cells(lines[index+1]).length;
const startsBlock=(/** @type {string[]} */lines,/** @type {number} */index)=>{
 const line=lines[index];
 const item=itemLine.exec(line);
 return fenceOpen.test(line)||quoteLine.test(line)||headingLine.test(line)||ruleLine.test(line)||tableStart(lines,index)
  ||(!!item&&!!item[3]&&(/^[-*+]$/.test(item[2])||/^1[.)]$/.test(item[2])));
};
// A cell a spreadsheet would read as a formula when the copied table is pasted (`=`, `+`, `-` or `@` first) is copied
// with an apostrophe before it, so it is pasted as the words it shows; a whole number such as `-14%` or `+3.5`, and a
// dash alone, is copied as it is. Only the copy is changed: the table drawn keeps its words. Its own test of a number, not `numeric` (which
// lines a column's figures up and lets more through).
const wholeNumber=/^[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/;
export const pasteSafe=(/** @type {string} */cell)=>/^\s*[=+\-@]\s*\S/.test(cell)&&!wholeNumber.test(cell.trim())?`'${cell}`:cell;
const numeric=/^[-+−]?[$€£]?\d[\d.,]*\s?(?:%|[kKmMbB])?$/;

/** @param {string[]} lines @param {{level:number,quotes:number,ended?:boolean}} top `ended`: more of the reply follows these lines @returns {Block[]} */
function blocks(lines,top) {
 /** @type {Block[]} */ const out=[];
 let index=0;
 while(index<lines.length) {
  const line=lines[index];
  if(blank(line)) { index++; continue; }
  const fence=fenceOpen.exec(line);
  if(fence) {
   const [,indent,mark,lang,info]=fence;
   const shut=fenceClose(mark);
   const body=[];
   index++;
   while(index<lines.length&&!shut.test(lines[index])) { body.push(lines[index].replace(new RegExp(`^ {0,${indent.length}}`),'')); index++; }
   // A block whose closing mark has not come yet is still being written (`open`): the reply ends inside it.
   const open=!top.ended&&index>=lines.length;
   index++;
   const raw=body.join('\n'), name=lang.toLowerCase();
   const terminal=terminalNames.has(name)||raw.includes('\u001b');
   out.push({kind:'code',lang:name,info:info.trim(),copy:stripEscapes(raw),terminal:terminal?terminalRuns(raw):null,open});
   continue;
  }
  // The lines that start with `>`, read without it as blocks of their own.
  if(quoteLine.test(line)&&top.quotes<quotesDeep) {
   const body=[];
   while(index<lines.length&&quoteLine.test(lines[index])) { body.push(lines[index].replace(quoteLine,'')); index++; }
   const quoted=blocks(body,{level:Math.min(top.level,largestHeading(body)),quotes:top.quotes+1,ended:top.ended||index<lines.length});
   if(quoted.length) out.push({kind:'quote',blocks:quoted});
   continue;
  }
  const heading=headingLine.exec(line);
  if(heading) {
   out.push({kind:'heading',level:heading[1].length<=top.level?2:3,inline:inline((heading[2]??'').trim())});
   index++; continue;
  }
  // A rule between parts is drawn as the space between them.
  if(ruleLine.test(line)) { index++; continue; }
  if(tableStart(lines,index)) {
   const head=cells(lines[index]);
   const rightOf=cells(lines[index+1]).map(cell=>/-:$/.test(cell));
   index+=2;
   const rows=[];
   while(index<lines.length&&!blank(lines[index])&&lines[index].includes('|')) {
    const row=cells(lines[index]);
    rows.push(head.map((_,at)=>row[at]??''));
    index++;
   }
   const align=head.map((_,at)=>rightOf[at]||(rows.length>0&&rows.every(row=>!row[at]||numeric.test(row[at])))?'end':'start');
   const headParts=head.map(cell=>inline(cell)), rowParts=rows.map(row=>row.map(cell=>inline(cell)));
   const copy=[headParts,...rowParts].map(row=>row.map(cell=>pasteSafe(plainOf(cell))).join('\t')).join('\n');
   out.push({kind:'table',head:headParts,rows:rowParts,align:/** @type {('start'|'end')[]} */(align),copy});
   continue;
  }
  const item=itemLine.exec(line);
  if(item) {
   const indent=item[1].length, ordered=/\d/.test(item[2]);
   /** @type {Item[]} */ const items=[];
   while(index<lines.length) {
    const marker=itemLine.exec(lines[index]);
    if(!marker||marker[1].length!==indent||/\d/.test(marker[2])!==ordered) break;
    const inner=indent+marker[2].length+1;
    const said=marker[3]??'', check=checkMark.exec(said);
    const body=[check?said.slice(check[0].length):said];
    index++;
    while(index<lines.length) {
     const next=lines[index];
     if(blank(next)) {
      let ahead=index+1;
      while(ahead<lines.length&&blank(lines[ahead])) ahead++;
      const after=lines[ahead]??'';
      const own=itemLine.exec(after);
      if(ahead<lines.length&&(after.match(/^ */)?.[0].length??0)>indent&&!(own&&own[1].length===indent)) { body.push(''); index++; continue; }
      break;
     }
     const lead=next.match(/^ */)?.[0].length??0;
     if(lead>indent) { body.push(next.slice(Math.min(lead,inner))); index++; continue; }
     if(itemLine.test(next)||startsBlock(lines,index)||blank(lines[index-1])) break;
     body.push(next); index++;
    }
    const parts=blocks(body,top);
    const first=parts[0]?.kind==='paragraph'?parts.shift():null;
    items.push({inline:first&&first.kind==='paragraph'?first.inline:[],blocks:parts,...(check?{done:check[1]!==' '}:{})});
    while(index<lines.length&&blank(lines[index])&&itemLine.exec(lines[index+1]??'')?.[1].length===indent) index++;
   }
   out.push({kind:'list',ordered,start:ordered?Number(/\d+/.exec(item[2])?.[0]):1,items});
   continue;
  }
  const said=[line.replace(/^ {0,3}/,'')];
  index++;
  while(index<lines.length&&!blank(lines[index])&&!startsBlock(lines,index)) { said.push(lines[index].trim()); index++; }
  out.push({kind:'paragraph',inline:inline(said.join('\n').trimEnd())});
 }
 return out;
}

// The level of the largest heading of some lines; 6 when they have none. It is the screen's larger heading, every smaller
// one its smaller. Fences as blocks reads them: a block closes on its own mark, at least as long, so a shorter one inside
// is its code.
/** @param {string[]} lines */
function largestHeading(lines) {
 let level=6, /** @type {string|null} */ fence=null;
 for(const line of lines) {
  const mark=fenceOpen.exec(line)?.[2];
  if(fence===null&&mark) { fence=mark; continue; }
  if(fence!==null) { if(fenceClose(fence).test(line)) fence=null; continue; }
  const heading=headingLine.exec(line);
  if(heading) level=Math.min(level,heading[1].length);
 }
 return level;
}

/** A reply's words as the parts the screen draws. @param {string} text @returns {Block[]} */
export function parseReply(text) {
 const lines=text.replace(/\r\n?/g,'\n').split('\n');
 return blocks(lines,{level:largestHeading(lines),quotes:0});
}

/** Whether a reply is more than words: its bubble is then the wider Markdown one. @param {Block[]} parts */
export const isRich=parts=>parts.some(part=>part.kind!=='paragraph');
