// A person's username and bio (#2582): gtmworks's own account facts on public.people, which the Plan board's About form
// edits through app/api/profile/route.ts. The rules are Trello's: a username is required and is lowercase letters,
// numbers and underscores only. The database checks the same (20270630 migration), so a call that skips this still
// cannot store another shape.
/** The longest username and bio, in characters (the table checks the same). */
const longestUsername=30, longestBio=500;
const usernameShape=/^[a-z0-9_]+$/;
/**
 * What a person sent, as the account keeps it, or the word of what is wrong with it.
 * @param {{username?:unknown,bio?:unknown}|null|undefined} sent
 * @returns {{ok:true,username:string,bio:string|null}|{ok:false,error:'usernameRequired'|'usernameInvalid'|'bioInvalid'|'bioTooLong'}}
 */
export function profileOf(sent) {
 const username=typeof sent?.username==='string'?sent.username.trim():'';
 if(!username) return {ok:false,error:'usernameRequired'};
 if(!usernameShape.test(username)||username.length>longestUsername) return {ok:false,error:'usernameInvalid'};
 const bio=sent?.bio??null;
 if(bio!==null&&typeof bio!=='string') return {ok:false,error:'bioInvalid'};
 const said=bio?.trim()||null;
 if(said&&[...said].length>longestBio) return {ok:false,error:'bioTooLong'};
 return {ok:true,username,bio:said};
}
