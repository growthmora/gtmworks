import { say } from '../../words';
import { thingsOnly, type Action, type PanelProps } from '../action';
import { Icon } from '../line-icon';

/** Over everything else on the board, or under it. */
function Order({ map, close }: PanelProps) {
 const pick = (way: 'front' | 'back') => { map.raise(way); close(); };
 return <div className="wb-choices" role="group" aria-label={say('order')}><button type="button" className="wb-choice" onClick={() => pick('front')}>{say('toFront')}</button><button type="button" className="wb-choice" onClick={() => pick('back')}>{say('toBack')}</button></div>;
}

export const order: Action = {
 key: 'order', label: (_, words) => words('order'), shown: thingsOnly, Panel: Order,
 icon: () => <Icon><path d="M12 4l8 4.5-8 4.5-8-4.5z" /><path d="M4 12.5L12 17l8-4.5M4 16.5L12 21l8-4.5" /></Icon>,
};
