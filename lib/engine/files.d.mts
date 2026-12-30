// The Company's work sandbox (#398): whether the Engine's own ssh workspace, the backend its Agents' terminal, files and
// code run in, answers. One read, no polling.
export type WorkSandboxState={state:'running'|'notRunning'|'refused'|'unreachable'};
export function readWorkSandbox(connection:{address:string,key:string,managementAddress?:string}|null):Promise<WorkSandboxState>;
// The Library of an Agent (#194, #353, #1141): one folder of one of the Agent's Library roots in its own Engine profile —
// its work folder, the images it generated or the videos it generated — and one of its files.
export type LibraryEntry={name:string,isFolder:boolean,size:number|null,time:string|null};
export type LibraryList={state:'found',entries:LibraryEntry[]}|{state:'missing'|'refused'|'unreachable'|'invalid',entries:null};
export type LibraryFile={state:'found',name:string,type:string,size:number,body:Uint8Array<ArrayBuffer>}|{state:'missing'|'refused'|'unreachable'|'invalid'|'tooLarge'};
export type LibraryRoot='work'|'images'|'videos'|'audio'|'toolImages'|'toolDocuments';
export function workSegments(raw:unknown):string[]|null;
// Whether a name is a Company's shared space, `cs-<company id>` (#2481).
export function isSharedSpace(raw:unknown):boolean;
export function libraryRoot(raw:unknown):LibraryRoot|null;
// The Engine folder a profile's generated images, videos or speech are saved in, as the path the Engine hands its Agent.
export type GeneratedRoot=Exclude<LibraryRoot,'work'>;
export function generatedFolder(profile:string,kind:GeneratedRoot):string;
export function listAgentFiles(connection:import('../engine.mjs').EngineConnection,folder?:unknown,root?:unknown,space?:unknown):Promise<LibraryList>;
export function downloadAgentFile(connection:import('../engine.mjs').EngineConnection,file:{folder?:unknown,name?:unknown,root?:unknown,space?:unknown}):Promise<LibraryFile>;
// A file's first part, for the read-only preview (#195): its type, its whole size, whether more follows, and its text
// (null when the Engine read it as binary).
export type LibraryPreview={name:string,type:string,byteSize:number,truncated:boolean,text:string|null};
export type LibraryPreviewRead={state:'found',name:string,type:string,byteSize:number,truncated:boolean,text:string|null}|{state:'missing'|'refused'|'unreachable'|'invalid'|'tooLarge'|'failed'};
export function readAgentFile(connection:import('../engine.mjs').EngineConnection,file:{folder?:unknown,name?:unknown,root?:unknown}):Promise<LibraryPreviewRead>;
// One file or one empty folder of a Library root deleted: a generated root through the Engine (#1260), the work folder
// through gtmworks's plugin in the sandbox (#1263).
export type LibraryDelete={state:'deleted'|'invalid'|'missing'|'notEmpty'|'refused'|'unreachable'|'sandboxStopped'};
export function deleteAgentFile(connection:import('../engine.mjs').EngineConnection,file:{folder?:unknown,name?:unknown,root?:unknown}):Promise<LibraryDelete>;
// A file uploaded and a folder made in the work folder, through gtmworks's plugin in the sandbox (#1263).
export type LibraryUpload={state:'uploaded'|'invalid'|'missing'|'exists'|'tooLarge'|'refused'|'unreachable'|'sandboxStopped'|'failed'};
export function uploadAgentFile(connection:import('../engine.mjs').EngineConnection,file:{folder?:unknown,name?:unknown,body:Uint8Array}):Promise<LibraryUpload>;
export type LibraryFolderMade={state:'made'|'invalid'|'missing'|'exists'|'refused'|'unreachable'|'sandboxStopped'};
export function makeAgentFolder(connection:import('../engine.mjs').EngineConnection,file:{folder?:unknown,name?:unknown}):Promise<LibraryFolderMade>;
