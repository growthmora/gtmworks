import { useState } from 'react';
import type { NodeProps } from '@xyflow/react';
import { say } from '../../words';
import { Card } from '../card';
import { imageAt } from '../images';
import type { FlowNode } from '../store';
import { useMap } from '../use-map';

/** An image (#5052), read from the board it is on. One that does not come says so and keeps its place. */
export function Image(of: NodeProps<FlowNode>) {
 const { image, title } = of.data.node.thing.data as { image?: string, title?: string }; const board = useMap(view => view.state.board); const [failed, setFailed] = useState(false);
 return <Card of={of} className="wb-image" empty={say('describeImage')} lines={false} most={300}>
  {image && !failed ? <img src={imageAt(board, image)} alt={title ?? ''} draggable={false} decoding="async" onError={() => setFailed(true)} /> : <span className="wb-image__none">{say('imageFailed')}</span>}
 </Card>;
}
