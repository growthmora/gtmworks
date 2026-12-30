// The Business lines' Skill texts (spec #1050, ADR 0038), apart from the Engine, so the shared space starts with the same
// business-lines Skill a Company with no line holds (lib/shared-skills.mjs). lib/business-lines.mjs reads and writes them.
export const businessLinesName='business-lines';
// The Engine cuts a Skill's description in the Skills index at 60 characters.
export const indexLimit=60;
// A slug as the plugin's line route takes it (lib/engine/gtmworks-plugin/lines.py SLUG): lowercase letters and digits in
// parts joined by one hyphen, never `none` (Whole Company in a line-change comment). Short enough that `line-<slug>` is a
// Skill name the Engine takes (64 characters).
export const slugShape=/^(?!none$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slugLimit=40;
/** @param {string} slug */
export const lineSkillName=slug=>`line-${slug}`;
// Whether a Skill name is a line's own, whether that line is made yet or not.
/** @param {string} name */
export const isLineSkillName=name=>name.startsWith('line-');

// The slug a first name gives: its Latin letters and digits, lowercased, the rest turned into single hyphens. A name with
// none (an Arabic name) gives `line`; so does one that would read as Whole Company.
/** @param {string} name */
export function slugOf(name) {
 const slug=String(name??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')
  .slice(0,slugLimit).replace(/-+$/,'');
 return slug&&slug!=='none'?slug:'line';
}
// The slug a new line takes beside the lines there are: its own, or numbered from 2 when another line holds it.
/** @param {string} name @param {{slug:string}[]} lines */
export function freeSlug(name,lines) {
 const base=slugOf(name); const taken=new Set(lines.map(line=>line.slug));
 if(!taken.has(base)) return base;
 for(let n=2;;n++) { const slug=`${base.slice(0,slugLimit-String(n).length-1).replace(/-+$/,'')}-${n}`; if(!taken.has(slug)) return slug; }
}
// The same name, as a person reads it: case and spacing aside.
/** @param {string} name */
export const sameName=name=>String(name).normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g,' ').trim();

// A text cut to the Skills index's limit, by characters as the Engine counts them.
/** @param {string} text */
const indexed=text=>{ const chars=[...text]; return chars.length<=indexLimit?text:`${chars.slice(0,indexLimit-1).join('').trimEnd()}…`; };
// A value as the Skill's front matter holds it: a double-quoted string, which YAML reads as JSON writes it.
/** @param {string} text */
const quoted=text=>JSON.stringify(text);
// Each line's record in the business-lines Skill, read back by readBusinessLines: one comment before its bullet, in which
// no `<` or `>` can close the comment early. A line made since #3482 carries its instance, the id given when it was made,
// so a line removed and made again at the same slug is told from the one a form opened; a line written before has none.
/** @typedef {{slug:string,name:string,description:string,instance?:string}} LineRecord */
/** @param {LineRecord} line */
const record=line=>`<!-- line: ${JSON.stringify({slug:line.slug,name:line.name,description:line.description,...(line.instance?{instance:line.instance}:{})}).replace(/</g,'\\u003c').replace(/>/g,'\\u003e')} -->`;
const records=/^<!-- line: (\{.*\}) -->$/gm;

// The business-lines Skill, whole: every line and the rule for picking one (spec #1050). With no line, every Card is
// whole-Company work. Its head says where a person changes it (#2060), so the Agent hands them that page and no command.
const previousHead=`---\nname: ${businessLinesName}\ndescription: The company's business lines and how to pick one\n---\n`;
const head=`${previousHead}An Administrator changes the company's business lines in Settings › Business lines; the Skill is locked on purpose, so never tell the person to unlock it or to use a command or a switch, and never change it yourself. When someone asks you to add a line or change its name or description, hand them the exact text to paste in Settings › Business lines.\n\n`;
// When a line's own Skill is read (#5473): before any work for the line, wherever it was asked for. A mail or a post
// written for a line in a chat or a Routine is no Card, and the line's prices and rules hold for it too. The second is
// the rule as the release before wrote it, for its renewal (businessLinesSkillUpdated).
const readFirst='- Before any work for a line, in a chat, a Routine or a card, read that line\'s own skill, `line-<slug>`, and follow it.\n';
const cardReadFirst='- Before you work on a card of a line, read that line\'s own skill, `line-<slug>`, and follow it.\n';
/** @param {LineRecord[]} lines */
export function businessLinesSkill(lines) {
 if(!lines.length) return `${head}The company has no business lines yet. Every card is work for the whole company: name no line (tenant) when you make one.\n`;
 const listed=lines.map(line=>`${record(line)}\n- \`${line.slug}\`: ${line.name}. ${line.description}`).join('\n');
 return `${head}The company's work is split into the business lines below. Every card sits under one of them, as its tenant, or under the whole company, with no tenant.\n\n## The lines\n\n${listed}\n\n## How to pick a card's line\n\n`
  +'- When you make a card and no card hands its line down to you, name the line\'s slug as the card\'s tenant.\n'
  +'- A card you make while you work on another card takes that card\'s line by itself: name no tenant.\n'
  +'- Work for the whole company, shared by every line, names no tenant.\n'
  +'- When you cannot tell which line a request belongs to, ask the person one question before you make the card.\n'
  +readFirst
  +'- A card you make from a weak point of a diagnosis takes that weak point\'s line.\n'
  +'\n## How to fill in a line\'s detail\n\n'
  +'- When a person asks you to fill in or change a part of a line\'s detail, write it in that line\'s own skill, `line-<slug>`, with skill_manage: under the part\'s own heading, in place of what is there, and leave every other part as it is.\n'
  +'- Never change this skill: gtmworks writes it whole, and it is locked.\n';
}
// The lines a business-lines Skill holds, in its order; none from a Skill with no record.
/** @param {string} content @returns {LineRecord[]} */
export function linesOf(content) {
 const lines=[];
 for(const [,json] of String(content??'').matchAll(records)) {
  try {
   const line=JSON.parse(json);
   if(typeof line?.slug==='string'&&slugShape.test(line.slug)&&typeof line.name==='string'&&typeof line.description==='string') lines.push({slug:line.slug,name:line.name,description:line.description,...(typeof line.instance==='string'&&line.instance?{instance:line.instance}:{})});
  } catch { /* a record that is not one is no line */ }
 }
 return lines;
}
// The Skill as this release words it, for the one a space already holds (lib/shared-skills.mjs). The head (#2060) is
// taken by a Skill that begins with the one before, everything below it as it was; this head begins with that one, so it
// is taken only while its words are not there. The rule on a line's own Skill (#5473) is taken only by a Skill that is,
// whole, what gtmworks wrote with the old rule: one a person or an Agent changed since is left as it is.
/** @param {string} content */
export function businessLinesSkillUpdated(content) {
 let text=String(content);
 if(text.startsWith(previousHead)&&!text.startsWith(head)) text=head+text.slice(previousHead.length);
 const now=businessLinesSkill(linesOf(text));
 return text===now.replace(readFirst,cardReadFirst)?now:text;
}
// What a part of a line's detail says until someone writes it.
export const notWritten='Not written yet.';
// The parts of a line's detail (spec #1050), each under its own heading in the line's own Skill, in this order. The
// measure names the line's Odoo products and its ad campaigns, and whether it is provisional: a new line's measure is,
// until the company says otherwise, so the Analyst writes the word beside its numbers.
export const lineParts=Object.freeze([
 {heading:'Audience',holds:notWritten},
 {heading:'Offerings',holds:notWritten},
 {heading:'Prices and currency',holds:notWritten},
 {heading:'Rules',holds:notWritten},
 {heading:'Language',holds:notWritten},
 {heading:'Look',holds:notWritten},
 {heading:'Monthly target',holds:notWritten},
 {heading:'Measure',holds:`- Odoo products: ${notWritten}\n- Ad campaigns: ${notWritten}\n- Provisional: yes`},
]);
// A part as the line's own Skill holds it: its heading and what it says, one text no other part holds, so an Agent's
// patch of it changes that part alone.
/** @param {{heading:string,holds:string}} part @param {string} [holds] what it says instead of the part's own text */
const partText=(part,holds=part.holds)=>`## ${part.heading}\n\n${holds}\n`;
// One line's own Skill as gtmworks makes it (#1157, #1164): its name and description, then a heading for every part of its
// detail, each saying it is not written yet. It is never locked: Lead fills in a part when asked, under its heading
// (the business-lines Skill's rule). A rename (#1159) changes only the name and description above the first part.
/** @param {{slug:string,name:string,description:string}} line */
export function lineSkill(line) {
 return `---\nname: ${lineSkillName(line.slug)}\ndescription: ${quoted(indexed(`Business line: ${line.name}`))}\n---\n# ${line.name}\n\n${line.description}\n\n`
  +`This is the company's business line \`${line.slug}\`: its cards carry the tenant \`${line.slug}\`. Read this skill before any work for this line, in a chat, a Routine or a card, and follow it. `
  +`Each part of what the line is has its own heading below. A part that says "${notWritten}" is not known yet: never guess it. `
  +'When the measure says it is provisional, write "provisional" beside every number of this line.\n'
  +lineParts.map(part=>`\n${partText(part)}`).join('');
}
// A line's own Skill after its name or description is edited (#1159): the front matter names the line anew and the first
// heading outside code takes the new name; under that heading, before the next one, the line outside code holding the old description
// is given the new one, or the new one goes under the heading when neither is there (Lead rewrote it). Everything else Lead
// or anyone wrote in it stays as it is, and an edit sent again after its own Skill was written changes nothing more.
/** @param {string} content @param {{name:string,description:string}} before @param {{slug:string,name:string,description:string}} line */
export function renamedLineSkill(content,before,line) {
 const text=String(content).replace(/\r\n?/g,'\n');
 const head=/^---\n([\s\S]*?)\n---\n/.exec(text);
 // The front matter's other keys, each with its indented lines; name and description go with theirs.
 const kept=[]; let dropping=false;
 for(const entry of head?head[1].split('\n'):[]) {
  // An indented or blank line belongs to the key above it: a folded or literal value runs on past a blank line.
  if(!/^\S/.test(entry)) { if(!dropping) kept.push(entry); continue; }
  dropping=/^(name|description):/.test(entry);
  if(!dropping) kept.push(entry);
 }
 const front=`---\n${[`name: ${lineSkillName(line.slug)}`,`description: ${quoted(indexed(`Business line: ${line.name}`))}`,...kept].join('\n')}\n---\n`;
 const body=(head?text.slice(head[0].length):text).split('\n');
 // Each line's heading level outside fenced code, 0 for every other line, and which lines are code (a fence included).
 // A fence opens with three or more backticks or tildes and closes only on the same marker, at least as long, alone on
 // its line, as CommonMark reads it.
 let open='';
 const code=body.map(entry=>{
  const fence=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(entry);
  if(!open) { if(fence&&!(fence[1][0]==='`'&&fence[2].includes('`'))) open=fence[1]; return Boolean(open); }
  if(fence&&fence[1][0]===open[0]&&fence[1].length>=open.length&&!fence[2].trim()) open='';
  return true;
 });
 const levels=body.map((entry,at)=>code[at]?0:(/^(#{1,6}) /.exec(entry)?.[1].length??0));
 const heading=levels.indexOf(1);
 if(heading<0) return `${front}# ${line.name}\n\n${line.description}\n\n${body.join('\n').replace(/^\n+/,'')}`;
 body[heading]=`# ${line.name}`;
 const next=levels.findIndex((level,at)=>at>heading&&level>0);
 // The description is written right under the title, so the first line there is it even when it reads as a heading
 // (the database takes `## Courses on demand.`); otherwise it is looked for down to the next heading.
 const first=body.findIndex((entry,at)=>at>heading&&entry.trim()!=='');
 const under=(said)=>first>=0&&!code[first]&&body[first].trim()===said.trim()?first
  :body.findIndex((entry,at)=>at>heading&&(next<0||at<next)&&!code[at]&&entry.trim()===said.trim());
 const described=under(before.description);
 if(described>=0) body[described]=line.description;
 else if(under(line.description)<0) body.splice(heading+1,0,'',line.description);
 return `${front}${body.join('\n')}`;
}

// A Card's line as a person reads it (#1158): the Engine's `tenant` mapped to one of the Company's lines, to Whole
// Company (no tenant), or to "not a line", an old or unknown name shown as it is, so no Card is hidden. A Company with no
// line reads none on any Card. gtmworks keeps no line of a Card: it is worked out on each read.
/** @typedef {{kind:'line',slug:string,name:string}|{kind:'whole'}|{kind:'other',name:string}} CardLine */
/** @param {string|null|undefined} tenant @param {{slug:string,name:string}[]} lines @returns {CardLine|null} */
export function cardLine(tenant,lines) {
 if(!lines.length) return null;
 if(!tenant) return {kind:'whole'};
 const line=lines.find(found=>found.slug===tenant);
 return line?{kind:'line',slug:line.slug,name:line.name}:{kind:'other',name:tenant};
}
