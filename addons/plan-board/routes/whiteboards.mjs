import { Refused } from '../refused.mjs';
import { asksOfWhiteboards } from '../store/whiteboards.mjs';
import { bodyOf, largestCardBody } from './requests.mjs';

// The routes a whiteboard asks the Plan board by (#5053, store/whiteboards.mjs): where a person may add a Plan card, a card
// made of a node once for its key, and how the cards nodes are joined to are going. A Guest and a visitor open no whiteboard.
/** @typedef {import('./requests.mjs').Route} Route */
/** @param {import('../db.mjs').Asker} by */
const asks=by=>{ if(!asksOfWhiteboards(by)) throw new Refused(404,'notFound'); };
/** @type {Route[]} */
export const whiteboardsRoutes=[
 ['GET',/^\/api\/whiteboards\/places$/,async(store,by)=>{ asks(by); return [200,{boards:await store.cardPlaces(by)}]; }],
 ['POST',/^\/api\/whiteboards\/cards$/,async(store,by,_,request)=>{ asks(by); return [201,await store.cardOnce(by,await bodyOf(request,largestCardBody))]; }],
 ['POST',/^\/api\/whiteboards\/joined$/,async(store,by,_,request)=>{ asks(by); return [200,{cards:await store.joinedCards(by,(await bodyOf(request)).cards)}]; },true],
];
