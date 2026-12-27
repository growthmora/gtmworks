import { answerAlone } from '../attachments.mjs';
import type { AnswerWith, ConversationMessage, MessageFile } from '../conversations';
import { answersGiven, answerTexts, type AskedQuestion } from '../conversation-questions';
import type { SessionMessage } from '../engine.mjs';
import { messageParts, sentFiles, textOf, type Reader } from './parts';

// An answer sent from the message box with something attached (#5400), read back from the Engine's session: the Engine keeps the words
// the Agent was given, which name each file as a steer's do (lib/conversation-steer.ts answerConversationTurn), so they are read by the one
// reader of a person's message. A pick is one of the question's own choices and is left as it is.

const read=(text:string,{profile,images}:Reader)=>messageParts({role:'user',content:text} as SessionMessage,profile,images);

/** The images the answers in a question tool's result carry, in order, one given to several parts once: the n-th is the file `a<row>-<n>`. */
export const answerImages=(result:SessionMessage|undefined,reader:Reader)=>[...new Set(answersGiven(result?.content).flatMap(answer=>answerTexts(answer).flatMap(text=>read(text,reader).images)))];

/** An answered question as its person wrote the answer, with what went with it. `result`: the row that holds the answer; `id`: the number
 * its files are known by. */
export function answerDrawn(asked:AskedQuestion,result:SessionMessage|undefined,id:number,reader:Reader):AskedQuestion&{with?:AnswerWith} {
 if(asked.state!=='answered') return asked;
 const all=answerImages(result,reader);
 const files:MessageFile[]=[]; const carries:NonNullable<AnswerWith['carries']>=[];
 const words=(text:string)=>{
  if(asked.choices.some(choice=>choice.trim()===text.trim())) return text;
  const parts=read(text,reader);
  files.push(...sentFiles(parts,n=>`a${id}-${all.indexOf(parts.images[n])}`).map(file=>({...file,id:files.length+file.id}))); carries.push(...parts.carries??[]);
  return parts.body===answerAlone&&(parts.images.length||parts.refs.length||parts.carries)?'':parts.body;
 };
 const answer=Array.isArray(asked.answer)?asked.answer.map(words):words(asked.answer);
 return {...asked,answer,...(files.length||carries.length?{with:{...(files.length?{files}:{}),...(carries.length?{carries}:{})}}:{})};
}

/** The files that went with the answers a message's cards show. */
export const answerFiles=(message:Pick<ConversationMessage,'cards'>):MessageFile[]=>(message.cards??[]).flatMap(({kind,...rest})=>{
 const card=kind==='reply'&&'card' in rest?rest.card:null;
 return card?.kind==='question'&&card.state==='answered'?card.with?.files??[]:[];
});
/** A message with the files of its answers changed. */
export const withAnswerFiles=<Message extends Pick<ConversationMessage,'cards'>>(message:Message,change:(file:MessageFile)=>MessageFile):Message=>!answerFiles(message).length?message:{...message,cards:message.cards!.map(each=>
 each.kind==='reply'&&each.card.kind==='question'&&each.card.state==='answered'&&each.card.with?.files?{...each,card:{...each.card,with:{...each.card.with,files:each.card.with.files.map(change)}}}:each)};

/** Whether a row is an answer whose words may name an image. */
export const answerRow=(row:SessionMessage|undefined)=>row?.role==='tool'&&textOf(row.content).includes('"user_response"');
