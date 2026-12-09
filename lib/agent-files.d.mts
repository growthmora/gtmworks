import type { SupabaseClient } from '@supabase/supabase-js';
import type { LibraryEntry, LibraryFile, LibraryList } from './engine/files.mjs';
export type { LibraryEntry, LibraryFile, LibraryList };
// A row of the Library as the page draws it: an entry, and for a folder how many files it holds and when the newest was
// saved (null when it holds none or cannot be read now).
export type LibraryRow=LibraryEntry&{files:number|null,latest:string|null};
export type LibraryView={state:'found',entries:LibraryRow[]}|{state:'missing'|'refused'|'unreachable'|'invalid',entries:null};
export function agentLibrary(db:SupabaseClient,request:{company:string,agent:unknown,folder?:unknown,root?:unknown}):Promise<LibraryView>;
export function agentFileDownload(db:SupabaseClient,request:{company:string,agent:string,folder?:unknown,name:unknown,root?:unknown}):Promise<LibraryFile>;
// One file as the preview may draw it (#195): its kind, its type, its whole size, whether more follows, and the text only
// for the kinds drawn as text. A workbook carries its first sheet instead (#1641): its head row, the rows under it, how
// many rows the sheet has in all, and how many sheets the workbook has.
export type PreviewKind='image'|'text'|'table'|'sheet'|'none';
export type LibrarySheetTable={head:string[]|null,rows:string[][],total:number,sheets:number};
export type LibraryPreviewBody={name:string,kind:PreviewKind,type:string,byteSize:number,truncated:boolean,text:string|null,sheet?:LibrarySheetTable};
export type PreviewView={state:'found',preview:LibraryPreviewBody}|{state:'missing'|'refused'|'unreachable'|'invalid'|'tooLarge'|'failed'|'sandboxStopped',preview:null};
export function agentFilePreview(db:SupabaseClient,request:{company:string,agent:string,folder?:unknown,name:unknown,root?:unknown}):Promise<PreviewView>;
// One file or one empty folder of a Library root deleted, checked and logged (#1260, #1263).
export type LibraryDeleteView={state:'deleted'|'invalid'|'missing'|'notAllowed'|'notEmpty'|'refused'|'unreachable'|'sandboxStopped'|'failed'};
export function agentFileDelete(db:SupabaseClient,request:{company:string,agent:unknown,folder?:unknown,name:unknown,root?:unknown}):Promise<LibraryDeleteView>;
// One file uploaded to the work folder, and one folder made there, checked and logged (#1263).
export type LibraryUploadView={state:'uploaded'|'invalid'|'missing'|'exists'|'tooLarge'|'notAllowed'|'refused'|'unreachable'|'sandboxStopped'|'failed'};
export function agentFileUpload(db:SupabaseClient,request:{company:string,agent:unknown,folder?:unknown,name:unknown,body:Uint8Array}):Promise<LibraryUploadView>;
export type LibraryFolderView={state:'made'|'invalid'|'missing'|'exists'|'notAllowed'|'refused'|'unreachable'|'sandboxStopped'|'failed'};
export function agentFolderMake(db:SupabaseClient,request:{company:string,agent:unknown,folder?:unknown,name:unknown}):Promise<LibraryFolderView>;
