import { useState } from 'react';
import { directionOf } from '@/lib/bidi';
import { toast } from '@/app/toast';
import { say } from '../../words';
import type { Action, PanelProps } from '../action';
import { Icon } from '../line-icon';
import { savePicture } from '../picture';
import { useMap } from '../use-map';

/** The board as a picture (#5052): all of it, or one frame. A board too large for one says so, and its frames are here to save. */
function Picture({ map, close }: PanelProps) {
 const nodes = useMap(view => view.nodes); const [large, setLarge] = useState(false); const [busy, setBusy] = useState(false); const frames = [...nodes.values()].filter(node => node.thing.kind === 'frame').sort((a, b) => a.y - b.y || a.x - b.x);
 const save = async (frame?: string) => { setBusy(true); const how = await savePicture(map, frame); setBusy(false); if (how === 'large') { setLarge(true); return; } if (how !== 'saved') toast(say(how === 'empty' ? 'nothingToSave' : 'pictureFailed'), { icon: 'x' }); close(); };
 return <div className="wb-choices" role="group" aria-label={say('picture')}>
  <button type="button" className="wb-choice" disabled={busy} onClick={() => void save()}><span>{say('wholeBoard')}<small>{say(busy ? 'pictureMaking' : 'pictureNote')}</small></span></button>
  {large && <p className="wb-hint wb-worked" role="alert">{say(frames.length ? 'pictureLarge' : 'pictureLargeNoFrames')}</p>}
  <div className="wb-frames">{frames.map(({ id, thing }) => { const title = String(thing.data.title ?? '') || say('untitledFrame'); return <button key={id} type="button" className="wb-choice" disabled={busy} dir={directionOf(title, 'ltr')} onClick={() => void save(id)}>{title}</button>; })}</div>
 </div>;
}

export const picture: Action = {
 key: 'picture', barOnly: true, label: (_, words) => words('picture'), shown: () => true, Panel: Picture,
 icon: () => <Icon><path d="M12 4v10.5M8 11l4 4 4-4" /><path d="M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3" /></Icon>,
};
