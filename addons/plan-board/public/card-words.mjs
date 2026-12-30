// The `@` and `#` words of a Plan card's title: read in the subject of a card emailed into a board (#1834,
// store/email.mjs) and in the title of a card added on its page (page/card-words.js), by one rule. This file imports nothing.

/**
 * `@word` is the one person of `people` whose email address's part before its `@`, or whose name with its spaces taken
 * out, is `word`, ignoring case; only when no one's is, the one person whose first name, their name's first word, it is
 * (#5456: meant for both readers, a subject's `@jonah` as a title's). So an address's word is never read as somebody
 * else's first name, and a word that is several people's stays. `#word` each label of `labels` whose name, with `_` read
 * as a space, is `word`, ignoring case, or, for a label with no name, whose colour's name is. Each word that names them is
 * taken out of the name; one that names nobody (or, with `@`, more than one person) stays as written. The page knows no
 * one's email address.
 * @param {string} title
 * @param {{people:Array<{id:string,email?:string|null,name:string|null}>,labels:Array<{id:string,name:string,colour:string}>}} board
 * @returns {{name:string,people:string[],labels:string[]}}
 */
export function cardWords(title,{people,labels}) {
 /** @type {Set<string>} */
 const named=new Set(), labelled=new Set();
 const kept=title.split(/\s+/).filter(word=>{
  const said=word.slice(1).toLowerCase();
  if(!said) return true;
  if(word[0]==='@') {
   let found=people.filter(person=>(person.email??'').toLowerCase().split('@')[0]===said||(person.name??'').replace(/\s+/g,'').toLowerCase()===said);
   if(!found.length) found=people.filter(person=>(person.name??'').trim().split(/\s+/)[0].toLowerCase()===said);
   if(found.length!==1) return true;
   named.add(found[0].id);
   return false;
  }
  if(word[0]==='#') {
   const spaced=said.replace(/_/g,' ');
   const found=labels.filter(label=>label.name?label.name.toLowerCase()===spaced:label.colour===said);
   if(!found.length) return true;
   for(const label of found) labelled.add(label.id);
   return false;
  }
  return true;
 });
 return {name:kept.join(' ').trim(),people:[...named],labels:[...labelled]};
}
