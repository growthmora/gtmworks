import { say } from '../../words';
import type { Action, PanelProps } from '../action';
import { Icon } from '../line-icon';
import { useMap } from '../use-map';

const alone = <Icon><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></Icon>;
const together = <Icon><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.4a3.5 3.5 0 0 1 0 6.2M18.5 14.6a6.5 6.5 0 0 1 3 5.4" /></Icon>;

/** Its maker's alone, or the Company's too: only the maker is asked. */
function Share({ map, close }: PanelProps) {
 const shared = useMap(view => view.state.board.shared); const pick = (on: boolean) => { if (on !== shared) void map.whole(on ? 'share' : 'private'); close(); };
 return <div className="wb-choices" role="group" aria-label={say('whoSees')}>
  <button type="button" className="wb-choice" aria-pressed={!shared} onClick={() => pick(false)}>{alone}<span>{say('onlyYou')}<small>{say('onlyYouNote')}</small></span></button>
  <button type="button" className="wb-choice" aria-pressed={shared} onClick={() => pick(true)}>{together}<span>{say('company')}<small>{say('companyNote')}</small></span></button>
 </div>;
}

export const share: Action = {
 key: 'share', barOnly: true, words: true, label: (view, words) => words(view.state.board.shared ? 'shared' : 'share'), shown: view => view.state.board.mine && view.state.board.edits, Panel: Share, icon: view => view.state.board.shared ? together : alone,
};
