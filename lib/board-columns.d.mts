/** The Engine's own workflow (spec #2118, #2154): its board columns in its order, and the manual moves it takes. */
export type WorkflowColumn = {key:string, label:string, icon:string, dragTarget:boolean};
export type Workflow = {columns: WorkflowColumn[], manual: Record<string, string[]>, archived: string};
export declare function canMove(workflow: Workflow | null, from: string, to: string): boolean;
/** Whether the board offers `to` as a place to drop a Task: the manual allow-list and the column's drag target. */
export declare function canDrop(workflow: Workflow | null, from: string, to: string): boolean;
/** The column a Task is on, from its Engine status: its status when the workflow has such a column, else null. */
export declare function columnOfCard(workflow: Workflow | null, task: {status:string}): string | null;
export declare function moveTarget(workflow: Workflow | null, column: string, key: string): string | null;
/** The moves the Engine takes by hand for Tasks on `columns`, each with the name it goes by (#4908). */
export declare function handMoves(workflow: Workflow | null, columns: string[]): {to:string, act:'block'|'complete'|'unblock'|'move'}[];
/** Why a move the board does not take is refused, in the board's words. */
export declare function refusalKey(workflow: Workflow | null, from: string, to: string): string;
// 'sentBack' and 'passed' are a review's outcome, which only a Task's own read knows (lib/company-card.mjs, #839).
export type CardSymbol = {kind:'working'|'question'|'review'|'reviewFailed'|'failed'|'stopped'|'scheduled'|'sentBack'|'passed'} | {kind:'waits', count:number};
export declare function cardSymbol(card: {status:string, failures:number, parents:number, stopped?:boolean, blockLoop?:boolean, reviewFailed?:boolean, gaveUp?:boolean|null}): CardSymbol | null;
/** The Tasks "Stopped tasks" counts (#1554). */
export declare function stoppedCount(cards: readonly {symbol: CardSymbol | null | undefined}[]): number;
/** Whom a Task of the Engine's board waits on (#841): a person by id, every Administrator and Manager, or no one. */
export type CardWaits = {person:string} | {leads:true};
export declare function waitsOn(card: {status:string, maker:string|null, blockLoop?:boolean, reviewFailed?:boolean, failures?:number, gaveUp?:boolean|null}, members: Set<string>): CardWaits | null;
export declare function waitsOnReader(waits: CardWaits | null, reader: {me:string, role:string|null|undefined}): boolean;
export declare function chatPlace(slug: string, item: {kind:string, id:number, conversation_id:string|null}): string | null;
/** The message key of a column's name; null for one no catalogue names. */
export declare function columnLabel(column: string): string | null;
/** A column's name: the Engine's label, or its key when the workflow has no such column. */
export declare function columnText(workflow: Workflow | null, column: string): string;
/** A column's order once a Task is placed above `before` (null: at the column's end). */
export declare function placeOrder<I extends string | number>(ids: I[], id: I, before: I | null): I[];
/** Whether a drop would change the column's order at all. */
export declare function placeChanges<I extends string | number>(ids: I[], id: I, before: I | null): boolean;
export declare function inEdgeBand(box: {left:number, right:number, top:number, bottom:number, width:number, height:number}, point: {x:number, y:number}, scrolls?: {x:boolean, y:boolean}, share?: number): boolean;
export declare function scrollAxes(room: {x:number, y:number}): {x:boolean, y:boolean};
export declare function undoTarget(workflow: {manual:Record<string,string[]>}|null, landed: string, from: string): string | null;
export declare function undoSeen(landed: string): string[];
