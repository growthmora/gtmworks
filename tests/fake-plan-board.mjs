import { createServer } from 'node:http';
import { contractPath, gateHeaders } from '../addons/plan-board/contract.mjs';
import { contractHash } from '../addons/plan-board/contract-hash.mjs';

// The Plan board Add-on as scripts/web.sh waits for it (#2555, #5577), for the tests that run web.sh with a stubbed `node`:
// it listens on HOST and PORT and tells its contract to the gate's key alone, as addons/plan-board/app.mjs does.
createServer((request, response) => {
 const known = request.url === contractPath && request.headers[gateHeaders.key] === process.env.PLAN_BOARD_KEY;
 response.writeHead(known ? 200 : 404).end(known ? contractHash : '');
}).listen(Number(process.env.PORT), process.env.HOST);
setTimeout(() => process.exit(), 30000);
