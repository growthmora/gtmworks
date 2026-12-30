import { say } from '../words';
import { useBoardMap, useMap } from './use-map';

/** What the tool in the hand waits for (#5052), and the way to put it away. */
export function Hint() {
 const map = useBoardMap(); const tool = useMap(view => view.tool); if (!tool) return null;
 return <div className="wb-bar wb-hand" role="status"><span>{say(tool.is === 'put' ? 'pressToPut' : tool.is === 'select' ? 'dragToSelect' : tool.from ? 'pressArrowTo' : 'pressArrowFrom')}</span><button type="button" className="wb-btn" onClick={() => { map.tool(null); map.focus(); }}>{say('cancel')}</button></div>;
}
