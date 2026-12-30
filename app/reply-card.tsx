// A card the Engine's live turn makes: a question (#138) is answered in the card itself (`answer`; app/question-card.tsx),
// and a request to allow an action (#163) is decided there with the choices this person may send (`decide`, `may`;
// app/permission-card.tsx). gtmworks's own cards are gone (#1059): no reply carries one. The main Agent's question draws
// the reference's chip card (`chips`, #143); any other Agent's draws the lettered one.
import { QuestionCard, type AnswerQuestion } from '@/app/question-card';
import type { DrawWith } from '@/app/conversation/answer-with';
import { PermissionCard, type DecidePermission } from '@/app/permission-card';
import { offeredChoices, type PermissionChoice, type ReplyCard as Card } from '@/lib/conversations';

export function ReplyCard({card,fresh,answer,chips=false,decide,may=[],drawWith}:{card:Card,fresh:boolean,answer?:AnswerQuestion,chips?:boolean,decide?:DecidePermission,may?:PermissionChoice[],drawWith?:DrawWith}) {
 switch(card.kind) {
  case 'question': return <QuestionCard card={card} fresh={fresh} answer={answer} chips={chips} drawWith={drawWith}/>;
  case 'permission': return <PermissionCard card={card} fresh={fresh} offered={offeredChoices(card,may)} decide={decide}/>;
  default: { const unknown:never=card; return unknown; }
 }
}
