export type AttachmentPreview={kind:'image'}|{kind:'text',lines:string[],total:number}|{kind:'sheet',rows:string[][],total:number,sheets:number}|{kind:'document',lines:string[],total:number}|{kind:'pdf',pages:number,lines:string[]}|{kind:'locked',pages:number|null}|{kind:'none'};
export function attachmentKind(name:string,type:string):'image'|'pdf'|'sheet'|'document'|'text'|'file';
export function attachmentPreview(name:string,type:string,bytes:Uint8Array):Promise<AttachmentPreview>;
