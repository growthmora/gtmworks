// "T" opens New task (#4908; Hermes Desktop's kanban.newTask), for a person who may write: on the Kanban board over the board
// itself, on any other page of the shell at the form's own address. It is read by the key's place and waits while the person
// types or a layer is open, as "N" does for a new chat (lib/composer-focus.ts). The Plan board has keys of its own, and on a page
// that holds a chat, Lead's dock included, every letter is the message's: its box can lose the focus for a moment while it is
// drawn again, and a "t" typed then would take the person and their words away.
import { atRest } from './composer-focus';

const ownLetters=/^\/c\/[^/]+\/(plan|chat|conversations|team)(\/|$)/;
export const startsNewTask=(event:KeyboardEvent)=>event.code==='KeyT'&&!event.shiftKey&&atRest(event)&&!ownLetters.test(location.pathname);
const boards=new Set<()=>void>();
/** The board on the page takes the key while it is drawn. */
export const onNewTask=(open:()=>void)=>{ boards.add(open); return ()=>{ boards.delete(open); }; };
/** Whether a board on the page opened its form. */
export const askNewTask=()=>{ boards.forEach(open=>open()); return boards.size>0; };
