// How first run's form and the link forms like it (a first-Administrator link's, an Invite link's) answer a send they refuse.

// What a refused send of a link's form goes back with, all of it after `#`: the link's own secret, as the link carries it,
// and the names and email the person typed, so the form shows them again (#3466). No request or log carries a fragment.
// The password never goes back.
const limits={name:120,email:254,company:120};
/** @param {string} code @param {FormData} form */
export function typedFragment(code,form) {
 const fields=new URLSearchParams({code});
 for(const [field,limit] of Object.entries(limits)) { const value=form.get(field); if(typeof value==='string'&&value) fields.set(field,value.slice(0,limit)); }
 return fields.toString();
}

// Whether the auth service's refusal was its own trouble, not something the person typed: it did not answer, or answered
// that it could not. The forms that make an account then say to try again, never to check the names and email.
/** @param {{status?:number}} error */
export const authTrouble=error=>!error.status||error.status>=500;
