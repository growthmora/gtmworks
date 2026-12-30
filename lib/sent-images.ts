import { isThumbnail } from './attachments.mjs';
import type { MessageFile } from './conversations';

// The browser's own copy of each image a person sends (#4534): drawn from the press of Send, and still once the stored message
// takes the sent one's place, so the image never blinks and is not fetched again. A sent file is named by its send's key and its
// place in the message (`own`), a stored one by its key. Kept in this tab's memory alone: after a reload the stored image is
// read from its route, and a message still on its way names its files.
// shortcut: the newest `most` names are kept; upgrade if a tab is seen to hold so many images that it matters.
const most=100;
const kept=new Map<string,string>();
const letGo=(name:string)=>{
 const url=kept.get(name); kept.delete(name);
 if(url&&![...kept.values()].includes(url)) URL.revokeObjectURL(url);
};
const keep=(name:string,url:string)=>{
 if(kept.get(name)!==url) letGo(name);
 kept.delete(name); kept.set(name,url);
 while(kept.size>most) letGo(kept.keys().next().value!);
};
/** The name a steer's message and its images are kept under, by the steer's id (#5168). */
export const steerKey=(id:string)=>`steer:${id}`;
export const sentImageName=(sendKey:string,at:number)=>`${sendKey}:${at}`;
/** The images among a send's files, kept as it is pressed. */
export function keepSentImages(sendKey:string,files:readonly {name:string}[]) {
 files.forEach((file,at)=>{ if(file instanceof File&&isThumbnail(file.type)) keep(sentImageName(sendKey,at),URL.createObjectURL(file)); });
}
/** The address this tab draws a file's image from, when it holds the image. */
export const sentImage=(file:MessageFile)=>kept.get(file.own??file.key??'');
/** The stored message `stored` is the one sent with `sent`: its images are drawn from the same copies. */
export function handImagesOver(sent:readonly MessageFile[]=[],stored:readonly MessageFile[]=[]) {
 const own=sent.flatMap(file=>sentImage(file)??[]); const images=stored.flatMap(file=>file.image&&file.key?[file.key]:[]);
 if(own.length===images.length) images.forEach((key,at)=>keep(key,own[at]));
}
