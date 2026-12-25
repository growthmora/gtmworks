import { useState } from 'react';
import { AgentFace } from '@/components/agent-face';
import { toast } from '@/app/toast';
import type { Deed } from '@/lib/whiteboards/undo.mjs';
import { counted, say } from '../words';
import { Icon } from './line-icon';
import { useBoardMap, useMap } from './use-map';

const day = 24 * 60 * 60 * 1000;
/** The Agent at work on the board, for everyone who has it open (#5051); and, once it is done, one press that takes back
 * everything it did in that turn, for who may change the board. What someone changed since stays, and the board says so. */
export function AgentHere() {
 const map = useBoardMap(); const board = useMap(view => view.state.board); const working = useMap(view => view.working); const [seen] = useState(() => Date.now()); const [past, setPast] = useState<string | null>(null); const [busy, setBusy] = useState(false);
 const name = (agent: string | null | undefined) => `\u2068${agent && board.agents?.[agent] || say('anAgent')}\u2069`; const { drew } = board;
 if (working.length) return <div className="wb-bar wb-agent" role="status">{working.map(agent => <AgentFace key={agent} agent={agent} size={24} state="working" />)}<span>{working.map(agent => say('agentWorking', name(agent))).join(' ')}</span></div>;
 // An Agent's archiving is among what is taken back.
 if (!drew || !board.edits && !(drew.archived && board.restores) || past === drew.turn || seen - Date.parse(drew.at) > day) return null;
 const undo = async () => {
  setBusy(true); const at = `/api/whiteboards/${board.id}/turn`;
  const deeds = await fetch(`${at}?company=${board.company}&turn=${encodeURIComponent(drew.turn)}`, { cache: 'no-store' }).then(async response => response.ok ? (await response.json() as { deeds: Deed[] }).deeds : null, () => null);
  setBusy(false); if (!deeds || deeds.some(deed => deed.archived) && map.get().state.board.restores && !await map.whole('restore')) { toast(say('failed'), { icon: 'x' }); return; }
  const stay = map.undoTurn(deeds); setPast(drew.turn); map.focus();
  toast(stay ? counted('undoneSomeOne', 'undoneSomeMany', stay) : say('undoneAgent')); await map.flush();
  void fetch(at, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ company: board.company, turn: drew.turn }) }).catch(() => {});
 };
 return <div className="wb-bar wb-agent" role="group" aria-label={say('agentDrew', name(drew.agent))}>{drew.agent && <AgentFace agent={drew.agent} size={24} />}
  <button type="button" className="wb-btn" data-words disabled={busy} onClick={() => void undo()}><span>{say('undoAgent', name(drew.agent))}</span></button>
  <button type="button" className="wb-btn" aria-label={say('dismiss')} title={say('dismiss')} onClick={() => { setPast(drew.turn); map.focus(); }}><Icon><path d="M7 7l10 10M17 7L7 17" /></Icon></button></div>;
}
