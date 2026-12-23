import * as board from '../board.mjs';
import { holdsSecret, secretCut, secretFrames } from '../secret-scan.mjs';
import { engineDashboardRequest, engineDashboardSocket } from '../transport.mjs';

// What hangs on the Company's Engine itself and not on one profile of it: its boards and its own dashboard. Kept apart from
// lib/engine/handle.mjs, whose capability table stays under the Conversation shape's 600-line bound.

// The Engine's boards (#2162): the list a person picks from, and the acts an Administrator or a Manager makes. The
// chosen board is the person's alone (their browser's); gtmworks never switches the Engine's own current board.
/** @param {import('../handle.mjs').EngineRecord} record */
export const boardsOf=record=>({
 list:()=>board.listBoards(record),
 // Every board, archived boards included: the drift check needs to know whether every board it holds was read (#2162).
 all:()=>board.listBoards(record,{includeArchived:true}),
 /** @param {{slug:string,name:string}} made */ make:made=>board.makeBoard(record,made),
 /** @param {{slug:string,name:string}} named */ rename:named=>board.renameBoard(record,named),
 /** @param {{slug:string}} gone */ remove:gone=>board.deleteBoard(record,gone),
 /** @param {{slug:string,output:string}} written */ export:written=>board.exportBoard(record,written),
 /** @param {{archive:string,slug?:string|null}} read */ import:read=>board.importBoard(record,read),
 /** @param {{path:string,body:Uint8Array}} file */ upload:file=>board.putBoardArchive(record,file),
 /** @param {string} path */ download:path=>board.readBoardArchive(record,path),
 /** @param {string} path */ removeArchive:path=>board.removeBoardArchive(record,path),
});

// The Engine's own dashboard (#869), passed through for gtmworks's gate (lib/engine-dashboard.mjs), which asks who
// may open it first: one request, or one socket joined to the browser's.
/** @param {import('../handle.mjs').EngineRecord} record */
export const dashboardOf=record=>({
 /** @param {Parameters<typeof engineDashboardRequest>[1]} asked */ request:asked=>engineDashboardRequest(record,asked),
 /** @param {Parameters<typeof engineDashboardSocket>[1]} asked @param {import('node:stream').Duplex} browser @param {Buffer} early */
 socket:(asked,browser,early)=>engineDashboardSocket(record,asked,browser,early),
 // Whether an answer on its way to the browser holds the Engine's own key (#871), which the gate never lets pass; and
 // a stream that ends an answer read as it comes before the key would pass. The key itself stays here.
 /** @param {Buffer} bytes */ holdsKey:bytes=>holdsSecret(bytes,record.key),
 keyCut:()=>secretCut(record.key),
 // And a socket's guard (#892): its head read whole, its frames read as they come, ending it before the key would pass.
 keyGuard:()=>({holds:(/** @type {Buffer} */ bytes)=>holdsSecret(bytes,record.key),frames:secretFrames(record.key)}),
});
