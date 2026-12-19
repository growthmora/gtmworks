// A Plan card's comments (#1376, spec #1365 story 50): what the store and the page agree on. A comment is Markdown, at most
// 16384 characters; a person it mentions is written in it as a description writes one, [@Name](mention:<their id>), which
// the page shows with their name as the board has it now; and the emoji people react with are a fixed set of Unicode ones
// (the quick eight and the editor's named emoji, #3703; the database keeps each one a short text, 0037_reaction_emoji.sql). An Agent picked for the writer is mentioned the same way, [@Name](agent:<its id>) (#1384).
import './public/markdown.js';

/** The longest comment, in characters. */
export const longestComment=16384;
/** The quick reactions, in the order the picker offers them first. */
export const quickReactions=Object.freeze(['👍','👏','❤️','😂','🎉','😮','👀','✅']);
/**
 * The emoji a person may react to a comment with: the quick ones, then every emoji the editor offers by name
 * (public/markdown.js), which the picker's full grid shows (#3703, TRELLO-GAPS b/card). A set the store checks, never any
 * text a request sends. */
export const reactions=Object.freeze([...new Set([...quickReactions,.../** @type {{character:string}[]} */(/** @type {any} */(globalThis).planBoardMarkdown.emoji).map(one=>one.character)])]);
/** A mention as a comment's text holds it, as public/markdown.js reads one. */
const mentionPattern=/\[@[^\]\n]+\]\(mention:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;
/** The people a comment's text mentions, each once, in the order first mentioned. @param {string} body */
export const mentionsIn=body=>[...new Set([...body.matchAll(mentionPattern)].map(match=>match[1].toLowerCase()))];
/** Each Agent a piece of the read comment mentions, in order. @param {unknown} piece @param {string[]} into */
const agentsOf=(piece,into)=>{
 if(Array.isArray(piece)) for(const one of piece) agentsOf(one,into);
 else if(piece&&typeof piece==='object') {
  if(/** @type {any} */(piece).kind==='agent') into.push(/** @type {any} */(piece).agent);
  else for(const value of Object.values(piece)) agentsOf(value,into);
 }
 return into;
};
/**
 * The Agents a comment's text mentions (#1384), [@Name](agent:<the Agent's id>), each once, in the order first mentioned:
 * read as public/markdown.js reads the comment for the page, so one written in code, or escaped, mentions nobody.
 * @param {string} body
 */
export const agentMentionsIn=body=>[...new Set(agentsOf(/** @type {any} */(globalThis).planBoardMarkdown.read(body),[]))];
/** A Plan card or a board as a comment or a description mentions it (#2455), [@Anything](card:<id>) or [@Anything](board:<id>). */
const linkPattern=/\[@[^\]\n]*\]\((card|board):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi;
/**
 * A text with each mention of a Plan card or a board kept as `[@card](card:<id>)` or `[@board](board:<id>)` (#2455):
 * a card's or a board's title is never kept in the text, since one who may not read it may read the comment. The page
 * names it as its reader may see it. @param {string} body
 */
export const neutralLinks=body=>body.replace(linkPattern,(_,kind,id)=>`[@${kind.toLowerCase()}](${kind.toLowerCase()}:${id.toLowerCase()})`);
/** Each piece of a read text whose kind is `kind`, its id under that same name. @param {unknown} piece @param {string} kind @param {string[]} into */
const piecesOf=(piece,kind,into)=>{
 if(Array.isArray(piece)) for(const one of piece) piecesOf(one,kind,into);
 else if(piece&&typeof piece==='object') {
  if(/** @type {any} */(piece).kind===kind) into.push(/** @type {any} */(piece)[kind]);
  else for(const value of Object.values(piece)) piecesOf(value,kind,into);
 }
 return into;
};
/**
 * The Plan cards and boards a text mentions (#2455), each once, in the order first mentioned: read as public/markdown.js
 * reads it for the page, so one written in code mentions nothing. @param {string} body
 */
export function linksIn(body) {
 const read=/** @type {any} */(globalThis).planBoardMarkdown.read(body);
 return {cards:[...new Set(piecesOf(read,'card',[]))],boards:[...new Set(piecesOf(read,'board',[]))]};
}
