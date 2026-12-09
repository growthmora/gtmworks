// The Company knowledge (#27): what every Agent of a Company must know, in five parts, kept once per Company as the
// shared Skill company-knowledge (#344, lib/company-knowledge-skill.mjs). An Owner or a Manager edits a part and every
// Member reads it. The database checks the same parts in the same order (public.company_knowledge_parts);
// tests/company-knowledge.test.mjs keeps the two equal.

// The longest a page may be, trimmed, as public.check_company_knowledge refuses it
// (supabase/migrations/20270209000000_company_knowledge_skill.sql); tests/company-knowledge.test.mjs holds the two equal.
export const knowledgeLimit=20000;

// What that check counts: btrim's four blank characters off each end, then length() in characters (code points, so an
// emoji is one). Both ends are scanned once: the editor counts on every draft render (#1927 review).
/** @param {string} body */
export const knowledgeCharacters=body=>{
 const text=String(body??'');
 let start=0, end=text.length;
 while(start<end&&' \t\r\n'.includes(text[start])) start++;
 while(end>start&&' \t\r\n'.includes(text[end-1])) end--;
 return [...text.slice(start,end)].length;
};

// [key, message key of its title, English heading in the Skill]
export const knowledgeParts=[
 ['voice','knowVoice','Brand voice'],
 ['audience','knowAudience','Audience'],
 ['products','knowProducts','Products and prices'],
 ['banned','knowBanned','Banned claims'],
 ['decisions','knowDecisions','Decisions']];

/** @param {unknown} requested */
export const pickPart=requested=>knowledgeParts.find(([part])=>part===requested)?.[0]??'voice';

// The pages that hold text, in the pages' order (#2064): what a reply's Run is given by the Engine's auto-load of the
// whole Skill, and all gtmworks can say of it, as the Engine reports no use of one.
/** @param {Record<string,string>|null|undefined} parts */
export const knowledgePagesOf=parts=>knowledgeParts.flatMap(([part])=>parts?.[part]?[part]:[]);

// A part's text as the reference shows it (knowBodyHTML): each non-blank line, trimmed, is a paragraph, and a line that
// starts with "•" or "-" is a bullet; bullets in a row form one list.
/** @param {string} body @returns {({kind:'p',text:string}|{kind:'ul',items:string[]})[]} */
export const knowledgeBlocks=body=>{
 /** @type {({kind:'p',text:string}|{kind:'ul',items:string[]})[]} */
 const blocks=[];
 for(const line of String(body??'').split('\n').map(line=>line.trim()).filter(Boolean)) {
  if(!/^[•-]/.test(line)) { blocks.push({kind:'p',text:line}); continue; }
  const item=line.replace(/^[•-]\s*/,''); const last=blocks.at(-1);
  if(last?.kind==='ul') last.items.push(item); else blocks.push({kind:'ul',items:[item]});
 }
 return blocks;
};

// Enter at a caret in the editor's text (#2069): on a "•" line it starts the next "• " line, so a new item looks like the
// ones above it; on a line that holds only the bullet it ends the list, leaving an empty line. Otherwise null, the
// browser's own Enter. The edit is returned as a range so the editor inserts it natively, which keeps Ctrl+Z working.
/** @param {string} text @param {number} caret @returns {{from:number,to:number,insert:string}|null} */
export const knowledgeEnter=(text,caret)=>{
 const body=String(text??'');
 const start=body.lastIndexOf('\n',caret-1)+1;
 const newline=body.indexOf('\n',caret); const end=newline<0?body.length:newline;
 const line=body.slice(start,end);
 if(!/^[ \t]*•/.test(line)) return null;
 if(/^[ \t]*•[ \t]*$/.test(line)) return {from:start,to:end,insert:''};
 // A caret before the bullet is the browser's own Enter: the line above stays empty and the bullet is not doubled.
 if(caret<=start+line.indexOf('•')) return null;
 return {from:caret,to:caret,insert:'\n• '};
};
