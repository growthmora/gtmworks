import { createHmac } from 'node:crypto';
import { bodyOf, id } from './requests.mjs';

// The routes of the open card's actions (#1379, #1701), and a card's own email address.
/** @typedef {import('./requests.mjs').BoardStore} BoardStore */
/** @typedef {import('./requests.mjs').Asker} Asker */
/** @typedef {import('./requests.mjs').Route} Route */
/** A Plan card's JSON export (#1379). @type {(store:BoardStore,by:Asker,ids:string[])=>Promise<[number,unknown]>} */
export const cardExport=async(store,by,[card])=>[200,await store.card(by,card)];
/** Base32 (RFC 4648, lower case, no padding). @param {Buffer} bytes */
const base32=bytes=>{
 let bits='';
 for(const byte of bytes) bits+=byte.toString(2).padStart(8,'0');
 return (bits.match(/.{1,5}/g)??[]).map(five=>'abcdefghijklmnopqrstuvwxyz234567'[parseInt(five.padEnd(5,'0'),2)]).join('');
};
/** A uuid written in base32, 26 letters and digits. @param {string} id */
const idWords=id=>base32(Buffer.from(id.replaceAll('-',''),'hex'));
/** A uuid again from its 26 letters and digits of base32, or null. @param {string} words */
export function idFromWords(words) {
 if(!/^[a-z2-7]{26}$/.test(words)) return null;
 const bits=[...words].map(one=>'abcdefghijklmnopqrstuvwxyz234567'.indexOf(one).toString(2).padStart(5,'0')).join('').slice(0,128);
 const hex=(bits.match(/.{4}/g)??[]).map(four=>parseInt(four,2).toString(16)).join('');
 return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
}
/**
 * A person's own email address for a Plan card (#1379 Share, #1396): mail sent to it from their own email is a comment
 * by them on the card, as the REA reading records ("a comment by you"), once the install receives email, at the domain
 * it receives it at. The card's id and the person's, and a mark made of both with the install's key that nobody without
 * the key can make, so an address is not guessed from the ids: 26, 26 and 10 letters and digits, the 64 an address's
 * local part may have.
 * @param {string} key the install's gate key @param {string} domain @param {string} card @param {string} person
 */
export function cardEmail(key,domain,card,person) {
 const mark=base32(createHmac('sha256',key).update(`plan-board card email ${card} ${person}`).digest()).slice(0,10);
 return `${idWords(card)}.${idWords(person)}.${mark}@${domain}`;
}


/** @type {Route[]} */
export const cardActionsRoutes=[
 // The open card's actions (#1379): its export, a copy and a mirror of it, merging another into it, votes, and deleting
 // it from the archive. Moving, archiving, restoring and making it a template are its PATCH.
 ['GET',new RegExp(`^/api/cards/${id}$`,'i'),cardExport],
 ['POST',new RegExp(`^/api/cards/${id}/copy$`,'i'),async(store,by,[card],request)=>[201,await store.copyCard(by,card,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/cards/${id}/mirror$`,'i'),async(store,by,[card],request)=>[201,await store.mirrorCard(by,card,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/cards/${id}/merge$`,'i'),async(store,by,[card],request)=>[200,await store.mergeCard(by,card,await bodyOf(request))]],
 ['PUT',new RegExp(`^/api/cards/${id}/vote$`,'i'),async(store,by,[card])=>[200,await store.vote(by,card,true)]],
 ['DELETE',new RegExp(`^/api/cards/${id}/vote$`,'i'),async(store,by,[card])=>[200,await store.vote(by,card,false)]],
 ['DELETE',new RegExp(`^/api/cards/${id}$`,'i'),async(store,by,[card])=>[200,await store.deleteCard(by,card)]],
];
