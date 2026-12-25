import { useContext, useLayoutEffect, useRef } from 'react';
import type { NodeProps } from '@xyflow/react';
import { directionOf } from '@/lib/bidi';
import { say } from '../../words';
import { Words } from '../field';
import type { FlowNode } from '../store';
import { PainterContext, useMap } from '../use-map';

/** The label of an arrow, in its middle (#5052). Its line is drawn with the map's (../lines.tsx). */
export function Arrow({ id, data: { node } }: NodeProps<FlowNode>) {
 const title = String(node.thing.data.title ?? ''); const painter = useContext(PainterContext); const box = useRef<HTMLDivElement>(null); const editing = useMap(view => view.editing === id); const alone = useMap(view => view.chosen === id && view.state.board.edits); const chosen = useMap(view => view.picked.has(id));
 useLayoutEffect(() => { painter?.node(id, box.current); }, [painter, id, node]);
 return <div ref={box} className="wb-label" data-color={node.color ?? undefined} data-chosen={chosen || undefined} data-bare={!title && !alone && !editing || undefined}>
  {editing ? <Words id={id} title={title} empty={say('arrowLabel')} label={say('arrowLabel')} most={200} className="wb-label__words" /> : (title || alone) && <span className="wb-label__words" aria-hidden="true" dir={directionOf(title, 'ltr')} data-empty={!title || undefined}>{title || say('arrowLabel')}</span>}
 </div>;
}
