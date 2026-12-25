import { colors } from '@/lib/whiteboards/colors.mjs';
import { write } from '@/lib/whiteboards/acts.mjs';
import { say, type Say } from '../../words';
import { chosenOf, type Action, type PanelProps } from '../action';
import { useMap } from '../use-map';

/** The branch's colour: one of the board's, or the one it had before anyone chose. */
function Colors({ map, close }: PanelProps) {
 const node = useMap(chosenOf); if (!node) return null;
 const own = node.thing.data.color ?? null; const pick = (color: string | null) => { if (color !== own) map.act(write(node.id, { color })); close(); };
 return <div className="wb-colors" role="group" aria-label={say('color')}>
  <button type="button" className="wb-color wb-color--none" aria-pressed={own === null} onClick={() => pick(null)}>{say('colorOfBranch')}</button>
  {colors.map(color => <button key={color} type="button" className="wb-color" data-color={color} aria-pressed={own === color} aria-label={say(`color_${color}` as Parameters<Say>[0])} title={say(`color_${color}` as Parameters<Say>[0])} onClick={() => pick(color)} />)}
 </div>;
}

export const color: Action = {
 key: 'color', label: (_, words) => words('color'), off: view => !view.chosen, Panel: Colors,
 icon: view => <span className="wb-swatch" data-color={chosenOf(view)?.color ?? undefined} />,
};
