// The words a person searched for when they pressed a result of the search box inside a Team chat (#5082): the address names the
// message alone, and its chat takes the words from here to light them. Kept in this page's memory only, so what was typed is in no
// address, no history and no log; a link opened anew lights the message whole.
let sought:{message:number,words:string}|null=null;
export const seekWords=(message:number,words:string)=>{ sought={message,words}; };
export const soughtWords=(message:number)=>sought?.message===message?sought.words:'';
/** The part of an address that names the message its chat opens at. */
export const messageParam='message';
