import type { AnswerWith } from '@/lib/conversations';
import { hasThing, type BoardCarried } from '@/lib/carried-boards.mjs';
import type { LiveSettled } from '@/lib/conversation-live.mjs';
import { keepSentImages, sentImageName } from '@/lib/sent-images';
import { carryOf } from '@/app/conversation/carried';
import type { LinkedChat } from '@/app/conversation/linked-chat';
import { postMessageAnswer, postMessageWithFilesAnswer } from '@/app/conversation-composer';
import { partsGiven, stagesOf } from '@/app/conversation/staged-parts';
import type { LivePart } from '@/lib/conversation-live.mjs';

/** What the message box sends beside its words. */
export type Attached={files:File[],links:string[],chats:LinkedChat[],carries:readonly BoardCarried[]};
const answerKey=(question:string)=>`answer:${question}`;

/** Answers the question a Turn waits on with the message box's words and what was attached to them (#5400). Of a question of several
 * parts, the words and what is attached go to each part its card leaves open, beside what was chosen for the others (#5251). A refusal
 * is told, and nothing has gone anywhere: the message stays in the box. The images are drawn from this tab's own copies. */
export async function sendAnswer(to:{company:string,conversation:string,run:string,question:string,parts?:readonly LivePart[]},text:string,attached?:Attached):Promise<{failure:string}|{settled:LiveSettled|null}> {
 const {parts:asked,...at}=to; const files=attached?.files??[];
 // A quote travels in the words, and the board beside the chat is read with something put from it: neither makes an answer of files.
 if(attached&&!files.length&&!attached.links.length&&!attached.chats.length&&!hasThing(attached.carries)) attached=undefined;
 const box=attached?{box:true}:{text};
 const parts=asked&&partsGiven(stagesOf(to.question),asked).map(each=>each??box);
 const fields={...at,intent:'answer',...(parts?{parts:files.length?JSON.stringify(parts):parts}:{}),...(!parts||attached?{text}:{}),
  ...(attached?.links.length?{links:attached.links}:{}),...(attached?.chats.length?{chats:attached.chats.map(chat=>chat.id)}:{}),...(attached?carryOf(attached.carries):{})};
 const {failure,answer}=files.length?await postMessageWithFilesAnswer(fields,files):await postMessageAnswer(fields);
 if(failure) return {failure};
 keepSentImages(answerKey(to.question),files);
 const given=answer as {answer?:string|string[]|(string|string[]|null)[],with?:(AnswerWith|null)[]}|null;
 if(given?.answer===undefined||asked&&!Array.isArray(given.answer)) return {settled:null};
 const went=given.with?{with:given.with}:{};
 return {settled:asked?{kind:'question',id:to.question,answers:given.answer as (string|string[]|null)[],...went}:{kind:'question',id:to.question,answer:given.answer as string|string[],...went}};
}

/** What went with an answer just given, its images from this tab's own copies where it holds them. */
export const withOwnImages=(question:string,went:AnswerWith):AnswerWith=>went.files?{...went,files:went.files.map((file,at)=>file.link||file.linked?file:{...file,own:sentImageName(answerKey(question),at)})}:went;
