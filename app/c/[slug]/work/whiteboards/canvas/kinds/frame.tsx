import type { NodeProps } from '@xyflow/react';
import { say } from '../../words';
import { Card } from '../card';
import type { FlowNode } from '../store';

const edges = ['top', 'bottom', 'left', 'right'];
/** A frame with its title over it (#5052). */
export const Frame = (of: NodeProps<FlowNode>) => <Card of={of} className="wb-frame" empty={say('untitledFrame')} lines={false} most={200}>
 {edges.map(at => <i key={at} className="wb-frame__edge" data-at={at} />)}
</Card>;
