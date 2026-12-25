import type { NodeProps } from '@xyflow/react';
import { say } from '../../words';
import { Card } from '../card';
import type { FlowNode } from '../store';

/** A shape with words in it (#5052); a diamond is drawn, the others are corners rounded more or less. */
export const Shape = (of: NodeProps<FlowNode>) => <Card of={of} className="wb-shape" empty={say('writeWords')} fits more={{ 'data-shape': of.data.node.thing.data.shape }}>
 {of.data.node.thing.data.shape === 'diamond' && <svg className="wb-shape__diamond" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M50 1L99 50L50 99L1 50Z" vectorEffect="non-scaling-stroke" /></svg>}
</Card>;
