import { Fragment, type ReactNode } from 'react';
import { lineDirection } from '@/lib/card-description.mjs';

// A line keeps the interface's direction and isolates the runs of the other script it quotes (design-reference: bx,
// bxLtr): the Arabic example in English, an Agent's Latin name, an email, a link or a file path in Arabic. The two rules
// mirror each other (#1042). A Latin run starts at a Latin letter, with the digits an id starts with (123abc), and ends
// on a Latin letter, a digit, a mark or `/`; inside, it crosses anything but an Arabic letter, a line break and «», so a
// path, a link, an apostrophe (O'Reilly) and any hyphen (Jean‑Luc) stay inside it. An Arabic run keeps its vowel
// marks, which Unicode counts as Inherited, not Arabic, and crosses anything but a Latin letter, a line break and "“”.
// A number written against a Latin word is that word's (3.2x, 1,200kg, 10-15GB), with its separators, and so are the marks
// written against either end of it (#Ramadan, .NET, C++, SAVE20%): cut off, they are drawn on its far side and the number
// reads as another. Some runs are left to right with no Latin word to say so: a web address, whatever letters its path has,
// and a number written in groups (a phone number, 2026-12-24, 10 000 000), which an Arabic line would draw last group first.
const address=String.raw`https?:\/\/[^\s«»"“”<>]*[^\s«»"“”<>.,;:!?()[\]{}،؛؟]`;
const groups=String.raw`(?<![\p{L}\p{N}+])(?:\+[0-9]+|0[0-9]+)(?:[ -]\(?[0-9]{2,}\)?)+(?![\p{L}\p{N}])|(?<![\p{L}\p{N}-])[0-9]+(?:-[0-9]+){2,}(?![\p{L}\p{N}-])|(?<![\p{L}\p{N}.,-])[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+(?![\p{L}\p{N}])`;
const word=String.raw`(?:(?<![\p{L}\p{N}\p{P}\p{S}])[#@.])?(?:[0-9]+(?:[.,:–-][0-9]+)*(?:% ?)?)?\p{Script=Latin}(?:[^\p{Script_Extensions=Arabic}\n«»]*[\p{Script=Latin}0-9\p{M}/])?(?:[+#%]+(?![\p{L}\p{N}]))?`;
const latinRun=new RegExp(`(${address}|${groups}|${word})`,'u');
const arabicRun=/(\p{Script_Extensions=Arabic}(?:[^\p{Script=Latin}“”"\n]*[\p{Script_Extensions=Arabic}\p{M}])?)/u;
// A run that opened a bracket inside itself keeps the closing one that follows it (#4758), with the marks before it: «Acme
// (Inc.)» is one name, and the bracket left to the line would be drawn on its far side, turned round. One opened before
// the run is the line's own, and so is all that follows the line's own words. Says how many of `next`'s first characters
// are the run's.
const opener:Record<string,string>={')':'(',']':'[','}':'{'};
function closersTaken(run:string,next:string,rtl:boolean) {
 const open:string[]=[];
 const read=(char:string)=>{ if('([{'.includes(char)) open.push(char); else if(opener[char]) { const at=open.lastIndexOf(opener[char]); if(at>=0) open.length=at; } };
 for(const char of run) read(char);
 let taken=0, left=open.length;
 for(let at=0;left&&at<next.length&&joinsRuns(next[at],rtl);at++) { read(next[at]); if(open.length<left) { left=open.length; taken=at+1; } }
 return taken;
}
/** The text cut into what keeps the line's direction (even places) and the other script's runs (odd places). */
function otherRuns(text:string,rtl:boolean) {
 const parts=text.split(rtl?latinRun:arabicRun);
 for(let at=1;at<parts.length;at+=2) {
  const taken=closersTaken(parts[at],parts[at+1],rtl);
  parts[at]+=parts[at+1].slice(0,taken); parts[at+1]=parts[at+1].slice(taken);
 }
 return parts;
}
/** Whether `text` may sit inside one run of the other script, so the runs on either side of it read as one. */
const joinsRuns=(text:string,rtl:boolean)=>rtl?/^[^\p{Script_Extensions=Arabic}\n«»]+$/u.test(text):/^[^\p{Script=Latin}“”"\n]+$/u.test(text);
/** Whether `text` holds a letter of the line's own script, only the other script's, or no letter of either. */
const scriptIn=(text:string,rtl:boolean):'own'|'other'|'none'=>{
 const arabic=/\p{Script_Extensions=Arabic}/u.test(text), latin=/\p{Script=Latin}/u.test(text);
 return (rtl?arabic:latin)?'own':(rtl?latin:arabic)?'other':'none';
};
export const isolate=(text:string,rtl:boolean)=>otherRuns(text,rtl).map((part,index)=>index%2?<bdi key={index} dir={rtl?'ltr':'rtl'}>{part}</bdi>:part);
// A line of drawn parts (an Agent's reply, a Card's description), cut into pieces: a run of the other script, a piece that
// may join two runs, or one that keeps the line's own direction. A run is found across bold, struck, italic and links, so
// an Arabic "review" before "**Google** Ads" isolates "Google Ads" as one run and never reads it reversed. A piece with no `node` is its text.
export type Piece={kind:'run'|'join'|'own',text:string,node?:ReactNode};
export const textPieces=(text:string,rtl:boolean):Piece[]=>otherRuns(text,rtl).flatMap((bit,at)=>bit?[{kind:at%2?'run':joinsRuns(bit,rtl)?'join':'own',text:bit}]:[]);
/** A part that holds words of its own (bold, a link): `draw` is given the line's direction when its runs are its own to isolate. */
export function partPiece(text:string,rtl:boolean,draw:(rtl?:boolean)=>ReactNode):Piece {
 const script=scriptIn(text,rtl);
 const kind=script==='other'?'run':script==='none'&&joinsRuns(text,rtl)&&otherRuns(text,rtl).length<2?'join':'own';
 return {kind,text,node:draw(kind==='own'?rtl:undefined)};
}
export function isolatedRuns(pieces:Piece[],rtl:boolean):ReactNode[] {
 const node=(piece:Piece,key:number)=><Fragment key={key}>{piece.node??piece.text}</Fragment>;
 const out:ReactNode[]=[];
 for(let at=0;at<pieces.length;at+=1) {
  if(pieces[at].kind!=='run') { out.push(node(pieces[at],at)); continue; }
  let last=at;
  for(let next=at+1;next<pieces.length&&pieces[next].kind!=='own';next+=1) if(pieces[next].kind==='run') last=next;
  const run=pieces.slice(at,last+1), after=pieces[last+1];
  const taken=after&&after.node===undefined?closersTaken(run.map(piece=>piece.text).join(''),after.text,rtl):0;
  out.push(<bdi key={`run${at}`} dir={rtl?'ltr':'rtl'}>{run.map(node)}{taken>0&&after.text.slice(0,taken)}</bdi>);
  if(taken) out.push(after.text.slice(taken));
  at=taken?last+1:last;
 }
 return out;
}
// An Agent's or a person's own words on a Card and on its question card (#1042): each line laid out in its main
// language by word count (lineDirection), never by its first letter, so one English word at the start of an Arabic line
// does not turn it round, and the other script's runs inside it are isolated so each reads in place. The whole text
// takes the direction of all its words; a line with no word to count (a number, an emoji) takes the whole text's. Each
// line keeps its line break, so the text reads as written and a blank line keeps its height.
export function OwnWords({text,as:Tag='span',className}:{text:string,as?:'span'|'p',className?:string}) {
 const dir=ownDirection(text);
 const line=(words:string,whole:'rtl'|'ltr'|'auto')=>{ const own=lineDirection(words)||whole; return own==='auto'?words:isolate(words,own==='rtl'); };
 const lines=text.split('\n');
 if(lines.length<2) return <Tag className={className} dir={dir}>{line(text,dir)}</Tag>;
 return <Tag className={className} dir={dir}>{lines.map((words,index)=><span key={index} className="own-line" dir={lineDirection(words)||dir}>{line(words,dir)}{index<lines.length-1&&'\n'}</span>)}</Tag>;
}
// The direction of an Agent's own words, and of the frame that holds them, by the same rule.
export const ownDirection=(text:string):'rtl'|'ltr'|'auto'=>lineDirection(text)||'auto';
// A sentence with names in it, each name isolated (and bold where the row's style says so, design-reference:
// .handoff__t bdi). `say` fills a catalogue key's {0}, {1}… with the names in order.
export const named=(say:(key:string,...values:unknown[])=>string,key:string,...names:string[])=>
 <>{say(key,...names.map((_,index)=>`\u0000${index}\u0000`)).split(/\u0000(\d+)\u0000/).map((part,index)=>index%2?<bdi key={index}>{names[Number(part)]}</bdi>:part)}</>;

// A quoted title, its marks outside the isolate: inside it they take the title's direction, and an Arabic title turns them
// the wrong way round in an English line (“ and ” are not mirrored).
export const quoted=(text:string)=><>“<bdi>{text}</bdi>”</>;

// A page's title that is a sentence with a name in it, as its heads draw it. A head takes its direction from its own words and
// isolates no name of its own (app/shell/widths.css), so here the sentence reads left to right and the name by its own words;
// on a head held to one line the words after the name give way first, then the name, each at its own end (#4098).
export const namedTitle=(say:(key:string,...values:unknown[])=>string,key:string,name:string)=>{
 const [before,after]=say(key,'\u0000').split('\u0000');
 return <span className="named-title">{before&&<span className="named-title__before">{before}</span>}<bdi>{name}</bdi><span className="named-title__after">{after}</span></span>;
};

// The right-to-left scripts this helper names; every other letter (`\p{L}`) is strong left to right.
const rtlScript=/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}]/u;
// The direction of a text's first strong letter, so a reply card sets `dir` once from its title (design-reference:
// cardHTML) and every text on it follows the card. Every letter counts, in whatever script, so Latin Extended Additional
// ("Ẁ"), Armenian, CJK and a script the helper has not seen before read left to right; a text with no strong letter
// ("2026", an emoji) keeps the interface's own direction.
export const directionOf=(text:string,fallback:'ltr'|'rtl'):'ltr'|'rtl'=>
 { const strong=/\p{L}/u.exec(text)?.[0]; return strong?(rtlScript.test(strong)?'rtl':'ltr'):fallback; };
