import type { NodeProps } from '@xyflow/react';
import { say } from '../../words';
import { Card } from '../card';
import type { FlowNode } from '../store';

/** Plain words on the board (#5052), as tall as they are. */
export const Text = (of: NodeProps<FlowNode>) => <Card of={of} className="wb-text" empty={say('writeWords')} height={false} />;
