import { bodyOf, id } from './requests.mjs';

// A card said to be another channel of a card's piece, or no more, and a piece's cards moved to other dates together (#5556,
// store/pieces.mjs).
/** @type {import('./requests.mjs').Route[]} */
export const piecesRoutes=[
 ['PUT',new RegExp(`^/api/cards/${id}/piece$`,'i'),async(store,by,[card],request)=>[200,await store.joinPiece(by,card,await bodyOf(request))]],
 ['DELETE',new RegExp(`^/api/cards/${id}/piece$`,'i'),async(store,by,[card])=>[200,await store.leavePiece(by,card)]],
 ['PUT',new RegExp(`^/api/cards/${id}/piece/dates$`,'i'),async(store,by,[card],request)=>[200,await store.movePiece(by,card,await bodyOf(request))]],
];
