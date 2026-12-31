// Where words stand in a text (#5839), counted as JavaScript counts a string: a page finds the words a person selected
// there and the store checks them (../store/content-comments.mjs). This file imports nothing.
/** Whether a place in a text falls inside one character, between the two halves of a surrogate pair. @param {string} text @param {number} at */
export const splitsCharacter=(text,at)=>/[\uD800-\uDBFF]/.test(text[at-1]??'')&&/[\uDC00-\uDFFF]/.test(text[at]??'');
/**
 * The words between two places of a text, without the spaces and line ends around them, and whole characters alone; null
 * when nothing is left. @param {string} text @param {number} from @param {number} to @returns {{quote:string,start:number}|null}
 */
export function quoteOf(text,from,to) {
 let start=Math.max(0,Math.min(from,to)), end=Math.min(text.length,Math.max(from,to));
 if(splitsCharacter(text,start)) start--;
 if(splitsCharacter(text,end)) end++;
 while(start<end&&/\s/.test(text[start])) start++;
 while(end>start&&/\s/.test(text[end-1])) end--;
 return start<end?{quote:text.slice(start,end),start}:null;
}
/**
 * A place in a text field's value as the place in the text it was filled with: a field holds each line end as one
 * character, whatever the text has (`\r\n`). @param {string} text @param {number} at
 */
export function placeInText(text,at) {
 let place=0;
 for(let seen=0;seen<at&&place<text.length;seen++) place+=text[place]==='\r'&&text[place+1]==='\n'?2:1;
 return place;
}
