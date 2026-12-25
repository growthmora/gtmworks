import { takeUp, type Action } from '../action';
import { pickImages } from '../images';
import { Icon } from '../line-icon';

export const image: Action = {
 key: 'image', label: (_, say) => say('kind_image'), run: (map, keyboard, at) => { if (keyboard) pickImages(map, at); else takeUp(map, false, 'image'); }, pressed: ({ tool }) => tool?.is === 'put' && tool.kind === 'image',
 icon: () => <Icon><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4" /></Icon>,
};
