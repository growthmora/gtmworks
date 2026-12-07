import { Refused } from '../refused.mjs';
import { lockedCard } from './access.mjs';
import { recordActivity } from './activity.mjs';
import { refuseOff } from './features.mjs';
import { aboutCard, cardRead } from './rows.mjs';

// A Plan card's location (#1389, spec #1365 stories 49 and 73): a place found by its name in the install's place search,
// or a point pressed on the map, kept with the card as its name, its address and its point, and shown on its front and
// on the board's Map view. A location is the Map board feature's (#1386): while the board has the Map off, a location is
// neither set nor taken off, and the page shows none, though each card keeps its own. Setting one and taking one off are
// each an entry of the card's activity, with the location before and after.
/** @typedef {import('./frame.mjs').Asker} Asker */
/** @typedef {import('./frame.mjs').Connection} Connection */
/** @typedef {ReturnType<typeof import('./frame.mjs').storeFrame>} StoreFrame */
/** @typedef {{name:string,address:string,lat:number,lng:number}} Location */

/** The longest name and address a location keeps. */
const longest=Object.freeze({name:200,address:500});
/**
 * A location as a person set it: a name, an address ('' when it has none) and a point on the Earth, its latitude and
 * longitude in degrees, kept to the millionth (about a tenth of a metre). Refused (400 locationInvalid) otherwise.
 * @param {unknown} value @returns {Location}
 */
export function locationOf(value) {
 if(!value||typeof value!=='object') throw new Refused(400,'locationInvalid');
 const asked=/** @type {Record<string,unknown>} */(value);
 const text=(/** @type {unknown} */ one)=>typeof one==='string'?one.replace(/\s+/g,' ').trim():null;
 const name=text(asked.name), address=asked.address===undefined||asked.address===null?'':text(asked.address);
 const lat=asked.lat, lng=asked.lng;
 if(!name||address===null||[...name].length>longest.name||[...address].length>longest.address) throw new Refused(400,'locationInvalid');
 if(typeof lat!=='number'||typeof lng!=='number'||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180) throw new Refused(400,'locationInvalid');
 const round=(/** @type {number} */ degrees)=>Math.round(degrees*1e6)/1e6;
 return {name,address,lat:round(lat),lng:round(lng)};
}
/** A card's location as its row keeps it, or null. @param {any} card a card read locked */
const keptOf=card=>card.location_lat===null||card.location_lat===undefined?null:{name:card.location_name,address:card.location_address,lat:card.location_lat,lng:card.location_lng};
/** Two locations the same, or both none. @param {Location|null} a @param {Location|null} b */
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

/**
 * A card's location set (a location) or taken off (null), with its entry; the same location writes nothing. The board
 * has the Map on, and the card is no mirror, whose location is its card's. @param {Connection} db @param {Asker} by
 * @param {string} cardId @param {Location|null} location
 */
async function placed(db,by,cardId,location) {
 const card=await lockedCard(db,by,cardId);
 await refuseOff(db,card.board,'map');
 if(card.mirror_of) throw new Refused(400,'mirrorCard');
 const [row]=await db.query('select location_name,location_address,location_lat,location_lng from plan_board.cards where id=$1',[card.id]);
 const before=keptOf(row);
 if(same(before,location)) return cardRead(db,card.id);
 await db.query('update plan_board.cards set location_name=$2,location_address=$3,location_lat=$4,location_lng=$5 where id=$1',
  [card.id,location?.name??null,location?.address??null,location?.lat??null,location?.lng??null]);
 await recordActivity(db,by,{...aboutCard(card),kind:location?'card.location_set':'card.location_removed',before:{location:before},after:{location}});
 return cardRead(db,card.id);
}

/** @param {StoreFrame} frame */
export const mapStore=({inCompany})=>({
  /** A Plan card's location set, by a place found or a point on the map. @param {Asker} by @param {string} cardId @param {unknown} body */
  setLocation:(by,cardId,body)=>inCompany(by,db=>placed(db,by,cardId,locationOf(body))),
  /** A Plan card's location taken off. @param {Asker} by @param {string} cardId */
  removeLocation:(by,cardId)=>inCompany(by,db=>placed(db,by,cardId,null)),
});
