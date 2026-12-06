import { createHmac } from 'node:crypto';
import { bodyOf, id } from './requests.mjs';

// The routes of the open card's actions (#1379, #1701), and a card's own email address.
/** @typedef {import('./requests.mjs').BoardStore} BoardStore */
/** @typedef {import('./requests.mjs').Asker} Asker */
/** @typedef {import('./requests.mjs').Route} Route */
/** A Plan card's JSON export (#1379). @type {(store:BoardStore,by:Asker,ids:string[])=>Promise<[number,unknown]>} */
export const cardExport=async(store,by,[card])=>[200,await store.card(by,card)];
/**
 * A Plan card's own email address (#1379, Share): mail sent to it is a comment on the card once the install receives
 * email (#1396), at the domain the install receives it at. The card's id, and a mark made from it with the install's key
 * that nobody without the key can make, so an address is not guessed from a card's id.
 * @param {string} key the install's gate key @param {string} domain @param {string} card
 */
export function cardEmail(key,domain,card) {
 const mark=createHmac('sha256',key).update(`plan-board card email ${card}`).digest('hex').slice(0,16);
 return `${card.replaceAll('-','')}.${mark}@${domain}`;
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
