import { postMessageAnswer } from '@/app/conversation-composer';

type Said=Awaited<ReturnType<typeof postMessageAnswer>>;
const tries=3, firstWait=1000;
/** Sends a page's steers (#4235), each under one key for the same words into the same Turn until an answer comes: asked again
 * after a lost answer, here or by the person's own press, the server answers with the steer it already took, so the Agent is
 * never given the words twice. `named`: the key the words already have (a queued message's). */
export function steerSender() {
 let held:{text:string,run:string,key:string}|null=null;
 return async(steer:{company:string,conversation:string,run:string,text:string},named?:string):Promise<Pick<Said,'failure'|'answer'>>=>{
  const key=named??(held?.text===steer.text&&held.run===steer.run?held.key:crypto.randomUUID());
  if(!named) held={text:steer.text,run:steer.run,key};
  for(let tried=1;;tried++) {
   const said=await postMessageAnswer({...steer,intent:'steer',sendKey:key});
   if(!said.lost) { if(!named) held=null; return said; }
   if(tried>=tries) return {failure:'steerMaybeSent',answer:null};
   await new Promise(resolve=>setTimeout(resolve,firstWait*2**(tried-1)));
  }
 };
}
