// What a file of an Agent's Library gets in the read-only preview (#195): a picture, text, a table, a workbook's sheet
// or none of them, and a CSV cut into its first rows.
export type PreviewKind='image'|'text'|'table'|'sheet'|'none';
export function filePreviewKind(name:string,type:string):PreviewKind;
export function csvRows(text:string,most?:number,options?:{skipBlank?:boolean}):string[][];
// The raster type a file's own name carries where no Engine type came with the row, or '' for anything else (#194).
export function pictureType(name:string):string;
// The video and audio types a reply's file is played as, by its name, and what a reply's file is drawn as (#2481).
export function videoType(name:string):string;
export function audioType(name:string):string;
export function replyMediaKind(name:string):'image'|'video'|'audio'|'file';
export function replyMediaType(name:string):string;
// A CSV as its preview draws it (#1604): its header, its first 7 rows, and how many rows it has in all.
export function csvTable(text:string):{head:string[]|null,rows:string[][],total:number};
