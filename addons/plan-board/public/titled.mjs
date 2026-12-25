// Words copied elsewhere, as a card: read where one is made from a paste, on a Plan board (page/list-menu.js,
// page/shortcuts.js) and in the Kanban board's New task (#5164). This file imports nothing.

const item=/^(?:[-*+•]|\d{1,3}[.)])\s+/;

/**
 * Words of several lines are a title, their first line without the marks of a heading, a list or bold it was written
 * with, and a description, the rest as it stands. A list's first item names the card and the whole list is its
 * description, so no list loses an item. Words of one line are a title alone, as typed.
 * @param {string} words @returns {{name:string,description:string}}
 */
export function titled(words) {
 const text=words.replace(/\r\n?/g,'\n').trim(), end=text.indexOf('\n');
 if(end<0) return {name:text,description:''};
 const line=text.slice(0,end).trim();
 const name=line.replace(/^#{1,6}\s+/,'').replace(item,'').replace(/^(\*\*|__)(.+)\1$/,'$2').trim();
 return {name:name||line,description:item.test(line)?text:text.slice(end).trim()};
}
