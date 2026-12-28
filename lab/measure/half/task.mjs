import { door } from '../walk.mjs';
import { agent } from './setup.mjs';
const body='Hw: the text for the loyalty card at the counter.\n\n'+Array.from({length:8},(_,n)=>`${n+1}. Ten stamps, one free cup; say when a stamp is given and what the free cup can be. Keep it to the size of the card.`).join('\n');
export async function reviewTask(title, who='Web Editor') { const a=agent(who);
 return door(`const k=fake.settings.kanban, id=k.task({title:${JSON.stringify(title)},status:'running',assignee:${JSON.stringify(a.profile)},body:${JSON.stringify(body)}}).id; k.run(id,{profile:${JSON.stringify(a.profile)}}); k.comment(id,'Jonah Reed','Please keep the second side empty for the stamps.'); k.requestReview(id,'The card text is ready: two sides, the offer on the front, ten stamp places on the back. Read the front line, it is the one that changed.'); return id;`); }
export async function blockedTask(title, who='Web Editor') { const a=agent(who);
 return door(`const k=fake.settings.kanban, id=k.task({title:${JSON.stringify(title)},status:'running',assignee:${JSON.stringify(a.profile)},body:'Hw: the price list for the counter.'}).id; k.run(id,{profile:${JSON.stringify(a.profile)}}); k.block(id,{reason:'Hw question: does the flat white stay at 3.80 in January, or does it go to 4.00?',kind:'needs_input'}); return id;`); }
export async function plainTask(title, status, who='Web Editor') { const a=agent(who);
 return door(`const k=fake.settings.kanban; return k.task({title:${JSON.stringify(title)},status:${JSON.stringify(status)},assignee:${JSON.stringify(a.profile)},body:'Hw: move me.'}).id;`); }
export const removeTasks=match=>door(`const k=fake.settings.kanban; let n=0; for(let i=k.tasks.length-1;i>=0;i--) if(k.tasks[i].title.startsWith(${JSON.stringify(match)})) { k.tasks.splice(i,1); n++; } return n;`);
