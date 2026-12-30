import { useEffect, useRef } from 'react';
import { say } from '../words';
import { useBoardMap, useMap } from './use-map';

/** What becomes of several pasted lines (#5052): a note for each, or one for all of them. */
export function Offer() {
 const map = useBoardMap(); const offer = useMap(view => view.offer); const first = useRef<HTMLButtonElement>(null);
 useEffect(() => { if (offer) first.current?.focus(); }, [offer]);
 if (!offer) return null;
 const take = (how: 'each' | 'one' | null) => { map.takeOffer(how); map.focus(); };
 return <div className="wb-bar wb-offer" role="dialog" aria-label={say('pastedLines', offer.lines.length)} onKeyDown={event => { if (event.key === 'Escape') take(null); }}>
  <span>{say('pastedLines', offer.lines.length)}</span><button ref={first} type="button" className="wb-btn" data-strong onClick={() => take('each')}>{say('noteEach')}</button><button type="button" className="wb-btn" onClick={() => take('one')}>{say('noteOne')}</button><button type="button" className="wb-btn" onClick={() => take(null)}>{say('cancel')}</button>
 </div>;
}
