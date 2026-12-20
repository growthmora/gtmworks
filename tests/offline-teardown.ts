import { assertNothingRefused } from './offline.mjs';
import { assertNoCardDeleted } from './engine-routes.mjs';
import { gatewayLogOf, maxLanes } from './lane.mjs';
import { assertNoGatewayRefusal } from '../scripts/gateway-refusals.mjs';

// The Playwright configs' global teardown: the run fails naming each outside host any of its processes tried (#266),
// naming each delete of a Card any fake Engine of the run was asked for (#842: a Card is archived, never deleted), and
// naming each answer a lane's production gateway made itself in this run (#3789: a 502 that never reached a page).
export default () => {
 try { assertNothingRefused(); }
 finally {
  try { assertNoCardDeleted(); }
  finally { assertNoGatewayRefusal(Array.from({ length: maxLanes }, (_, n) => gatewayLogOf(n))); }
 }
};
