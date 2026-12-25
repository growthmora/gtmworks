import { AgentFace } from '@/components/agent-face';
import { say } from '../../words';
import { chosenOf, onMap, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';
import { useMap } from '../use-map';

/** The Agent that put a thing on the board (#5051), by the name the reader sees it under. */
export function AddedBy({ agent }: { agent: string }) {
 const name = useMap(view => view.state.board.agents?.[agent]);
 return <p className="wb-added">{name && <AgentFace agent={agent} size={24} />}<span>{say('addedBy', `\u2068${name ?? say('anAgent')}\u2069`)}</span></p>;
}
const agentOf = (view: Parameters<NonNullable<Action['off']>>[0]) => chosenOf(view)?.thing.agent;
function About(_: PanelProps) { const agent = useMap(agentOf); return agent ? <div className="wb-form"><AddedBy agent={agent} /></div> : null; }

/** Who added a thing placed anywhere; a node says it where its details are (../node-panel.tsx). */
export const about: Action = {
 key: 'about', label: (_, words) => words('aboutThing'), shown: view => !onMap(view) && Boolean(agentOf(view)), Panel: About,
 icon: () => <Icon><circle cx="12" cy="8.5" r="3.5" /><path d="M5.5 19c.8-3.2 3.3-5 6.5-5s5.7 1.8 6.5 5" /></Icon>,
};
