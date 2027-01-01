import type { Press, Pressed } from '@/lib/engine/figures.mjs';
import { browserZone } from '@/lib/time-zone.mjs';
import { toast } from '@/app/toast';
import { ask } from './app-read';
import { say } from './saved-words';

/** An Administrator's press, told to the Engine: whether it was kept. One that was not says why and the page is read again. */
export async function press(company:string,act:Press):Promise<Pressed> {
 return await ask<Pressed>('/api/numbers/figures',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,...act,tz:browserZone()})})??{state:'unread'};
}
/** What a press came to, said at the foot of the page. */
export const told=(said:Pressed)=>{ toast(say(said.state==='saved'?'numbersSavedPressed':said.state==='changed'||said.state==='refused'?'numbersSavedChanged':'numbersSavedUnsaved'),said.state==='saved'?{icon:'check'}:{icon:'x'}); };
