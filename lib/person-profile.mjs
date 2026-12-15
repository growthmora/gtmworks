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

// Your profile (#3418): a person's own name and photo, changed by them alone (public.set_name, public.set_photo). A name is
// trimmed, never empty and at most 80 characters, as set_name checks again.
const longestName=80;
/**
 * The name a person sent, as it is kept, or the word of what is wrong with it.
 * @param {unknown} sent @returns {{ok:true,name:string}|{ok:false,error:'nameRequired'|'nameTooLong'}}
 */
export function nameOf(sent) {
 const name=typeof sent==='string'?sent.trim():'';
 if(!name) return {ok:false,error:'nameRequired'};
 if([...name].length>longestName) return {ok:false,error:'nameTooLong'};
 return {ok:true,name};
}

/** The largest photo, in bytes: 2 MB, as the bucket's own limit (20270712034180_your_profile.sql). */
export const longestPhoto=2*1024*1024;
// What a photo may be, told by its first bytes alone: never by a name or a type the browser sent, so a page or a script
// named .png is refused. A cropped photo leaves the browser as one of these (app/settings-profile.tsx).
const photoKinds=[
 {type:'image/png',ext:'png',is:(/** @type {Uint8Array} */ b)=>b.length>=8&&b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47&&b[4]===0x0d&&b[5]===0x0a&&b[6]===0x1a&&b[7]===0x0a},
 {type:'image/jpeg',ext:'jpg',is:(/** @type {Uint8Array} */ b)=>b.length>=3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff},
 {type:'image/webp',ext:'webp',is:(/** @type {Uint8Array} */ b)=>b.length>=12&&String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP'},
];
/**
 * A photo a person sent, with the type and file ending it is kept under, or the word of what is wrong with it.
 * @param {Uint8Array} bytes @returns {{ok:true,type:string,ext:string}|{ok:false,error:'photoTooLarge'|'photoNotImage'}}
 */
export function photoOf(bytes) {
 if(bytes.length>longestPhoto) return {ok:false,error:'photoTooLarge'};
 const kind=photoKinds.find(found=>found.is(bytes));
 return kind?{ok:true,type:kind.type,ext:kind.ext}:{ok:false,error:'photoNotImage'};
}

/**
 * The address a person's photo is read at (app/api/profile/photo/[person]/route.ts), or null for a person with none. It
 * carries the photo's own file name, so a new photo is a new address and a kept copy of the old one is never drawn.
 * @param {string} person @param {string|null|undefined} photo
 */
export const photoHref=(person,photo)=>photo?`/api/profile/photo/${person}?v=${encodeURIComponent(photo.split('/').pop()??'')}`:null;
