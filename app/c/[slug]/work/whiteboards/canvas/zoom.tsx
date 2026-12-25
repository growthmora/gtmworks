import type { RefObject } from 'react';
import { useReactFlow, useViewport } from '@xyflow/react';
import { prefersReducedMotion } from '@/lib/motion';
import { say } from '../words';
import { Icon } from './line-icon';
import { lasts } from './painter';
import { allOf } from './sight';
import { useBoardMap } from './use-map';

/** Nearer, further, the whole map, and the small map of all of it. */
export function Zoom({ box, overview, setOverview }: { box: RefObject<HTMLElement | null>, overview: boolean, setOverview: (on: boolean) => void }) {
 const flow = useReactFlow(); const { zoom } = useViewport(); const map = useBoardMap(); const slow = () => ({ duration: prefersReducedMotion() ? 0 : lasts });
 return <div className="wb-bar wb-bar--zoom" role="toolbar" aria-label={say('zoomTools')}>
  <button type="button" className="wb-btn" aria-label={say('zoomOut')} title={say('zoomOut')} onClick={() => void flow.zoomOut(slow())}><Icon><path d="M6 12h12" /></Icon></button>
  <span className="wb-zoom__n" aria-live="off">{Math.round(zoom * 100)}%</span>
  <button type="button" className="wb-btn" aria-label={say('zoomIn')} title={say('zoomIn')} onClick={() => void flow.zoomIn(slow())}><Icon><path d="M12 6v12M6 12h12" /></Icon></button>
  <button type="button" className="wb-btn" aria-label={say('fit')} title={say('fit')} onClick={() => void flow.setViewport(allOf(map.get(), box.current!), slow())}><Icon><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" /></Icon></button>
  <button type="button" className="wb-btn" aria-label={say('overview')} title={say('overview')} aria-pressed={overview} onClick={() => setOverview(!overview)}><Icon><rect x="3.5" y="5" width="17" height="14" rx="2" /><rect x="12" y="11" width="5.5" height="5" rx="1" /></Icon></button>
 </div>;
}
