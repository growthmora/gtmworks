import { useState } from 'react';
import Link from '@/lib/link';
import { directionOf } from '@/lib/bidi';
import { say } from '../words';
import { Icon } from './line-icon';
import { useTabName } from '@/app/tab-name';
import { useBoardMap, useMap } from './use-map';

/** The board's name, written over in place, whose it is, and whether what was done on it is saved. */
export function Title({ back }: { back: string | null }) {
 const map = useBoardMap(); const board = useMap(view => view.state.board); const topic = useMap(view => view.state.things.get(view.state.board.root)?.data.title as string | undefined); const saving = useMap(view => view.saving);
 const [writing, setWriting] = useState<string | null>(null); const name = board.title ?? topic ?? say('untitled');
 // The browser tab names the whiteboard on its own page (#5418); one opened beside a chat (no way back) leaves the chat's.
 useTabName(back === null ? undefined : name);
 const save = () => { if (writing === null) return; const title = writing.trim() || null; setWriting(null); if (title !== board.title && !(title === name && !board.title)) map.act([{ op: 'board', set: { title } }]); };
 return <div className="wb-bar wb-name">
  {back !== null && <Link className="wb-btn" href={back} aria-label={say('allBoards')} title={say('allBoards')}><Icon><path d="M15 6l-6 6 6 6" /></Icon></Link>}
  {writing === null ? <h2 className="wb-name__title">{board.edits ? <button type="button" dir={directionOf(name, 'ltr')} title={say('rename')} onClick={() => setWriting(name)}><span className="sr-only">{say('rename')}: </span>{name}</button> : <span dir={directionOf(name, 'ltr')}>{name}</span>}</h2>
   : <input className="wb-name__field" autoFocus dir="auto" maxLength={200} value={writing} aria-label={say('boardName')} onFocus={event => event.target.select()} onChange={event => setWriting(event.target.value)} onBlur={save}
    onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); save(); map.focus(); } else if (event.key === 'Escape') { setWriting(null); map.focus(); } }} />}
  <span className="wb-state" role="status" data-saving={saving}>{board.archived ? say('archivedBoard') : board.edits ? <><i aria-hidden="true" /><span>{say(saving)}</span></> : say('readOnly')}</span>
  {!board.mine && board.maker && <span className="wb-by"><bdi>{say('sharedBy', board.maker)}</bdi></span>}
 </div>;
}
