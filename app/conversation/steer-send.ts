import type { Carried as BoardCarried } from '@/lib/carried-boards.mjs';
import { keepSentImages, steerKey } from '@/lib/sent-images';
import { carryOf } from '@/app/conversation/carried';
import { postMessageAnswer, postMessageWithFilesAnswer } from '@/app/conversation-composer';

type Said=Awaited<ReturnType<typeof postMessageAnswer>>;
const tries=3, firstWait=1000;
/** Sends a page's steers (#4235), each under one key for the same words into the same Turn until an answer comes: asked again
 * after a lost answer, here or by the person's own press, the server answers with the steer it already took, so the Agent is
 * never given the words twice. `named`: the key the words already have (a queued message's). `files` (#5168) go with the words,
 * and the same words with other files, or beside another board (`carries`, #5173), are another steer; the images taken are drawn from this tab's own copies. */
export function steerSender() {
 let held:{text:string,run:string,files:readonly File[],carries:string,key:string}|null=null;
 return async(steer:{company:string,conversation:string,run:string,text:string},named?:string,files:File[]=[],carries:readonly BoardCarried[]=[]):Promise<Pick<Said,'failure'|'answer'>>=>{
  const put=JSON.stringify(carryOf(carries));
  const key=named??(held?.text===steer.text&&held.run===steer.run&&held.files.length===files.length&&files.every((file,at)=>held!.files[at]===file)&&held.carries===put?held.key:crypto.randomUUID());
  if(!named) held={text:steer.text,run:steer.run,files,carries:put,key};
  const fields={...steer,intent:'steer',sendKey:key,...carryOf(carries)};
  for(let tried=1;;tried++) {
   const said=files.length?await postMessageWithFilesAnswer(fields,files):await postMessageAnswer(fields);
   if(!said.lost) {
    if(!named) held=null;
    const taken=(said.answer as {steered?:unknown}|null)?.steered; if(typeof taken==='string') keepSentImages(steerKey(taken),files);
    return said;
   }
   if(tried>=tries) return {failure:'steerMaybeSent',answer:null};
   await new Promise(resolve=>setTimeout(resolve,firstWait*2**(tried-1)));
  }
 };
}
