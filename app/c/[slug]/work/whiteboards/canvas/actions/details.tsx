import { useState, type FormEvent } from 'react';
import { linkOf } from '@/lib/whiteboards/clean.mjs';
import { write } from '@/lib/whiteboards/acts.mjs';
import { say } from '../../words';
import { chosenOf, onMap, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';
import { useMap } from '../use-map';

/** A node's longer note and its link: written here, read here by a person who may not change the board. */
function Details({ map, close }: PanelProps) {
 const node = useMap(chosenOf); const edits = useMap(view => view.state.board.edits);
 const [note, setNote] = useState<string>(node?.thing.data.note ?? ''); const [link, setLink] = useState<string>(node?.thing.data.link ?? ''); const [wrong, setWrong] = useState(false);
 if (!node) return null;
 const { note: kept, link: goes } = node.thing.data;
 if (!edits) return <div className="wb-form">{kept && <p className="wb-note" dir="auto">{kept}</p>}{goes && <a className="wb-open" href={goes} target="_blank" rel="noreferrer noopener" dir="ltr">{goes}</a>}</div>;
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
  <div className="wb-form__acts">{goes && <a className="btn btn--secondary" href={goes} target="_blank" rel="noreferrer noopener">{say('openLink')}</a>}<button className="btn btn--primary" type="submit">{say('save')}</button></div>
 </form>;
}

const holds = (view: Parameters<NonNullable<Action['off']>>[0]) => { const data = chosenOf(view)?.thing.data; return Boolean(data?.note || data?.link); };
export const details: Action = {
 key: 'details', label: (view, words) => words(view.state.board.edits ? 'noteAndLink' : 'readNote'), shown: onMap, off: view => !view.chosen || !view.state.board.edits && !holds(view), Panel: Details,
 icon: () => <Icon><path d="M5 6.5h14M5 11h14M5 15.5h6" /><path d="M14.5 18.5l4-4M15 14.5h3.5V18" /></Icon>,
};
