import { colors } from '@/lib/whiteboards/colors.mjs';
import { say, type Say } from '../../words';
import { chosenOf, onMap, type Action, type PanelProps } from '../action';
import { useMap } from '../use-map';

/** The colour of a branch, a thing or several: one of the board's, or the one it had before anyone chose. */
function Colors({ map, close }: PanelProps) {
 const node = useMap(chosenOf); const branch = useMap(onMap); if (!node && branch) return null;
 const own = node?.thing.data.color ?? null; const pick = (color: string | null) => { map.color(color); close(); };
 return <div className="wb-colors" role="group" aria-label={say('color')}>
  <button type="button" className="wb-color wb-color--none" aria-pressed={own === null} onClick={() => pick(null)}>{say(branch ? 'colorOfBranch' : 'colorNone')}</button>
  {colors.map(color => <button key={color} type="button" className="wb-color" data-color={color} aria-pressed={own === color} aria-label={say(`color_${color}` as Parameters<Say>[0])} title={say(`color_${color}` as Parameters<Say>[0])} onClick={() => pick(color)} />)}
 </div>;
}

export const color: Action = {
 key: 'color', label: (_, words) => words('color'), off: view => !view.picked.size || chosenOf(view)?.thing.kind === 'image', Panel: Colors,
 icon: view => <span className="wb-swatch" data-color={chosenOf(view)?.color ?? undefined} />,
};
