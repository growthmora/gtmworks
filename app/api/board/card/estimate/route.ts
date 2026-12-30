import { NextRequest } from 'next/server';
import { routePermission } from '@/lib/route-permissions.mjs';
import { estimateCard } from '@/lib/company-card-recovery.mjs';
import { refusals, reply, writing } from '../../guard';

// A rough guess of a Task's work (#4908): the Engine's auxiliary model reads the title and description, of a Task (`card`)
// or of the New task form (`title`, `description`), and answers the tokens, the size and one line of why. Asked only by a
// press, since it costs a model's answer; an Owner, a Manager or a Contributor. A model that gave no guess is `declined`,
// without the Engine's reason. Nothing is written.
const file='app/api/board/card/estimate/route.ts';

export async function POST(request:NextRequest) {
 try {
  const who=await writing(request,({db,company,person})=>routePermission(db,file,'POST',company,person),{raw:130000,error:'cardInvalid'}); if('answer' in who) return who.answer;
  const {card,title,description}=who.sent;
  const guessed=await estimateCard(who.db,{company:who.company,person:who.person,card,title,description,board:who.board});
  if(guessed.state==='estimated') return reply({tokens:guessed.tokens,size:guessed.size,why:guessed.why});
  if(guessed.state==='declined') return reply({declined:true});
  const [error,status]=refusals[guessed.state]; return reply({error},status);
 } catch { return reply({error:'boardFailed'},500); }
}
