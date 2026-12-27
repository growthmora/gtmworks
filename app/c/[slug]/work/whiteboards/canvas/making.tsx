import { useEffect, useState } from 'react';
import { useReads } from '@/app/settled';
import { toast } from '@/app/toast';
import { boardQuery, useBoardChoice, type BoardLine } from '@/app/board-read';
import { later } from '@/lib/later';
import { joinCard, joinTask } from '@/lib/whiteboards/joins.mjs';
import { taskWords } from '@/lib/whiteboards/task-words.mjs';
import { backTo, say } from '../words';
import { useBoard, useBoardMap, useMap } from './use-map';

const NewTask = later(() => import('@/app/c/[slug]/[[...section]]/new-card'), file => file.default);
const BranchTasks = later(() => import('./tasks-window'), file => file.BranchTasks);
const NewPlanCard = later(() => import('./plan-card'), file => file.NewPlanCard);

/** The window that makes a Task or a Plan card of a node (#5053): the form each is made with, filled with the node's words and a
 * link back to the board. Nothing is made before its own button is pressed, and the node then keeps what it was joined to. */
export function Making() {
 const map = useBoardMap(); const { company, slug, person } = useBoard(); const making = useMap(view => view.making); const branch = useMap(view => view.branch);
 if (branch) return <BranchTasks chosen={branch} close={() => { map.branch(null); map.focus(); }} />;
 if (!making) return null;
 const { state, kids } = map.get(); const data = state.things.get(making.node)?.data ?? {}; const board = state.board.id;
 const words = { title: String(data.title ?? '').slice(0, 500), description: making.kind === 'task' ? taskWords({ state, kids }, making.node, { back: backTo(slug, board) }) : [data.note, backTo(slug, board)].filter(Boolean).join('\n\n'), place: `whiteboard:${board}:${making.node}`, node: { whiteboard: board, id: making.node } };
 // Asked for beside the map, the keyboard goes back there.
 const close = () => { map.make(null); if (map.get().opened === making.node) map.open(making.node); else map.focus(); }; const joined = (join: string | null) => { if (join) { map.joinWork(making.node, join); toast(say('nowJoined')); } };
 return making.kind === 'task' ? <Task company={company} person={person} start={words} close={close} joined={joined} />
  : <NewPlanCard slug={slug} person={person} start={words} close={close} made={id => joined(joinCard(id))} />;
}

type Start = { title: string, description: string, place: string, node: { whiteboard: string, id: string } };
/** The Kanban board's own form, for the board this browser has chosen, with that board's Tasks and the Company's Business lines. */
function Task({ company, person, start, close, joined }: { company: string, person: string, start: Start, close: () => void, joined: (join: string | null) => void }) {
 const board = useBoardChoice(company); const [reads] = useReads(); const [on, setOn] = useState<{ lines: BoardLine[], tasks: { id: string, title: string }[] }>({ lines: [], tasks: [] });
 useEffect(() => reads.ask(signal => fetch(`/api/board?company=${encodeURIComponent(company)}&${boardQuery(company)}`, { cache: 'no-store', signal }).then(async response => response.ok ? await response.json() as { lines?: BoardLine[], cards?: { id: string, title: string }[] } : null),
  read => setOn({ lines: read.lines ?? [], tasks: (read.cards ?? []).map(({ id, title }) => ({ id, title })) })), [company, board, reads]);
 // A Task the same key had already made is the node's too.
 return <NewTask company={company} person={person} start={start} lines={on.lines} tasks={on.tasks} onClose={close} onMade={({ made }) => joined(joinTask(board, made))} onOpen={made => joined(joinTask(board, made))} />;
}
