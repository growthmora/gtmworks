import { useEffect, useState, type FormEvent } from 'react';
import { AgentFace } from '@/components/agent-face';
import { inTree } from '@/lib/whiteboards/kinds.mjs';
import { linkOf } from '@/lib/whiteboards/clean.mjs';
import { write } from '@/lib/whiteboards/acts.mjs';
import { say } from '../../words';
import { chosenOf, onMap, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';
import { useMap } from '../use-map';

/** The Agent that put a thing on the board (#5051), by the name the reader sees it under. */
function AddedBy({ agent }: { agent: string }) {
 const name = useMap(view => view.state.board.agents?.[agent]);
 return <p className="wb-added">{name && <AgentFace agent={agent} size={24} />}<span>{say('addedBy', `\u2068${name ?? say('anAgent')}\u2069`)}</span></p>;
}
/** A node's longer note and its link: written here, read here by a person who may not change the board. */
function Details({ map, close }: PanelProps) {
 const node = useMap(chosenOf); const edits = useMap(view => view.state.board.edits);
 const [note, setNote] = useState<string>(node?.thing.data.note ?? ''); const [link, setLink] = useState<string>(node?.thing.data.link ?? ''); const [wrong, setWrong] = useState(false);
 // While it is open an Agent leaves the node alone, as it does one whose title is being written (#5051).
 const writes = node && edits && inTree(node.thing) ? node.id : null; useEffect(() => { map.noting(writes); return () => map.noting(null); }, [map, writes]);
 if (!node) return null;
 const { note: kept, link: goes } = node.thing.data; const by = node.thing.agent && <AddedBy agent={node.thing.agent} />;
 if (!edits || !inTree(node.thing)) return <div className="wb-form">{by}{kept && <p className="wb-note" dir="auto">{kept}</p>}{goes && <a className="wb-open" href={goes} target="_blank" rel="noreferrer noopener" dir="ltr">{goes}</a>}</div>;
 const save = (event: FormEvent) => {
  event.preventDefault(); const clean = link.trim() ? linkOf(link) : null;
  if (link.trim() && !clean) { setWrong(true); return; }
  const next = note.trim() ? note : null; const data = { ...next !== (kept ?? null) ? { note: next } : {}, ...clean !== (goes ?? null) ? { link: clean } : {} };
  if (Object.keys(data).length) map.act(write(node.id, data));
  close();
 };
 return <form className="wb-form" onSubmit={save}>
  <label className="wb-field"><span>{say('note')}</span><textarea dir="auto" rows={5} maxLength={10000} value={note} onChange={event => setNote(event.target.value)} /></label>
  <label className="wb-field"><span>{say('link')}</span><input dir="ltr" inputMode="url" autoComplete="off" spellCheck={false} value={link} aria-invalid={wrong || undefined} aria-describedby={wrong ? 'wb-link-wrong' : undefined} placeholder={say('linkPlaceholder')} onChange={event => { setLink(event.target.value); setWrong(false); }} /></label>
  {wrong && <p className="wb-wrong" id="wb-link-wrong" role="alert">{say('linkWrong')}</p>}
  {by}
  <div className="wb-form__acts">{goes && <a className="btn btn--secondary" href={goes} target="_blank" rel="noreferrer noopener">{say('openLink')}</a>}<button className="btn btn--primary" type="submit">{say('save')}</button></div>
 </form>;
}

const holds = (view: Parameters<NonNullable<Action['off']>>[0]) => { const data = chosenOf(view)?.thing.data; return Boolean(data?.note || data?.link || chosenOf(view)?.thing.agent); };
export const details: Action = {
 key: 'details', label: (view, words) => words(!onMap(view) ? 'aboutThing' : view.state.board.edits ? 'noteAndLink' : 'readNote'), shown: view => onMap(view) || holds(view), off: view => !view.chosen || !view.state.board.edits && !holds(view), Panel: Details,
 icon: () => <Icon><path d="M5 6.5h14M5 11h14M5 15.5h6" /><path d="M14.5 18.5l4-4M15 14.5h3.5V18" /></Icon>,
};
