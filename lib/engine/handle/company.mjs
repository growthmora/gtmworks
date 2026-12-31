import * as board from '../board.mjs';
import * as signIns from '../saved-sign-ins.mjs';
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
 // The Tasks an Agent works on now, over every board, for its face and its page's Stop.
 running:()=>board.readRunningTasks(record),
 /** @param {{slug:string,name:string}&import('../board.mjs').BoardFields} made */ make:made=>board.makeBoard(record,made),
 /** @param {{slug:string,name?:string}&import('../board.mjs').BoardFields} changed */ edit:changed=>board.editBoard(record,changed),
 /** @param {{slug:string}} gone */ archive:gone=>board.archiveBoard(record,gone),
 // What the Engine's own board page starts from, and the Projects a board can be scoped to (#4908).
 defaults:()=>board.readBoardDefaults(record),
 projects:()=>board.readBoardProjects(record),
 /** @param {{slug:string,output:string}} written */ export:written=>board.exportBoard(record,written),
 /** @param {{archive:string,slug?:string|null}} read */ import:read=>board.importBoard(record,read),
 /** @param {{path:string,body:Uint8Array}} file */ upload:file=>board.putBoardArchive(record,file),
 /** @param {string} path */ download:path=>board.readBoardArchive(record,path),
 /** @param {string} path */ removeArchive:path=>board.removeBoardArchive(record,path),
});

// The Company's saved sign-ins (#5403, ADR 0098), in the vault every profile of its Engine has.
/** @param {import('../handle.mjs').EngineRecord} record */
export const signInsOf=record=>{
 const root={...record,profile:'default'};
 return {
  read:()=>signIns.readSignIns(root),
  /** @param {Parameters<typeof signIns.addSignIn>[1]} signIn */ add:signIn=>signIns.addSignIn(root,signIn),
  /** @param {Parameters<typeof signIns.changeSignIn>[1]} change */ change:change=>signIns.changeSignIn(root,change),
  /** @param {Parameters<typeof signIns.removeSignIn>[1]} gone */ remove:gone=>signIns.removeSignIn(root,gone),
 };
};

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
